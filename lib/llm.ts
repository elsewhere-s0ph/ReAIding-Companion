import { addUsage, chainOf, hasKey, isDown, loadConfig, markDown, profileFor, type Provider } from "./aiconfig";
import { localChat } from "./localllm";
import { t } from "@/lib/i18n";
import { countdown } from "./ratewait";

// Chiamata diretta dal browser al provider scelto dall'utente, con la sua chiave.
export type ErrKind = "nokey" | "auth" | "quota" | "model" | "network" | "timeout" | "other";
export class AiError extends Error {
  // retryAfter: secondi che il provider chiede di attendere; noWait: aspettare non serve (quota del giorno o credito finiti)
  // daily: quota del giorno finita (solo questo fa passare al provider successivo della catena)
  constructor(public kind: ErrKind, message: string, public retryAfter?: number, public noWait?: boolean, public daily?: boolean) { super(message); }
}
export type ChatMsg = { role: "user" | "assistant"; content: string };
export type ChatOpts = { system: string; messages: ChatMsg[]; maxTokens: number; temperature?: number; cheap?: boolean; timeoutMs?: number; bulk?: boolean };

// Le API richiedono che si parta da un messaggio dell'utente e che i ruoli si alternino
function normalize(msgs: ChatMsg[]): ChatMsg[] {
  const out: ChatMsg[] = [];
  for (const m of msgs) {
    if (!m.content.trim()) continue;
    if (!out.length && m.role !== "user") continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.content += "\n\n" + m.content;
    else out.push({ ...m });
  }
  return out;
}

const GROQ_BASE = "https://api.groq.com/openai/v1";
const groqReasoning = (model: string) => /gpt-oss/i.test(model);
const reasoning = (model: string) => /^(o\d|gpt-5)/i.test(model);
const thinking = (model: string) => /gemini-(2\.5|[3-9])/i.test(model);

async function readBody(r: Response): Promise<any> { try { return await r.json(); } catch { return {}; } }
function providerMessage(d: any): string {
  const m = d?.error?.message ?? d?.message ?? d?.error ?? "";
  return (typeof m === "string" ? m : JSON.stringify(m)).slice(0, 220);
}
// Secondi di attesa chiesti dal provider (Gemini: details.retryDelay "34s"; Groq/altri: "try again in 7.5s" o header Retry-After)
function retrySeconds(d: any, header: string | null): number | undefined {
  const det = (d?.error?.details || []).find((x: any) => typeof x?.retryDelay === "string");
  if (det) { const m = /([\d.]+)s/.exec(det.retryDelay); if (m) return parseFloat(m[1]); }
  const txt = providerMessage(d);
  const m = /(?:in|after)\s+(?:(\d+)m)?\s*([\d.]+)s\b/i.exec(txt);
  if (m) return (m[1] ? parseInt(m[1], 10) * 60 : 0) + parseFloat(m[2]);
  const h = header ? parseFloat(header) : NaN;
  return Number.isFinite(h) ? h : undefined;
}
function httpError(status: number, d: any, retryHeader: string | null = null): AiError {
  const detail = providerMessage(d);
  const tail = detail ? ` (${detail})` : "";
  if (status === 401 || status === 403) return new AiError("auth", t("Il provider ha rifiutato la chiave: controlla che sia giusta e attiva") + tail);
  if (status === 429) {
    const raw = JSON.stringify(d || {}).slice(0, 3000);
    if (/per ?day|PerDay|\bTPD\b|\bRPD\b|daily/i.test(raw)) return new AiError("quota", t("Quota giornaliera del provider esaurita. Quello che è già stato analizzato è salvato: riprova domani oppure usa un altro provider.") + tail, undefined, true, true);
    if (/insufficient_quota|billing|credit/i.test(raw)) return new AiError("quota", t("Limite o credito del provider esaurito, riprova più tardi") + tail, undefined, true);
    return new AiError("quota", t("Limite di richieste al minuto raggiunto.") + tail, retrySeconds(d, retryHeader));
  }
  if (status === 404) return new AiError("model", t("Modello non trovato: controlla il nome nelle Opzioni (o lascia il campo vuoto per la scelta automatica)") + tail);
  return new AiError("other", t("Errore del provider ({n})", { n: status }) + tail);
}
const TIMEOUT_MS = 60000;
// fetch con tempo massimo: senza, una richiesta rimasta appesa bloccherebbe l'app per sempre
async function fetchT(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ac = new AbortController(); const id = setTimeout(() => ac.abort(), ms);
  try { return await fetch(url, { ...init, signal: ac.signal }); }
  catch (e: any) { if (ac.signal.aborted) throw new AiError("timeout", t("Il provider non ha risposto entro {s} secondi.", { s: Math.round(ms / 1000) })); throw e; }
  finally { clearTimeout(id); }
}
async function post(url: string, headers: Record<string, string>, body: unknown, ms = TIMEOUT_MS): Promise<any> {
  let r: Response;
  try {
    r = await fetchT(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }, ms);
  } catch (e) {
    if (e instanceof AiError) throw e;
    throw new AiError("network", t("Non riesco a raggiungere il provider: controlla la connessione. Se succede sempre, il provider potrebbe non accettare chiamate dirette dal browser."));
  }
  const d = await readBody(r);
  if (!r.ok) throw httpError(r.status, d, r.headers.get("retry-after"));
  return d;
}

type Active = ReturnType<typeof profileFor>;

// Pausa minima tra richieste ravvicinate (solo operazioni lunghe come la memoria): evita di toccare il limite al minuto dei piani gratuiti
const GAP: Partial<Record<Provider, number>> = { gemini: 4500, groq: 2500 };
const lastCall: Partial<Record<Provider, number>> = {};
async function pace(p: Provider, bulk?: boolean) {
  const gap = bulk ? GAP[p] : undefined;
  if (gap) { const wait = (lastCall[p] || 0) + gap - Date.now(); if (wait > 0) await new Promise((r) => setTimeout(r, wait)); }
  lastCall[p] = Date.now();
}
const MAX_WAIT_TRIES = 3, MAX_WAIT_SECS = 120;
// Limite al minuto: aspetto quanto chiesto dal provider e riprovo da solo (con conto alla rovescia visibile)
async function withWait<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn(); }
    catch (e) {
      if (!(e instanceof AiError && e.kind === "quota" && !e.noWait)) throw e;
      const secs = (e.retryAfter ?? 60) + 1;
      if (i >= MAX_WAIT_TRIES || secs > MAX_WAIT_SECS) throw new AiError("quota", t("Il provider continua a rispondere \"troppe richieste\". Riprova tra qualche minuto: quello che è già stato analizzato è salvato."), undefined, true);
      if (!(await countdown(secs))) throw e; // interrotto dall'utente
    }
  }
}
async function callProvider(a: Active, model: string, o: ChatOpts): Promise<string> {
  return withWait(async () => {
    try { await pace(a.provider, o.bulk); return await callProviderRaw(a, model, o); }
    catch (e) { if (e instanceof AiError && (e.kind === "timeout" || e.kind === "other")) e.message += ` [${model}]`; throw e; }
  });
}
async function callProviderRaw(a: Active, model: string, o: ChatOpts): Promise<string> {
  const p: Provider = a.provider;
  const msgs = normalize(o.messages);
  if (!msgs.length) throw new AiError("other", t("Nessun messaggio da inviare."));
  const key = a.apiKey.trim();
  let text = "", inT = 0, outT = 0;

  if (p === "anthropic") {
    const d = await post("https://api.anthropic.com/v1/messages", {
      "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true",
    }, { model, max_tokens: o.maxTokens, system: o.system, messages: msgs, temperature: o.temperature ?? 0.2 }, o.timeoutMs);
    text = (d.content || []).map((b: any) => (b?.type === "text" ? b.text : "")).join("");
    inT = d.usage?.input_tokens; outT = d.usage?.output_tokens;
  } else if (p === "gemini") {
    const d = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { "x-goog-api-key": key }, {
      systemInstruction: { parts: [{ text: o.system }] },
      contents: msgs.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
      generationConfig: { temperature: o.temperature ?? 0.2, maxOutputTokens: thinking(model) ? o.maxTokens * 4 : o.maxTokens },
    }, o.timeoutMs);
    text = (d.candidates?.[0]?.content?.parts || []).map((x: any) => x?.text || "").join("");
    if (!text && d.promptFeedback?.blockReason) throw new AiError("other", t("Il provider ha bloccato la richiesta per i suoi filtri di sicurezza."));
    inT = d.usageMetadata?.promptTokenCount; outT = d.usageMetadata?.candidatesTokenCount;
  } else {
    // OpenAI e provider compatibili
    const isOpenAI = p === "openai", isGroq = p === "groq";
    const base = isOpenAI ? "https://api.openai.com/v1" : isGroq ? GROQ_BASE : a.baseUrl.trim().replace(/\/+$/, "");
    const body: any = { model, messages: [{ role: "system", content: o.system }, ...msgs] };
    if (isOpenAI) {
      body.max_completion_tokens = reasoning(model) ? Math.max(o.maxTokens * 4, 2000) : o.maxTokens;
      if (!reasoning(model)) body.temperature = o.temperature ?? 0.2;
    } else if (isGroq && groqReasoning(model)) {
      body.reasoning_effort = "low"; body.max_tokens = o.maxTokens * 2 + 300; body.temperature = o.temperature ?? 0.2;
    } else {
      body.max_tokens = o.maxTokens; body.temperature = o.temperature ?? 0.2;
    }
    const d = await post(`${base}/chat/completions`, key ? { Authorization: `Bearer ${key}` } : {}, body, o.timeoutMs);
    const c = d.choices?.[0]?.message?.content;
    text = typeof c === "string" ? c : Array.isArray(c) ? c.map((x: any) => x?.text || "").join("") : "";
    inT = d.usage?.prompt_tokens; outT = d.usage?.completion_tokens;
  }
  addUsage(Number(inT) || 0, Number(outT) || 0);
  if (p === "groq") text = text.replace(/<think>[\s\S]*?<\/think>/g, ""); // alcuni modelli mostrano il ragionamento
  text = text.trim();
  if (!text) throw new AiError("other", t("L'AI ha restituito una risposta vuota. Riprova, o prova un altro modello."));
  return text;
}

async function chatOne(a: Active, o: ChatOpts): Promise<string> {
  if (a.provider === "local") {
    if (!hasKey()) throw new AiError("nokey", t("Prima scarica un modello: apri Opzioni, scegli \"Sul dispositivo\" e premi \"Scarica e prova\"."));
    return localChat(a.model, o.system, normalize(o.messages), o.maxTokens, o.temperature ?? 0.2);
  }
  if (a.provider === "custom" ? !a.baseUrl : !a.apiKey.trim()) throw new AiError("nokey", t("Prima collega un'AI: apri Opzioni e inserisci la tua chiave."));
  const typed = ((o.cheap && a.cheapModel.trim()) || (!o.cheap || a.provider === "custom" ? a.model.trim() : "") || "").trim();
  if (typed) return callProvider(a, typed, o); // nome scritto da te: lo uso così com'è
  if (a.provider === "custom") throw new AiError("model", t("Scrivi il nome del modello nelle Opzioni."));
  // Automatico: scelgo dall'elenco reale del provider; se il modello è sparito, rileggo l'elenco e riprovo una volta
  for (const force of [false, true]) {
    const picked = await withWait(() => resolveModels(a.provider, a.apiKey, a.baseUrl, force));
    const model = o.cheap ? picked.cheap : picked.main;
    try { return await callProvider(a, model, o); }
    catch (e) {
      // modello principale lento o in errore: provo una volta quello piccolo
      if (e instanceof AiError && (e.kind === "timeout" || e.kind === "other") && picked.cheap && picked.cheap !== model) {
        try { return await callProvider(a, picked.cheap, o); } catch { throw e; }
      }
      if (!(e instanceof AiError && e.kind === "model") || force) throw e;
    }
  }
  throw new AiError("model", t("Non sono riuscito a scegliere un modello."));
}

// Catena di provider: si passa al successivo SOLO se il precedente ha finito la quota del GIORNO.
// Il limite al minuto resta gestito dall'attesa con conto alla rovescia (withWait), senza cambiare provider.
export async function chat(o: ChatOpts): Promise<string> {
  const cfg = loadConfig();
  const chain = chainOf(cfg);
  if (chain.length < 2) return chatOne(profileFor(cfg.provider), o);
  const live = chain.filter((p) => !isDown(p));
  const order = live.length ? live : chain; // se sono tutti segnati come esauriti riprovo comunque: la quota potrebbe essere tornata
  let last: AiError | null = null;
  for (const p of order) {
    try { return await chatOne(profileFor(p), o); }
    catch (e) {
      if (e instanceof AiError && e.kind === "quota" && e.daily) { markDown(p); last = e; continue; }
      throw e;
    }
  }
  throw new AiError("quota", t("Tutti i provider della catena hanno finito la quota di oggi. Quello che è già stato analizzato è salvato: riprova più tardi.") + (last ? ` (${last.message.slice(0, 120)})` : ""), undefined, true, true);
}

// Elenco dei modelli disponibili con la chiave inserita (aiuta a scrivere il nome giusto)
export async function listModels(provider: Provider, apiKey: string, baseUrl: string): Promise<string[]> {
  const key = apiKey.trim();
  let r: Response;
  const LT = 20000;
  try {
    if (provider === "anthropic") r = await fetchT("https://api.anthropic.com/v1/models?limit=100", { headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" } }, LT);
    else if (provider === "gemini") r = await fetchT("https://generativelanguage.googleapis.com/v1beta/models?pageSize=100", { headers: { "x-goog-api-key": key } }, LT);
    else r = await fetchT(`${provider === "openai" ? "https://api.openai.com/v1" : provider === "groq" ? GROQ_BASE : baseUrl.trim().replace(/\/+$/, "")}/models`, { headers: key ? { Authorization: `Bearer ${key}` } : {} }, LT);
  } catch (e) { if (e instanceof AiError) throw e; throw new AiError("network", t("Non riesco a raggiungere il provider.")); }
  const d = await readBody(r);
  if (!r.ok) throw httpError(r.status, d);
  let ids: string[] = [];
  if (provider === "gemini") ids = (d.models || []).filter((m: any) => (m.supportedGenerationMethods || []).includes("generateContent")).map((m: any) => String(m.name).replace(/^models\//, ""));
  else ids = (d.data || []).map((m: any) => String(m.id));
  if (provider === "groq") ids = ids.filter((i) => !/(whisper|tts|orpheus|guard|safeguard|compound|embed|distil|moderation|vision)/i.test(i));
  if (provider === "openai") ids = ids.filter((i) => /^(gpt|o\d|chatgpt)/i.test(i) && !/(audio|realtime|tts|transcribe|image|embedding|moderation|search)/i.test(i));
  return ids.sort();
}

// ---- Scelta automatica del modello ----
// Dall'elenco del provider prendo il modello più recente "di taglia media" per le risposte
// e quello più piccolo ed economico per la memoria. Niente nomi scritti nel codice: non invecchia.
const dated = (id: string) => /-(\d{4}-\d{2}-\d{2}|\d{8}|\d{4})$/.test(id);
function ver(id: string): number {
  const m = id.match(/(\d+)(?:[.-](\d+))?/);
  return m ? Number(m[1]) + (m[2] && m[2].length < 3 ? Number(m[2]) / 100 : 0) : 0;
}
function best(ids: string[], want: (id: string) => boolean, avoid: RegExp): string | undefined {
  return ids.filter((i) => want(i) && !avoid.test(i))
    .sort((a, b) => ver(b) - ver(a) || Number(/preview|exp/.test(a)) - Number(/preview|exp/.test(b)) || Number(dated(a)) - Number(dated(b)) || a.length - b.length)[0];
}
export function pickModels(provider: Provider, ids: string[]): { main: string; cheap: string } {
  let main: string | undefined, cheap: string | undefined;
  if (provider === "anthropic") {
    // l'elenco di Anthropic arriva dal più recente: prendo il primo di ogni famiglia
    main = ids.find((i) => /sonnet/.test(i)) || ids.find((i) => /opus/.test(i));
    cheap = ids.find((i) => /haiku/.test(i));
  } else if (provider === "openai") {
    const bad = /(pro|codex|instruct|chat-latest|search|deep-research|oss|nano|mini|audio|image|vision|transcribe|tts|realtime)/;
    main = best(ids, (i) => /^gpt-\d/.test(i), bad);
    cheap = best(ids, (i) => /^gpt-\d.*mini/.test(i), /(audio|image|search|realtime|transcribe|tts|codex)/) || best(ids, (i) => /^gpt-\d.*nano/.test(i), /(audio|image|search|realtime|transcribe|tts)/);
  } else if (provider === "gemini") {
    const bad = /(image|tts|live|audio|embedding|robotics|computer|thinking|vision|learnlm|gemma|nano|banana|customtools|deep-research|aqa)/;
    // preferisco i modelli stabili: quelli "preview" hanno limiti più bassi e spesso sono lenti o sovraccarichi
    const stable = (i: string) => /^gemini-[\d.]+-flash$/.test(i) || /^gemini-[\d.]+-flash-\d+$/.test(i);
    main = best(ids, stable, bad) || best(ids, (i) => /^gemini-[\d.]+-flash(-preview.*)?$/.test(i), bad) || best(ids, (i) => /^gemini-[\d.]+-pro/.test(i), bad);
    cheap = best(ids, (i) => /flash-lite/.test(i), bad);
  } else if (provider === "groq") {
    // Elenco di Groq: preferisco i modelli grandi di uso generale; il più piccolo per la memoria
    const pick = (res: RegExp[]) => { for (const r of res) { const m = ids.filter((i) => r.test(i)).sort((x, y) => y.length - x.length)[0]; if (m) return m; } };
    main = pick([/llama-3\.3-70b/, /gpt-oss-120b/, /70b/, /qwen/, /llama/]);
    cheap = pick([/llama-3\.1-8b/, /gpt-oss-20b/, /8b/]);
  }
  const first = ids[0];
  main = main || first; cheap = cheap || main;
  if (!main) throw new AiError("model", t("Il provider non ha elencato modelli utilizzabili: scrivi il nome nelle Opzioni."));
  return { main, cheap: cheap! };
}

const MCACHE = "rc_models";
type MC = { ts: number; main: string; cheap: string };
function readMC(): Partial<Record<Provider, MC>> {
  try { const c = JSON.parse(localStorage.getItem(MCACHE) || "{}"); return c && typeof c === "object" && !("provider" in c) ? c : {}; } catch { return {}; }
}
// Un'impronta nella cache per ogni provider: con la catena si passa dall'uno all'altro senza rileggere gli elenchi
export async function resolveModels(provider: Provider, apiKey: string, baseUrl: string, force = false): Promise<{ main: string; cheap: string }> {
  const c = readMC()[provider];
  if (!force && c && Date.now() - c.ts < 24 * 3600 * 1000) return { main: c.main, cheap: c.cheap };
  const ids = await listModels(provider, apiKey, baseUrl);
  const r = pickModels(provider, ids);
  try { localStorage.setItem(MCACHE, JSON.stringify({ ...readMC(), [provider]: { ts: Date.now(), ...r } })); } catch { /* ignora */ }
  return r;
}
export function forgetAutoModels() { try { localStorage.removeItem(MCACHE); } catch { /* ignora */ } }

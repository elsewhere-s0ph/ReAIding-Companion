"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PAID, PROVIDERS, clearDown, clearKeys, isDown, loadConfig, maybePaid, profileOf, saveConfig, usable, useUsage, type AiConfig, type Profile, type Provider } from "@/lib/aiconfig";
import { chat, forgetAutoModels, listModels, pickModels, resolveModels } from "@/lib/llm";
import { localSupport } from "@/lib/localllm";
import { Icon, TopBar } from "../ui";
import Locale from "./locale";
import { autoMemOn, setAutoMem } from "@/lib/automem";
import { annAIOn, setAnnAI } from "@/lib/annotations";
import { posShieldOn, setPosShield } from "@/lib/position";
import { titleAIOn, setTitleAI } from "@/lib/privacy";
import { chooseLang, getLang, numLocale, t } from "@/lib/i18n";
import { clearKSync, ksAuth, ksRegister, KSYNC_SUGGESTED, loadKSync, md5Text, saveKSync, validUser } from "@/lib/kosync";
import { appEnv } from "@/lib/appenv";

export default function Impostazioni() {
  const [cfg, setCfg] = useState<AiConfig | null>(null);
  const [draft, setDraft] = useState<Profile | null>(null);
  const [show, setShow] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [panel, setPanel] = useState(false);
  const [target, setTarget] = useState<"model" | "cheap">("model");
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState<"" | "test" | "models">("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const usage = useUsage();
  const [autoMem, setAutoMemState] = useState(false);
  const [annAI, setAnnAIState] = useState(false);
  const [posShield, setPosShieldState] = useState(true);
  const [titleAI, setTitleAIState] = useState(false);
  const [gpu, setGpu] = useState<boolean | null>(null); // WebGPU disponibile? (null = controllo in corso)
  // KOReader Sync: qui si collegano (o si creano) le credenziali del server kosync
  const [ks, setKs] = useState({ url: "", user: "", pass: "", device: "reAIding" });
  const [ksOn, setKsOnState] = useState(false);
  const [ksBusy, setKsBusy] = useState<"" | "reg" | "login">("");
  const [ksMsg, setKsMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [ksNote, setKsNote] = useState(false); // suggerimento visibile solo su web/PWA, non collegati

  useEffect(() => { const c = loadConfig(); setCfg(c); setDraft(profileOf(c)); setAutoMemState(autoMemOn()); setAnnAIState(annAIOn()); setPosShieldState(posShieldOn()); setTitleAIState(titleAIOn()); const k = loadKSync(); if (k) { setKs({ url: k.url, user: k.user, pass: "", device: k.device }); setKsOnState(true); } else if (appEnv() !== "native") { setKs((s) => ({ ...s, url: KSYNC_SUGGESTED })); setKsNote(true); } }, []);
  useEffect(() => { localSupport().then((s) => setGpu(s.webgpu)); }, []);
  if (!cfg || !draft) return <main><TopBar title={t("Impostazioni")} /></main>;

  const provider = cfg.provider;
  const info = PROVIDERS.find((p) => p.id === provider)!;
  const set = (patch: Partial<Profile>) => { setDraft({ ...draft, ...patch }); setMsg(null); };
  const label = (p: Provider) => t(PROVIDERS.find((x) => x.id === p)!.label);
  const fb = (cfg.fallbacks || []).filter((p) => p !== provider && p !== "local");
  const saveFb = (list: Provider[]) => { const next: AiConfig = { ...cfg, fallbacks: list }; setCfg(next); saveConfig(next); };
  const candidates = PROVIDERS.filter((p) => p.id !== "local" && p.id !== provider && !fb.includes(p.id) && usable(p.id, cfg));
  function addFb(p: Provider) {
    if (maybePaid(p) && !window.confirm(PAID.includes(p)
      ? t("«{n}» è un provider a pagamento. Se lo aggiungi, l'app lo userà in automatico quando i provider precedenti finiscono la quota del giorno, e le richieste verranno addebitate sul tuo piano: i costi dipendono dal piano e dal modello e sono a tuo carico. Vuoi aggiungerlo alla catena?", { n: label(p) })
      : t("«{n}» potrebbe essere a pagamento, a seconda del servizio che hai collegato. Se lo aggiungi, l'app lo userà in automatico quando i provider precedenti finiscono la quota del giorno, e gli eventuali costi saranno a tuo carico. Vuoi aggiungerlo alla catena?", { n: label(p) }))) return;
    saveFb([...fb, p]);
  }
  const move = (i: number, d: -1 | 1) => {
    if (d === -1 && i === 0) { // la prima riserva sale in testa: diventa principale e il vecchio principale scende in catena
      const old = provider;
      const next: AiConfig = { ...cfg, provider: fb[0], fallbacks: [old, ...fb.slice(1)] };
      setCfg(next); saveConfig(next); setDraft(profileOf(next)); setModels([]); setPanel(false); setMsg(null); setShow(false);
      return;
    }
    const l = [...fb]; const j = i + d; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; saveFb(l);
  };
  const anyDown = [provider, ...fb].some((p) => isDown(p));

  function persist(): AiConfig {
    const next: AiConfig = { ...cfg!, provider, profiles: { ...cfg!.profiles, [provider]: { ...draft!, apiKey: draft!.apiKey.trim(), baseUrl: draft!.baseUrl.trim() } } };
    setCfg(next); saveConfig(next); return next;
  }
  function pick(p: Provider) {
    const next: AiConfig = { ...cfg!, provider: p, fallbacks: (cfg!.fallbacks || []).filter((x) => x !== p) };
    setCfg(next); saveConfig(next); setDraft(profileOf(next, p)); setModels([]); setPanel(false); setMsg(null); setShow(false);
  }
  async function prova() {
    setBusy("test"); setMsg(null); persist(); forgetAutoModels();
    try {
      setMsg({ ok: true, text: t("Contatto il provider...") });
      const r = await chat({ system: "Reply with a single word.", messages: [{ role: "user", content: "Write: ready" }], maxTokens: 20, timeoutMs: 25000 });
      const d = draft!;
      let which = "";
      if (provider !== "custom" && (!d.model.trim() || !d.cheapModel.trim())) {
        const a = await resolveModels(provider, d.apiKey, d.baseUrl);
        which = " " + t("Modelli scelti in automatico:") + ` ${d.model.trim() ? "" : `${t("risposte")} → ${a.main}`}${!d.model.trim() && !d.cheapModel.trim() ? ", " : ""}${d.cheapModel.trim() ? "" : `${t("memoria")} → ${a.cheap}`}.`;
      }
      setMsg({ ok: true, text: t("Funziona! L'AI ha risposto: \"{r}\".", { r: r.slice(0, 60) }) + which + " " + t("Ora puoi leggere e fare domande.") });
    } catch (e: any) { setMsg({ ok: false, text: e?.message || t("Errore sconosciuto.") }); }
    setBusy("");
  }
  async function apriElenco(tg: "model" | "cheap" = target) {
    setTarget(tg); setPanel(true); setFilter("");
    if (models.length) return;
    setBusy("models"); setMsg(null);
    try {
      const ids = await listModels(provider, draft!.apiKey, draft!.baseUrl);
      setModels(ids);
      if (!ids.length) setMsg({ ok: false, text: t("Il provider non ha elencato nessun modello.") });
    } catch (e: any) { setMsg({ ok: false, text: e?.message || t("Errore.") }); setPanel(false); }
    setBusy("");
  }
  function scegli(id: string) {
    set(target === "model" ? { model: id } : { cheapModel: id });
    setPanel(false);
    setMsg({ ok: true, text: t(target === "model" ? "Scelto \"{id}\" per le risposte. Premi \"Salva e prova\" per confermare." : "Scelto \"{id}\" per la memoria. Premi \"Salva e prova\" per confermare.", { id }) });
  }
  function rimuovi() {
    if (!window.confirm(t("Rimuovere dal dispositivo la chiave e le impostazioni dell'AI?"))) return;
    clearKeys(); const c = loadConfig(); setCfg(c); setDraft(profileOf(c)); setModels([]); setMsg({ ok: true, text: t("Chiave rimossa da questo dispositivo.") });
  }

  // --- KOReader Sync: registrazione e accesso sul server kosync ---
  // Come KOReader: dalla password si calcola subito il codice MD5, ed è SOLO quello
  // a partire (memorizzato sul dispositivo come fa KOReader col suo userkey)
  async function ksRegistrati() {
    const url = ks.url.trim(), user = ks.user.trim(), device = ks.device.trim() || "reAIding";
    if (!url || !user || !ks.pass) { setKsMsg({ ok: false, text: t("Compila indirizzo, nome utente e password.") }); return; }
    if (!validUser(user)) { setKsMsg({ ok: false, text: t("Il nome utente non può contenere «:».") }); return; }
    const key = md5Text(ks.pass);
    setKsBusy("reg"); setKsMsg(null);
    try {
      const r = await ksRegister(url, user, key, device);
      if (r.ok) { saveKSync({ url, user, key, device }); setKsOnState(true); setKsMsg({ ok: true, text: t("Registrazione riuscita: ora sei connesso.") }); }
      else if (r.status === 402) setKsMsg({ ok: false, text: t("Questo nome utente esiste già: prova «Accedi».") });
      else setKsMsg({ ok: false, text: t("Il server non risponde: controlla l'indirizzo.") });
    } catch { setKsMsg({ ok: false, text: t("Il server non risponde: controlla l'indirizzo.") }); }
    setKsBusy("");
  }
  async function ksAccedi() {
    const url = ks.url.trim(), user = ks.user.trim(), device = ks.device.trim() || "reAIding";
    if (!url || !user || !ks.pass) { setKsMsg({ ok: false, text: t("Compila indirizzo, nome utente e password.") }); return; }
    if (!validUser(user)) { setKsMsg({ ok: false, text: t("Il nome utente non può contenere «:».") }); return; }
    const key = md5Text(ks.pass);
    setKsBusy("login"); setKsMsg(null);
    try {
      const r = await ksAuth({ url, user, key, device });
      if (r.ok) { saveKSync({ url, user, key, device }); setKsOnState(true); setKsMsg({ ok: true, text: t("Accesso riuscito: ora sei connesso.") }); }
      else if (r.status === 401) setKsMsg({ ok: false, text: t("Nome utente o password non riconosciuti.") });
      else setKsMsg({ ok: false, text: t("Il server non risponde: controlla l'indirizzo.") });
    } catch { setKsMsg({ ok: false, text: t("Il server non risponde: controlla l'indirizzo.") }); }
    setKsBusy("");
  }
  function ksDisconnetti() { clearKSync(); setKsOnState(false); setKsMsg(null); }

  const ready = provider === "custom" ? !!draft.baseUrl.trim() : !!draft.apiKey.trim();
  return (
    <main>
      <TopBar title={t("Impostazioni")} sub={t("Collega la tua AI: usi la tua chiave, paghi solo il tuo provider.")} />

      <section className="card mb-4">
        <h2 className="text-lg font-bold">{t("Lingua dell'app")} · Language</h2>
        <div className="mt-3 flex flex-wrap gap-2" role="tablist">
          <button role="tab" aria-selected={getLang() === "it"} onClick={() => chooseLang("it")} className="chip">Italiano</button>
          <button role="tab" aria-selected={getLang() === "en"} onClick={() => chooseLang("en")} className="chip">English</button>
        </div>
      </section>

      <p className="banner flex items-start gap-3">
        <Icon name="shield" className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <span>{t("La chiave resta solo su questo dispositivo: non finisce nei backup e viene inviata soltanto al provider che scegli. Le domande al libro mandano all'AI pochi passaggi, solo fino al capitolo che hai letto.")}</span>
      </p>

      <section className="card mt-4">
        <h2 className="text-lg font-bold">{t("1. Scegli il provider")}</h2>
        <div className="-mx-1 mt-3 flex flex-wrap gap-2 px-1" role="tablist">
          {PROVIDERS.map((p) => {
            // L'AI sul dispositivo richiede WebGPU: se manca, l'opzione non si offre
            // (resta solo spenta se "local" è già il provider attivo, col motivo nel titolo)
            if (p.id === "local" && gpu === false && provider !== "local") return null;
            const spento = p.id === "local" && gpu === false;
            return <button key={p.id} role="tab" aria-selected={provider === p.id} onClick={() => pick(p.id)} disabled={spento}
              title={spento ? t("Questo dispositivo non supporta WebGPU, necessario per l'AI sul dispositivo.") : undefined}
              className="chip disabled:opacity-40">{t(p.label)}</button>;
          })}
        </div>
        <p className="mt-3 text-sm text-on-surface-variant">
          {info.keyUrl ? <>{t("Crea la chiave qui:")} <a href={info.keyUrl} target="_blank" rel="noreferrer" className="font-semibold text-primary underline">{info.keyHelp}</a>.</> : t(info.keyHelp)}
        </p>
      </section>

      {provider === "local" ? (
        <Locale model={draft.model} onModel={(id) => { const d = { ...draft, model: id }; setDraft(d); const next: AiConfig = { ...cfg, provider, profiles: { ...cfg.profiles, [provider]: d } }; setCfg(next); saveConfig(next); }} />
      ) : (
      <section className="card mt-4 space-y-4">
        <h2 className="text-lg font-bold">{t("2. Inserisci chiave e modello")}</h2>
        {provider === "custom" && (
          <label className="block text-sm"><span className="font-semibold">{t("Indirizzo del provider")}</span>
            <input value={draft.baseUrl} onChange={(e) => set({ baseUrl: e.target.value })} placeholder="https://openrouter.ai/api/v1" inputMode="url" autoCapitalize="none" autoCorrect="off" className="field mt-1" />
            <span className="mt-1 block text-xs text-on-surface-variant">{t("L'indirizzo che termina prima di \"/chat/completions\".")}</span>
          </label>
        )}
        <label className="block text-sm"><span className="font-semibold">{t("Chiave API")}{provider === "custom" ? " " + t("(se serve)") : ""}</span>
          <span className="relative mt-1 block">
            <input value={draft.apiKey} onChange={(e) => set({ apiKey: e.target.value })} type={show ? "text" : "password"} placeholder={t("incolla qui la chiave")} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} className="field pr-14" />
            <button type="button" onClick={() => setShow(!show)} aria-label={show ? t("Nascondi la chiave") : t("Mostra la chiave")} className="icon-btn absolute right-1 top-1/2 -translate-y-1/2"><Icon name="eye" /></button>
          </span>
        </label>
        <label className="block text-sm"><span className="font-semibold">{t("Modello per le risposte")}</span>
          <span className="mt-0.5 block text-xs text-on-surface-variant">{provider === "custom" ? t("Scrivi il nome del modello del tuo provider.") : t("Lascia vuoto: l'app sceglie da sola il modello più adatto e recente. Scrivi un nome solo se vuoi forzarne uno.")}</span>
          <span className="relative mt-1 block">
            <input value={draft.model} onChange={(e) => set({ model: e.target.value })} placeholder={provider === "custom" ? t("nome del modello") : t("Automatico (consigliato)")} autoCapitalize="none" autoCorrect="off" spellCheck={false} className="field pr-14" />
            <button type="button" onClick={() => apriElenco("model")} disabled={!ready} aria-label="Scegli da un elenco di modelli" className="icon-btn absolute right-1 top-1/2 -translate-y-1/2"><Icon name="list" /></button>
          </span>
        </label>
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold text-primary">{t("Avanzate: modello economico per la memoria")}</summary>
          <label className="mt-3 block"><span className="text-on-surface-variant">{t("Per analizzare i capitoli conviene un modello più piccolo e meno caro. Vuoto = scelta automatica del più economico del provider.")}</span>
            <span className="relative mt-2 block">
              <input value={draft.cheapModel} onChange={(e) => set({ cheapModel: e.target.value })} placeholder={provider === "custom" ? t("(come le risposte)") : t("Automatico (consigliato)")} autoCapitalize="none" autoCorrect="off" spellCheck={false} className="field pr-14" />
              <button type="button" onClick={() => apriElenco("cheap")} disabled={!ready} aria-label="Scegli da un elenco di modelli" className="icon-btn absolute right-1 top-1/2 -translate-y-1/2"><Icon name="list" /></button>
            </span>
          </label>
        </details>
        <div className="grid gap-2 sm:grid-cols-2">
          <button onClick={prova} disabled={!ready || busy !== ""} className="btn btn-filled"><Icon name="check" className="h-5 w-5" />{busy === "test" ? t("Provo...") : t("Salva e prova")}</button>
          <button onClick={() => apriElenco()} disabled={!ready || busy !== ""} className="btn btn-tonal"><Icon name="list" className="h-5 w-5" />{busy === "models" ? t("Cerco...") : t("Vedi i modelli disponibili")}</button>
        </div>
        {panel && (
          <div className="rounded-3xl bg-surface-high p-4" aria-label={t("Modelli disponibili")}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold">{t("Modelli disponibili")}</h3>
              <button onClick={() => setPanel(false)} aria-label={t("Chiudi l'elenco")} className="icon-btn -my-2 -mr-2"><Icon name="close" /></button>
            </div>
            <p className="mt-1 text-xs text-on-surface-variant">{t("Elenco preso ora dal tuo provider: sono i nomi che funzionano con la tua chiave. Tocca un nome per usarlo come:")}</p>
            <div className="mt-2 flex gap-2" role="tablist">
              <button role="tab" aria-selected={target === "model"} onClick={() => setTarget("model")} className="chip">{t("Risposte")}</button>
              <button role="tab" aria-selected={target === "cheap"} onClick={() => setTarget("cheap")} className="chip">{t("Memoria")}</button>
            </div>
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t("Cerca (es. flash, mini, sonnet)")} autoCapitalize="none" autoCorrect="off" className="field mt-3" />
            {busy === "models" && <p className="mt-3 text-sm text-on-surface-variant">{t("Cerco i modelli...")}</p>}
            {(() => {
              const auto = models.length && provider !== "custom" ? (() => { try { return pickModels(provider, models); } catch { return null; } })() : null;
              const list = models.filter((m) => m.toLowerCase().includes(filter.trim().toLowerCase()));
              return (
                <ul className="mt-2 max-h-[45vh] space-y-1 overflow-y-auto">
                  {list.map((m) => (
                    <li key={m}>
                      <button onClick={() => scegli(m)} className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl px-3 text-left text-sm hover:bg-on-surface/10 active:bg-on-surface/15">
                        <span className="min-w-0 break-all font-medium">{m}</span>
                        {auto && (m === auto.main || m === auto.cheap) && <span className="shrink-0 rounded-full bg-primary-container px-2 py-0.5 text-[11px] font-bold text-on-primary-container">{m === auto.main ? t("consigliato: risposte") : t("consigliato: memoria")}</span>}
                      </button>
                    </li>
                  ))}
                  {models.length > 0 && list.length === 0 && <li className="px-3 py-2 text-sm text-on-surface-variant">{t("Nessun modello con questo nome.")}</li>}
                </ul>
              );
            })()}
          </div>
        )}
        {info.modelsUrl && <p className="text-xs text-on-surface-variant">{t("Elenco ufficiale e descrizioni dei modelli:")} <a href={info.modelsUrl} target="_blank" rel="noreferrer" className="font-semibold text-primary underline">{t("pagina dei modelli di {name}", { name: info.label.split(" ")[0] })}</a>.</p>}
        {msg && <p role="status" className={msg.ok ? "banner" : "banner-error"}>{msg.text}</p>}
      </section>
      )}

      {provider !== "local" && (      <section className="card mt-4">
        <h2 className="text-lg font-bold">{t("Uso di oggi")}</h2>
        <p className="mt-1 text-sm text-on-surface-variant">{t("Su questo dispositivo: {a} token inviati, {b} ricevuti. Il costo dipende dal tuo provider e dal modello scelto: controlla il suo pannello per i dati ufficiali.", { a: usage.inT.toLocaleString(numLocale()), b: usage.outT.toLocaleString(numLocale()) })}</p>
      </section>)}

      {provider !== "local" && (
      <section className="card mt-4 space-y-3">
        <h2 className="text-lg font-bold">{t("3. Provider di riserva (facoltativo)")}</h2>
        <p className="text-sm text-on-surface-variant">{t("Se il provider principale finisce la quota del giorno, l'app passa da sola al primo della lista che ha ancora quota, e così via. Per i limiti al minuto non cambia provider: aspetta e riprova. Le richieste con i passaggi del libro andrebbero a più provider: aggiungi solo quelli di cui ti fidi.")}</p>
        <ol className="space-y-2">
          <li className="flex min-h-[48px] items-center gap-2 rounded-2xl bg-surface-high px-3 py-2 text-sm">
            <span className="font-semibold">1.</span><span className="min-w-0 flex-1 break-words">{label(provider)} <span className="text-on-surface-variant">· {t("principale")}</span></span>
            {isDown(provider) && <span className="text-xs text-on-surface-variant">{t("quota di oggi finita")}</span>}
          </li>
          {fb.map((p, i) => (
            <li key={p} className="flex min-h-[48px] items-center gap-1 rounded-2xl bg-surface-high px-3 py-2 text-sm">
              <span className="font-semibold">{i + 2}.</span>
              <span className="min-w-0 flex-1 break-words">{label(p)}{PAID.includes(p) && <span className="text-on-surface-variant"> · {t("a pagamento")}</span>}</span>
              {isDown(p) && <span className="text-xs text-on-surface-variant">{t("quota di oggi finita")}</span>}
              <button onClick={() => move(i, -1)} aria-label={t("Sposta su")} title={i === 0 ? t("Rendi principale") : t("Sposta su")} className="icon-btn -my-2">▲</button>
              <button onClick={() => move(i, 1)} disabled={i === fb.length - 1} aria-label={t("Sposta giù")} className="icon-btn -my-2">▼</button>
              <button onClick={() => saveFb(fb.filter((x) => x !== p))} aria-label={t("Togli dalla catena")} className="icon-btn -my-2"><Icon name="close" /></button>
            </li>
          ))}
        </ol>
        {candidates.length > 0 ? (
          <div>
            <p className="text-xs text-on-surface-variant">{t("Aggiungi come riserva:")}</p>
            <div className="mt-2 flex flex-wrap gap-2">{candidates.map((p) => <button key={p.id} onClick={() => addFb(p.id)} className="chip">+ {t(p.label)}</button>)}</div>
          </div>
        ) : fb.length === 0 && <p className="text-xs text-on-surface-variant">{t("Per aggiungere una riserva: scegli in alto un altro provider, inserisci la sua chiave e premi \"Salva e prova\". Poi torna al provider principale: lo troverai qui.")}</p>}
        {anyDown && <button onClick={() => { clearDown(); setCfg({ ...cfg }); }} className="btn btn-tonal btn-sm">{t("Riprova dal primo")}</button>}
      </section>
      )}

      <section className="card mt-4">
        <h2 className="text-lg font-bold">{t("Limiti dei piani gratuiti")}</h2>
        <p className="mt-2 text-sm text-on-surface-variant">{t("I piani gratuiti dei provider hanno limiti di richieste al minuto e al giorno. Se compare \"limite di richieste raggiunto\", l'app aspetta e riprende da sola: non chiudere la pagina. Se è finita la quota del giorno, riprova più tardi o cambia provider: quello che è già stato analizzato resta salvato.")}</p>
      </section>

      <section className="card mt-4">
        <h2 className="text-lg font-bold">{t("Memoria automatica")}</h2>
        <label className="mt-3 flex items-start gap-3">
          <input type="checkbox" checked={autoMem} disabled={provider === "local"} onChange={(e) => { setAutoMem(e.target.checked); setAutoMemState(e.target.checked); }} className="mt-1 h-5 w-5 shrink-0 accent-primary" />
          <span className="text-sm">{t("Aggiorna la memoria mentre leggo")}</span>
        </label>
        <p className="mt-2 text-sm text-on-surface-variant">{provider === "local"
          ? t("Non disponibile con l'AI sul dispositivo: la memoria richiede un'AI esterna.")
          : t("Quando passi al capitolo successivo, l'app analizza in background i capitoli che hai finito (fino a 3 per volta). Usa richieste e token del tuo provider: con un piano gratuito può esaurire la quota giornaliera. Se qualcosa va storto si ferma da sola; resta sempre il pulsante in Memoria.")}</p>
      </section>
      <section className="card mt-4">
        <h2 className="text-lg font-bold">{t("L'AI può leggere le tue annotazioni")}</h2>
        <label className="mt-3 flex items-start gap-3">
          <input type="checkbox" checked={annAI} onChange={(e) => { setAnnAI(e.target.checked); setAnnAIState(e.target.checked); }} className="mt-1 h-5 w-5 shrink-0 accent-primary" />
          <span className="text-sm">{t("Usa le mie annotazioni nelle chat sul libro")}</span>
        </label>
        <p className="mt-2 text-sm text-on-surface-variant">{t("Se attiva, le tue note e le frasi evidenziate entrano nel contesto delle chat sul libro (solo capitoli già letti): l'AI le usa per capirti meglio e per parlare delle tue annotazioni. Nulla parte da solo: i testi viaggiano solo quando fai una domanda.")}</p>
      </section>
      <section className="card mt-4">
        <h2 className="text-lg font-bold">{t("Shield per posizione")}</h2>
        <label className="mt-3 flex items-start gap-3">
          <input type="checkbox" checked={posShield} onChange={(e) => { setPosShield(e.target.checked); setPosShieldState(e.target.checked); }} className="mt-1 h-5 w-5 shrink-0 accent-primary" />
          <span className="text-sm">{t("Limita l'AI alla tua posizione di lettura")}</span>
        </label>
        <p className="mt-2 text-sm text-on-surface-variant">{t("Il capitolo più recente entra nel contesto della chat solo fino al punto in cui sei arrivato, come il resto dello Spoiler Shield. La posizione si ricorda da sola mentre leggi e non torna mai indietro.")}</p>
      </section>
      <section className="card mt-4">
        <h2 className="text-lg font-bold">{t("Privacy del titolo")}</h2>
        <label className="mt-3 flex items-start gap-3">
          <input type="checkbox" checked={titleAI} onChange={(e) => { setTitleAI(e.target.checked); setTitleAIState(e.target.checked); }} className="mt-1 h-5 w-5 shrink-0 accent-primary" />
          <span className="text-sm">{t("Comunica all'AI il titolo del libro")}</span>
        </label>
        <p className="mt-2 text-sm text-on-surface-variant">{t("Di default il titolo non viene mai inviato all'AI: chat e memoria funzionano uguale, ma i modelli non possono riconoscere il libro dal titolo e usarne la conoscenza (per esempio gli spoiler). Attivala solo se preferisci condividerlo.")}</p>
      </section>

      <section className="card mt-4 space-y-3">
        <h2 className="text-lg font-bold">{t("KOReader Sync")}</h2>
        <p className="text-sm text-on-surface-variant">{t("Riprendi la lettura dove l'hai lasciata, sia qui sia su KOReader (o un ereader con KOReader). Puoi puntare a qualunque server kosync, anche uno che usi già (stesse credenziali di KOReader): dall'app Android funziona sempre; dal browser il server deve consentire CORS. Se non ne hai uno, nel repository c'è un Worker Cloudflare pronto (worker/README.md).")}</p>
        {ksOn && <p className="text-sm font-semibold">{t("KOReader Sync attivo su questo dispositivo.")}</p>}
        <label className="block text-sm"><span className="font-semibold">{t("Indirizzo del server")}</span>
          <input value={ks.url} onChange={(e) => setKs({ ...ks, url: e.target.value })} placeholder="https://nome-tuo.workers.dev" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} className="field mt-1" />
        </label>
        {ksNote && <p className="text-xs text-on-surface-variant">{t("Indirizzo preimpostato sul server consigliato dello studio: memorizza solo l'impronta del libro, la percentuale e il nome del dispositivo (nessun contenuto dei libri). Puoi sostituirlo col tuo server kosync.")}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm"><span className="font-semibold">{t("Nome utente")}</span>
            <input value={ks.user} onChange={(e) => setKs({ ...ks, user: e.target.value })} autoCapitalize="none" autoCorrect="off" spellCheck={false} className="field mt-1" />
          </label>
          <label className="block text-sm"><span className="font-semibold">{t("Password")}</span>
            <input value={ks.pass} onChange={(e) => setKs({ ...ks, pass: e.target.value })} type="password" autoComplete="new-password" className="field mt-1" />
          </label>
        </div>
        <label className="block text-sm"><span className="font-semibold">{t("Nome di questo dispositivo")}</span>
          <input value={ks.device} onChange={(e) => setKs({ ...ks, device: e.target.value })} placeholder="reAIding" autoCapitalize="none" autoCorrect="off" spellCheck={false} className="field mt-1" />
        </label>
        <div className="flex flex-wrap gap-2">
          <button onClick={ksRegistrati} disabled={ksBusy !== ""} className="btn btn-filled">{ksBusy === "reg" ? t("Sto verificando...") : t("Registrati")}</button>
          <button onClick={ksAccedi} disabled={ksBusy !== ""} className="btn btn-tonal">{ksBusy === "login" ? t("Sto verificando...") : t("Accedi")}</button>
          {ksOn && <button onClick={ksDisconnetti} className="btn btn-outlined">{t("Disconnetti")}</button>}
        </div>
        {ksMsg && <p role="status" className={ksMsg.ok ? "banner" : "banner-error"}>{ksMsg.text}</p>}
        <p className="text-xs text-on-surface-variant">{t("La password non parte mai dal dispositivo: viaggia solo il suo codice (MD5), come fa KOReader. I libri aggiunti da ora sono già collegati; per i vecchi c'è «Collega il file EPUB» nel lettore (pannello Aa).")}</p>
      </section>

      <button onClick={rimuovi} className="btn btn-danger btn-sm mt-6"><Icon name="trash" className="h-4 w-4" />{t("Rimuovi chiave da questo dispositivo")}</button>

      <p className="mt-8 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <Link href="/aiuto" className="font-semibold text-primary underline">{t("Aiuto")}</Link>
        <Link href="/privacy" className="font-semibold text-primary underline">Privacy</Link>
        <Link href="/condizioni" className="font-semibold text-primary underline">{t("Condizioni d'uso")}</Link>
      </p>
    </main>
  );
}

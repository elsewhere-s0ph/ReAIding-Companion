import { get, set, del } from "idb-keyval";
import { AiError, chat } from "./llm";
import { EXTRACT_SYSTEM, cleanExtracted, parseLoose } from "./prompts";
import type { Work } from "./library";
import { activeProfile } from "./aiconfig";
import { aiTitle } from "./privacy";
import { t } from "@/lib/i18n";

// Memoria narrativa: una "scheda" per ogni capitolo analizzato, salvata sul dispositivo.
// SPOILER SHIELD: si analizzano solo capitoli <= capitolo corrente, e quando si mostra la scheda
// si usano solo i capitoli <= capitolo corrente (anche se in passato ne hai letti di più).
export type Entry = { nome: string; descrizione: string };
export type ChapterMem = {
  n: number; personaggi: Entry[]; luoghi: Entry[]; oggetti: Entry[]; eventi: string[]; misteri: string[]; relazioni?: { da: string; verso: string; tipo: string }[]; riassunto?: string;
};
export type MemStore = Record<number, ChapterMem>;

const key = (id: string) => `mem_${id}`;
const gkey = (id: string) => `memg_${id}`; // riassunti di gruppi di capitoli (cache)
// Un capitolo va (ri)analizzato se manca la scheda o il riassunto (le schede vecchie non lo hanno)
// Unione di due memorie: per ogni capitolo vince la scheda che ha il riassunto (a, se pari)
export function mergeMem(a: MemStore, b: MemStore): MemStore {
  const out: MemStore = { ...b };
  for (const k of Object.keys(a)) { const n = Number(k); out[n] = b[n] && b[n].riassunto && !a[n].riassunto ? b[n] : a[n]; }
  return out;
}
export const memSig = (m: MemStore) => Object.values(m || {}).map((c) => c.n + (c.riassunto ? "s" : "")).sort().join();
export const needsWork = (mem: MemStore, n: number) => !mem[n] || !mem[n].riassunto || !mem[n].relazioni; // anche i capitoli pre-relazioni vanno ri-analizzati
export async function loadMem(id: string): Promise<MemStore> { return ((await get(key(id))) as MemStore) || {}; }
export async function saveMem(id: string, m: MemStore) { await set(key(id), m); }
export async function clearMem(id: string) { await del(key(id)); await del(gkey(id)); }

// Un capitolo lungo viene letto a pezzi (max 4, distribuiti lungo il capitolo) per limitare la quota usata
const PIECE = 6000, MAX_PIECES = 4;
export function pieces(text: string): string[] {
  const all: string[] = [];
  for (let i = 0; i < text.length; i += PIECE) all.push(text.slice(i, i + PIECE));
  if (all.length <= MAX_PIECES) return all;
  const step = all.length / MAX_PIECES;
  return Array.from({ length: MAX_PIECES }, (_, i) => all[Math.floor(i * step)]);
}

async function callExtract(title: string, chapter: number, current: number, text: string) {
  // Spoiler Shield: mai analizzare un capitolo oltre quello a cui è arrivato il lettore
  if (chapter > current) throw new Error(t("Capitolo oltre quello corrente."));
  if (text.length < 50) throw new Error(t("Brano troppo corto."));
  if (activeProfile().provider === "local") throw new AiError("model", t("La memoria narrativa richiede un'AI esterna (Anthropic, OpenAI, Gemini...): i modelli sul dispositivo sono troppo piccoli per costruirla in modo affidabile. Le domande in chat funzionano comunque, anche usando la memoria già costruita."));
  let lastErr = "";
  // Prima il modello economico; se la scheda non è leggibile, quello principale
  for (const cheap of [true, false]) {
    try {
      const resp = await chat({
        system: EXTRACT_SYSTEM(aiTitle(title)),
        messages: [{ role: "user", content: `BRANO (capitolo ${chapter}):\n${text.slice(0, 7000)}` }],
        maxTokens: 1400, temperature: 0.1, cheap, bulk: true,
      });
      const d = parseLoose(resp);
      if (d && typeof d === "object") return cleanExtracted(d) as Omit<ChapterMem, "n">;
      lastErr = "risposta non leggibile: " + resp.slice(0, 120);
    } catch (e: any) {
      if (e instanceof AiError && e.kind !== "other") throw e; // chiave, credito, modello, rete: inutile riprovare
      lastErr = String(e?.message || e).slice(0, 200);
    }
  }
  throw new Error(t("L'AI non ha restituito una scheda leggibile. (dettaglio: {d})", { d: lastErr }));
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, "").trim();

function mergeEntries(list: Entry[]): Entry[] {
  const map = new Map<string, Entry>();
  for (const e of list) {
    const k = norm(e.nome); if (!k) continue;
    const old = map.get(k);
    if (!old) map.set(k, e);
    else if (e.descrizione.length > old.descrizione.length) map.set(k, { ...old, descrizione: e.descrizione });
  }
  return [...map.values()];
}
const uniq = (a: string[]) => [...new Map(a.map((x) => [norm(x), x] as const)).values()];

// Relazioni del capitolo: uniche per nomi normalizzati e tipo
function mergeRel(list: { da: string; verso: string; tipo: string }[]) {
  const map = new Map<string, { da: string; verso: string; tipo: string }>();
  for (const r of list) {
    if (!norm(r.da) || !norm(r.verso) || !r.tipo) continue;
    const k = norm(r.da) + "|" + norm(r.verso) + "|" + norm(r.tipo);
    if (!map.has(k)) map.set(k, r);
  }
  return [...map.values()].slice(0, 8);
}

export async function analyzeChapter(work: Work, n: number, current: number): Promise<ChapterMem> {
  if (n > current) throw new Error(t("Capitolo oltre quello corrente.")); // barriera Shield lato app
  const ch = work.chapters.find((c) => c.n === n);
  if (!ch) throw new Error(t("Capitolo non trovato."));
  const parts: Omit<ChapterMem, "n">[] = [];
  for (const p of pieces(ch.text)) {
    let res: Omit<ChapterMem, "n"> | null = null, err: unknown;
    for (let t = 0; t < 2 && !res; t++) {
      try { res = await callExtract(work.title, n, current, p); } catch (e) { err = e; if (e instanceof AiError && e.kind !== "other") break; }
    }
    if (!res) throw err instanceof Error ? err : new Error(t("Analisi non riuscita."));
    parts.push(res);
  }
  return {
    n,
    personaggi: mergeEntries(parts.flatMap((p) => p.personaggi)),
    luoghi: mergeEntries(parts.flatMap((p) => p.luoghi)),
    oggetti: mergeEntries(parts.flatMap((p) => p.oggetti)),
    eventi: uniq(parts.flatMap((p) => p.eventi)).slice(0, 6),
    misteri: uniq(parts.flatMap((p) => p.misteri)).slice(0, 4),
    relazioni: mergeRel(parts.flatMap((p) => p.relazioni || [])),
    riassunto: parts.map((p) => p.riassunto || "").filter(Boolean).join(" ").slice(0, 900),
  };
}

// Analizza i capitoli letti non ancora analizzati, uno alla volta; salva dopo ogni capitolo, si può interrompere
export async function buildMemory(
  work: Work, current: number, onStatus: (s: string) => void, shouldStop: () => boolean,
): Promise<{ done: number; error?: string }> {
  const mem = await loadMem(work.id);
  const todo = work.chapters.filter((c) => c.n <= current && needsWork(mem, c.n)).map((c) => c.n);
  let done = 0;
  for (const n of todo) {
    if (shouldStop()) break;
    onStatus(t("Analizzo il capitolo {n} ({i} di {total})...", { n, i: done + 1, total: todo.length }));
    try {
      mem[n] = await analyzeChapter(work, n, current);
      await saveMem(work.id, mem);
      done++;
    } catch (e: any) {
      return { done, error: e?.message || "Analisi interrotta." };
    }
  }
  return { done };
}

export type Item = { nome: string; first: number; note: { n: number; testo: string }[] };
export type Card = {
  personaggi: Item[]; luoghi: Item[]; oggetti: Item[];
  eventi: { n: number; testo: string }[]; misteri: { n: number; testo: string }[]; riassunti: { n: number; testo: string }[];
  relazioni: { da: string; verso: string; tipo: string; n: number }[];
  analizzati: number;
};

function collect(mem: MemStore, current: number, pick: (c: ChapterMem) => Entry[]): Item[] {
  const map = new Map<string, Item>();
  for (const c of Object.values(mem).filter((c) => c.n <= current).sort((a, b) => a.n - b.n)) {
    for (const e of pick(c)) {
      const k = norm(e.nome); if (!k) continue;
      const it = map.get(k) || { nome: e.nome, first: c.n, note: [] };
      if (e.descrizione) it.note.push({ n: c.n, testo: e.descrizione });
      map.set(k, it);
    }
  }
  // i più presenti (più capitoli) prima, poi per primo capitolo
  return [...map.values()].sort((a, b) => b.note.length - a.note.length || a.first - b.first);
}

// Relazioni visibili (Spoiler Shield gia applicato da chi chiama): ogni legame con il primo capitolo in cui appare
function relationsOf(vis: ChapterMem[]): { da: string; verso: string; tipo: string; n: number }[] {
  const seen = new Set<string>();
  const out: { da: string; verso: string; tipo: string; n: number }[] = [];
  for (const c of vis) for (const r of c.relazioni || []) {
    if (!norm(r.da) || !norm(r.verso)) continue;
    const k = norm(r.da) + "|" + norm(r.verso) + "|" + norm(r.tipo);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ ...r, n: c.n });
  }
  return out;
}

// Costruisce la scheda mostrabile: SOLO capitoli <= current
export function buildCard(mem: MemStore, current: number): Card {
  const vis = Object.values(mem).filter((c) => c.n <= current).sort((a, b) => a.n - b.n);
  return {
    personaggi: collect(mem, current, (c) => c.personaggi),
    luoghi: collect(mem, current, (c) => c.luoghi),
    oggetti: collect(mem, current, (c) => c.oggetti),
    eventi: vis.flatMap((c) => c.eventi.map((testo) => ({ n: c.n, testo }))),
    misteri: vis.flatMap((c) => c.misteri.map((testo) => ({ n: c.n, testo }))),
    riassunti: vis.filter((c) => c.riassunto).map((c) => ({ n: c.n, testo: c.riassunto as string })),
    relazioni: relationsOf(vis),
    analizzati: vis.length,
  };
}

// --- Appunti della scheda da dare all'AI insieme ai passaggi (sempre solo capitoli <= current) ---
export type Note = { chapter: number; text: string };

export function notesFor(mem: MemStore, current: number, query: string, spread: boolean): Note[] {
  const card = buildCard(mem, current); // già filtrata dallo Spoiler Shield
  const q = " " + norm(query) + " ";
  const notes: Note[] = [];
  const add = (it: Item, tipo: string) => {
    for (const n of it.note.slice(-3)) if (n.n <= current) notes.push({ chapter: n.n, text: `${it.nome} (${tipo}): ${n.testo}`.slice(0, 280) });
  };
  const mentioned = (it: Item) => norm(it.nome).split(" ").some((w) => w.length >= 3 && q.includes(" " + w + " "));
  for (const it of card.personaggi) if (mentioned(it)) add(it, "personaggio");
  for (const it of card.luoghi) if (mentioned(it)) add(it, "luogo");
  for (const it of card.oggetti) if (mentioned(it)) add(it, "oggetto");
  if (spread) {
    card.personaggi.slice(0, 6).forEach((it) => add(it, "personaggio"));
    card.misteri.slice(-5).forEach((m) => notes.push({ chapter: m.n, text: `Domanda aperta: ${m.testo}`.slice(0, 280) }));
  } else if (/mister|segret|domande? apert|irrisolt/.test(q)) {
    card.misteri.slice(-5).forEach((m) => notes.push({ chapter: m.n, text: `Domanda aperta: ${m.testo}`.slice(0, 280) }));
  }
  const seen = new Set<string>();
  return notes.filter((n) => n.chapter <= current && !seen.has(n.text) && seen.add(n.text)).slice(0, 16);
}

// --- Riassunti dei capitoli per le domande "globali" (trama fin qui, evoluzione, temi...) ---
// SPOILER SHIELD: solo capitoli <= current; un gruppo si crea solo se TUTTI i suoi capitoli sono <= current.
const SUM_BUDGET = 14000, GROUP = 5;
type Groups = Record<string, string>;

export async function summariesFor(mem: MemStore, workId: string, current: number): Promise<Note[]> {
  const vis = Object.values(mem).filter((c) => c.n <= current && c.riassunto).sort((a, b) => a.n - b.n);
  let total = vis.reduce((a, c) => a + (c.riassunto as string).length, 0);
  if (total <= SUM_BUDGET) return vis.map((c) => ({ chapter: c.n, text: c.riassunto as string }));
  // Troppi: i gruppi di 5 capitoli più vecchi si condensano (con cache). Gli ultimi restano singoli.
  let groups: Groups = ((await get(gkey(workId))) as Groups) || {};
  const out: Note[] = [];
  let i = 0;
  while (i < vis.length) {
    const g = vis.slice(i, i + GROUP);
    if (g.length === GROUP && total > SUM_BUDGET) {
      const k = `${g[0].n}-${g[GROUP - 1].n}`;
      let txt = groups[k];
      if (!txt) {
        try {
          txt = await chat({
            system: "Condense these chapter summaries of a book into ONE summary of at most 130 words. Keep chronology, main characters and key facts. Use only what is written. Write in the same language as the summaries. Reply with the summary only.",
            messages: [{ role: "user", content: g.map((c) => `Chapter ${c.n}: ${c.riassunto}`).join("\n") }],
            maxTokens: 400, temperature: 0.1, cheap: true, timeoutMs: 30000,
          });
          txt = txt.trim().slice(0, 900);
          if (txt) { groups = { ...groups, [k]: txt }; await set(gkey(workId), groups); }
        } catch { txt = ""; }
      }
      if (txt) {
        total -= g.reduce((a, c) => a + (c.riassunto as string).length, 0) - txt.length;
        out.push({ chapter: g[GROUP - 1].n, text: `[chapters ${g[0].n}-${g[GROUP - 1].n}] ${txt}` });
        i += GROUP; continue;
      }
    }
    out.push({ chapter: vis[i].n, text: (vis[i].riassunto as string).slice(0, 450) }); i++;
  }
  return out;
}

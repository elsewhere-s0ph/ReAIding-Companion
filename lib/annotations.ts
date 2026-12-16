import { get, set, del } from "idb-keyval";

// Annotazioni di un libro: evidenziazioni sul testo (con eventuale nota) e note libere
// di capitolo. L'ancoraggio di un'evidenziazione sono gli offset di carattere nel testo
// del capitolo: i libri non cambiano mai dopo l'importazione, quindi restano stabili;
// la citazione si salva comunque, per esportazione, backup e controlli futuri.
// Le cancellazioni lasciano una traccia (del: true), come i segnalibri: cosi
// l'unione di backup e sync non resuscita nulla.
export type Ann = {
  id: string;
  kind: "hl" | "note"; // "hl": evidenziazione sul testo; "note": nota libera di capitolo
  chapter: number;
  start: number; // solo "hl": inizio nel testo del capitolo
  end: number;   // solo "hl": fine nel testo del capitolo
  quote: string; // solo "hl": testo evidenziato
  color: number; // 0-4 (solo "hl")
  note: string;  // facoltativa per "hl", e tutto il testo per "note"
  ts: number;
  del?: boolean;
};

const key = (id: string) => "ann_" + id;

export async function loadAnn(id: string): Promise<Ann[]> { return ((await get(key(id))) as Ann[]) || []; }
export async function saveAnn(id: string, list: Ann[]) {
  if (!list.length) { await del(key(id)); return; }
  await set(key(id), list.slice(-600));
}
export const visibleAnn = (list: Ann[]) =>
  list.filter((a) => !a.del).sort((a, z) => a.chapter - z.chapter || a.start - z.start || a.ts - z.ts);

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export function newHl(chapter: number, start: number, end: number, quote: string, color: number): Ann {
  return { id: uid(), kind: "hl", chapter, start, end, quote: String(quote || "").slice(0, 300), color: Math.max(0, Math.min(4, color | 0)), note: "", ts: Date.now() };
}
export function newNote(chapter: number, note: string): Ann {
  return { id: uid(), kind: "note", chapter, start: 0, end: 0, quote: "", color: 0, note: String(note || "").slice(0, 2000), ts: Date.now() };
}
export function markDeleted(list: Ann[], id: string): Ann[] {
  return list.map((a) => (a.id === id ? { ...a, del: true, ts: Date.now() } : a));
}
// Unione tra elenchi (backup, dispositivi diversi): per ogni annotazione vince la piu recente
export function mergeAnn(a: Ann[] = [], b: Ann[] = []): Ann[] {
  const m = new Map<string, Ann>();
  for (const x of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) {
    if (!x || typeof x.id !== "string" || typeof x.chapter !== "number") continue;
    const o = m.get(x.id);
    if (!o || x.ts > o.ts) m.set(x.id, x);
  }
  return [...m.values()].sort((p, q) => p.ts - q.ts);
}
export const sameAnn = (a: Ann[] = [], b: Ann[] = []) =>
  a.length === b.length && a.every((x) => b.find((y) => y.id === x.id && y.ts === x.ts));

// Per l'AI, se lo permetti nelle Opzioni: solo capitoli gia letti, le piu recenti, testi brevi
export function annForAI(list: Ann[], current: number, max = 8): { chapter: number; text: string }[] {
  return visibleAnn(list)
    .filter((a) => a.chapter <= current && (a.kind === "note" ? !!a.note : true))
    .sort((a, z) => a.ts - z.ts)
    .slice(-max)
    .map((a) => ({ chapter: a.chapter, text: a.kind === "note" ? a.note.slice(0, 300) : (a.quote + (a.note ? " - " + a.note : "")).slice(0, 300) }));
}

// L'AI puo leggere le annotazioni? Di default no: le note sono private.
// La chiave si legge in companion.ts prima di ogni domanda (nessun invio automatico).
export const ANN_AI_KEY = "rc_ann_ai";
export const annAIOn = () => { try { return localStorage.getItem(ANN_AI_KEY) === "1"; } catch { return false; } };
export const setAnnAI = (on: boolean) => { try { localStorage.setItem(ANN_AI_KEY, on ? "1" : "0"); } catch { /* ignora */ } };

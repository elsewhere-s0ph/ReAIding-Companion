import { get, set, del } from "idb-keyval";

// Statistiche di lettura: secondi per giorno, per libro. Locali come tutto il resto.
// "rc_stats" -> { "<id libro>": { "AAAA-MM-GG": secondi } }
export type Stats = Record<string, Record<string, number>>;
export type DayTotals = Record<string, number>; // giorno -> secondi, somma di tutti i libri

const KEY = "rc_stats";

export const dayKey = (d: Date) =>
  d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");

export async function loadStats(): Promise<Stats> {
  try { return ((await get(KEY)) as Stats) || {}; } catch { return {}; }
}
export async function addReadTime(bookId: string, seconds: number) {
  if (!bookId || seconds < 5) return;
  const s = await loadStats();
  const b = s[bookId] || {};
  const day = dayKey(new Date());
  b[day] = (b[day] || 0) + Math.round(seconds);
  s[bookId] = b;
  try { await set(KEY, s); } catch { /* archivio pieno o chiuso: le statistiche non sono essenziali */ }
}
export async function clearStats() { try { await del(KEY); } catch { /* ignora */ } }

// Aggregazioni pure, così la pagina resta semplice
export function totalSeconds(s: Stats): number {
  let n = 0;
  for (const b of Object.values(s)) for (const v of Object.values(b)) n += v;
  return n;
}
export function byDay(s: Stats): DayTotals {
  const out: DayTotals = {};
  for (const b of Object.values(s)) for (const [d, v] of Object.entries(b)) out[d] = (out[d] || 0) + v;
  return out;
}
export function byBook(s: Stats): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, b] of Object.entries(s)) { let n = 0; for (const v of Object.values(b)) n += v; out[id] = n; }
  return out;
}
// Serie di giorni letti di fila: "viva" se hai letto oggi o ieri (il giorno di oggi non è ancora finito)
export function streakAlive(days: DayTotals): number {
  const now = new Date();
  const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  let d = days[dayKey(now)] ? now : days[dayKey(yest)] ? yest : null;
  let n = 0;
  while (d && days[dayKey(d)]) { n++; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1); }
  return n;
}
export function longestStreak(days: DayTotals): number {
  const ks = Object.keys(days).filter((k) => days[k] > 0).sort();
  let best = 0, run = 0, prev: Date | null = null;
  for (const k of ks) {
    const cur = new Date(k + "T12:00:00");
    const afterPrev = prev ? new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + 1) : null;
    run = afterPrev && afterPrev.getTime() === cur.getTime() ? run + 1 : 1;
    if (run > best) best = run;
    prev = cur;
  }
  return best;
}

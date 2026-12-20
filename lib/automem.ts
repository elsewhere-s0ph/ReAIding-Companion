"use client";
import { useEffect, useState } from "react";
import { activeProfile, hasKey } from "./aiconfig";
import { getWork } from "./library";
import { analyzeChapter, loadMem, saveMem, needsWork } from "./memory";
import { t } from "./i18n";

// Aggiornamento automatico della memoria mentre si legge (opzionale, spento di default).
// Analizza in background i capitoli appena finiti, al massimo MAX_PER_RUN per volta.
// Lo stato (running/error/chapter/done) arriva al lettore: l'utente deve sempre vedere
// che lo Spoiler Shield si sta aggiornando, e quando invece qualcosa si è fermato.
const KEY = "rc_automem";
const MAX_PER_RUN = 3;

export function autoMemOn(): boolean { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } }
export function dismissAutoMemError() { failed = ""; emit(); } // l'utente chiude l'avviso: il prossimo capitolo ci riprova comunque
export function setAutoMem(on: boolean) {
  try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* ignora */ }
  failed = ""; emit();
}

export type AutoMemSt = { running: boolean; error: string; chapter: number; done: number };
let st: AutoMemSt = { running: false, error: "", chapter: 0, done: 0 };
let failed = ""; // ferma il giro in corso; al capitolo dopo si riprova da soli (prima restava appeso fino al riavvio e i capitoli restavano muti)
let pending: { id: string; upTo: number } | null = null;
const emit = () => { st = { ...st, error: failed }; window.dispatchEvent(new Event("rc-automem")); };

export function useAutoMemStatus(): AutoMemSt {
  const [s, setS] = useState<AutoMemSt>({ running: false, error: "", chapter: 0, done: 0 });
  useEffect(() => { const u = () => setS(st); u(); window.addEventListener("rc-automem", u); return () => window.removeEventListener("rc-automem", u); }, []);
  return s;
}

// finished = ultimo capitolo completato (quello prima di quello che si apre)
export async function autoUpdateMemory(workId: string, finished: number): Promise<void> {
  if (!autoMemOn() || finished < 1) return;
  if (activeProfile().provider === "local" || !hasKey()) return; // la memoria richiede un'AI esterna
  if (st.running) { pending = { id: workId, upTo: finished }; return; }
  failed = ""; // il fallimento del capitolo scorso non condanna questo
  st = { running: true, error: "", chapter: 0, done: 0 }; emit();
  let more = false;
  try {
    const work = await getWork(workId);
    if (work) {
      const mem = await loadMem(work.id);
      // needsWork, non solo "scheda mancante": anche le schede vecchie (senza riassunto
      // o senza relazioni) si aggiornano da sole, così la Memoria non chiede mai a mano
      // quello che l'automem poteva fare (stesso criterio del pulsante manuale)
      const todo = work.chapters.filter((c) => c.n <= Math.min(finished, work.maxRead) && needsWork(mem, c.n)).map((c) => c.n).slice(0, MAX_PER_RUN);
      more = todo.length >= MAX_PER_RUN; // saltando avanti possono restare capitoli indietro: si continua a gruppetti
      for (const n of todo) {
        st = { ...st, chapter: n }; emit();
        const res = await analyzeChapter(work, n, work.maxRead); // barriera Spoiler Shield dentro analyzeChapter
        const cur = await loadMem(work.id); cur[n] = res; await saveMem(work.id, cur); // rilegge prima di salvare: niente conflitti col pulsante manuale
        st = { ...st, done: n }; emit();
      }
    }
  } catch (e: any) {
    failed = e?.message || t("Analisi non riuscita.");
  }
  st = { running: false, chapter: 0, done: st.done, error: failed }; emit();
  // capitoli rimasti indietro o arrivati mentre girava: un altro giro (si ferma da solo quando non c'è più nulla da fare)
  if (!failed && (more || pending)) { const p = pending || { id: workId, upTo: finished }; pending = null; await autoUpdateMemory(p.id, p.upTo); }
  else pending = null;
}

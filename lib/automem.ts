"use client";
import { useEffect, useState } from "react";
import { activeProfile, hasKey } from "./aiconfig";
import { getWork } from "./library";
import { analyzeChapter, loadMem, saveMem } from "./memory";
import { t } from "./i18n";

// Aggiornamento automatico della memoria mentre si legge (opzionale, spento di default).
// Analizza in background i capitoli appena finiti, al massimo MAX_PER_RUN per volta.
const KEY = "rc_automem";
const MAX_PER_RUN = 3;

export function autoMemOn(): boolean { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } }
export function setAutoMem(on: boolean) {
  try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* ignora */ }
  failed = ""; emit();
}

type St = { running: boolean; error: string };
let st: St = { running: false, error: "" };
let failed = ""; // dopo un errore (quota, chiave...) si ferma fino al prossimo riavvio o cambio di impostazione
let pending: { id: string; upTo: number } | null = null;
const emit = () => { st = { running: st.running, error: failed }; window.dispatchEvent(new Event("rc-automem")); };

export function useAutoMemStatus(): St {
  const [s, setS] = useState<St>({ running: false, error: "" });
  useEffect(() => { const u = () => setS(st); u(); window.addEventListener("rc-automem", u); return () => window.removeEventListener("rc-automem", u); }, []);
  return s;
}

// finished = ultimo capitolo completato (quello prima di quello che si apre)
export async function autoUpdateMemory(workId: string, finished: number): Promise<void> {
  if (!autoMemOn() || finished < 1 || failed) return;
  if (activeProfile().provider === "local" || !hasKey()) return; // la memoria richiede un'AI esterna
  if (st.running) { pending = { id: workId, upTo: finished }; return; }
  st = { running: true, error: "" }; emit();
  try {
    const work = await getWork(workId);
    if (work) {
      const mem = await loadMem(work.id);
      const todo = work.chapters.filter((c) => c.n <= Math.min(finished, work.maxRead) && !mem[c.n]).map((c) => c.n).slice(0, MAX_PER_RUN);
      for (const n of todo) {
        const res = await analyzeChapter(work, n, work.maxRead); // barriera Spoiler Shield dentro analyzeChapter
        const cur = await loadMem(work.id); cur[n] = res; await saveMem(work.id, cur); // rilegge prima di salvare: niente conflitti col pulsante manuale
      }
    }
  } catch (e: any) {
    failed = e?.message || t("Analisi non riuscita.");
  }
  st = { running: false, error: failed }; emit();
  if (pending && !failed) { const p = pending; pending = null; await autoUpdateMemory(p.id, p.upTo); }
  pending = null;
}

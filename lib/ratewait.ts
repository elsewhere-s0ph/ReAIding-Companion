"use client";
import { useEffect, useState } from "react";

// Stato dell'attesa quando il provider dice "troppe richieste": secondi che mancano (0 = nessuna attesa)
let secs = 0, cancelled = false;
const emit = () => { try { window.dispatchEvent(new Event("rc-ratewait")); } catch { /* ignora */ } };

export function setWait(s: number) { secs = s; emit(); }
export function cancelWait() { cancelled = true; }
export function wasCancelled(): boolean { return cancelled; }
export function resetCancel() { cancelled = false; }

// Conto alla rovescia di 1 secondo per volta; false se interrotto dall'utente
export async function countdown(total: number): Promise<boolean> {
  cancelled = false;
  try {
    for (let s = Math.ceil(total); s > 0; s--) {
      if (cancelled) return false;
      setWait(s);
      await new Promise((r) => setTimeout(r, 1000));
    }
    return !cancelled;
  } finally { setWait(0); }
}

export function useRateWait(): number {
  const [s, setS] = useState(0);
  useEffect(() => { const u = () => setS(secs); u(); window.addEventListener("rc-ratewait", u); return () => window.removeEventListener("rc-ratewait", u); }, []);
  return s;
}

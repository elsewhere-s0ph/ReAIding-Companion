// Posizione di lettura per capitolo (quanti caratteri hai letto): serve allo Shield per posizione.
// Come maxRead, non torna mai indietro: rileggere all'indietro non riapre la protezione.
import { get, set, del } from "idb-keyval";

export type PosMap = Record<number, number>;
const key = (id: string) => "pos_" + id;

export async function loadPos(id: string): Promise<PosMap> { return ((await get(key(id))) as PosMap) || {}; }
export async function savePos(id: string, n: number, chars: number) {
  const p = await loadPos(id);
  if ((p[n] ?? 0) < chars) { p[n] = chars; await set(key(id), p); }
}
export async function clearPos(id: string) { await del(key(id)); }
export function posShieldOn(): boolean { try { return localStorage.getItem("rc_pos_shield") !== "0"; } catch { return true; } }
export function setPosShield(on: boolean) { try { localStorage.setItem("rc_pos_shield", on ? "1" : "0"); } catch { /* ignora */ } }

"use client";
// Aggiornamenti dell'app Android (APK): come lo standard dello studio (Colophon),
// controlla l'ultima release pubblicata su GitHub, scarica l'APK e lo installa
// col plugin nativo SelfUpdate (che verifica lo SHA-256 prima di aprire l'installer).
import { selfUpdatePlugin } from "./appenv";

export type NativeRelease = { tag: string; version: string; url: string; sha256: string; notesUrl: string };

// Confronto di versioni cieco ai suffissi (v1.10-beta3 vale [1,10,0])
const verNum = (v: string): number[] => String(v || "").replace(/^[^\d]*/, "").split(/[.\-+]/).slice(0, 3).map((x) => parseInt(x, 10) || 0);
export const verGt = (a: string, b: string): boolean => {
  const x = verNum(a), y = verNum(b);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  return false;
};

// Ultima release pubblicata: "latest" se sei aggiornato, "offline"/"error" se il controllo non riesce
export async function checkNativeRelease(current: string): Promise<NativeRelease | "latest" | "offline" | "error"> {
  let res: Response;
  try {
    res = await fetch("https://api.github.com/repos/elsewhere-s0ph/ReAIding-Companion/releases/latest", { headers: { Accept: "application/vnd.github+json" }, cache: "no-store" });
  } catch { return "offline"; }
  if (!res.ok) return "error";
  let rel: any;
  try { rel = await res.json(); } catch { return "error"; }
  const tag = rel && typeof rel.tag_name === "string" ? rel.tag_name : "";
  if (!tag) return "error";
  if (!verGt(tag, current)) return "latest";
  let apk: any = null, sums: any = null;
  for (const a of rel.assets || []) {
    if (!a || typeof a.browser_download_url !== "string") continue;
    if (!apk && /\.apk$/i.test(a.name || "")) apk = a;
    if (!sums && /^SHA256SUMS(\.txt)?$/i.test(a.name || "")) sums = a;
  }
  if (!apk) return "error";
  const m = /^sha256:([0-9a-f]{64})$/i.exec(String(apk.digest || ""));
  let sha = m ? m[1].toLowerCase() : "";
  if (!sha && sums) {
    try {
      const tx = await (await fetch(sums.browser_download_url, { cache: "no-store" })).text();
      for (const ln of tx.split(/\r?\n/)) { const m = /^([0-9a-f]{64})\s+\*?(\S+)\s*$/i.exec(ln); if (m && m[2] === apk.name) sha = m[1].toLowerCase(); }
    } catch { /* sotto: senza SHA l'installazione si rifiuta */ }
  }
  return {
    tag, version: tag.replace(/^v/i, ""), url: apk.browser_download_url, sha256: sha,
    notesUrl: /^https:\/\/github\.com\//.test(rel.html_url || "") ? rel.html_url : "https://github.com/elsewhere-s0ph/ReAIding-Companion/releases/latest",
  };
}

// Scarica e installa: "need-permission" se serve il consenso a installare APK
export async function installNativeUpdate(rel: NativeRelease, onProgress: (pct: number) => void): Promise<"started" | "need-permission"> {
  const P = selfUpdatePlugin();
  if (!P) throw new Error("no-plugin");
  if (!rel.sha256) throw new Error("no-sha");
  const can = await P.canInstall();
  if (!can || !can.can) { await P.openInstallSettings(); return "need-permission"; }
  const h = await P.addListener("progress", (e: any) => onProgress(e && e.progress != null ? e.progress : 0));
  try {
    await P.downloadAndInstall({ url: rel.url, sha256: rel.sha256 });
    return "started";
  } finally { try { h.remove(); } catch { /* ignora */ } }
}

// Preferenza "Controlli in background" (solo app nativa)
const BGKEY = "rc_selfupd_bg";
export const bgChecksOn = (): boolean => { try { return localStorage.getItem(BGKEY) === "1"; } catch { return false; } };
export function setBgChecks(on: boolean) { try { localStorage.setItem(BGKEY, on ? "1" : "0"); } catch { /* ignora */ } }

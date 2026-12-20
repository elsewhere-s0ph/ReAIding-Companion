"use client";
// Tema dell'app: Auto (segue il telefono), Chiaro, Scuro o Carta E-Ink (lettori e-ink:
// monocromo, niente animazioni né blur). La scelta resta sul dispositivo.
export type ThemePref = "auto" | "light" | "dark" | "eink";
const KEY = "rc_theme";

export function getThemePref(): ThemePref {
  try { const v = localStorage.getItem(KEY); if (v === "light" || v === "dark" || v === "eink") return v; } catch { /* ignora */ }
  return "auto";
}
export function applyTheme(p: ThemePref = getThemePref()) {
  const r = document.documentElement;
  if (p === "auto") r.removeAttribute("data-theme"); else r.setAttribute("data-theme", p);
}
export function setThemePref(p: ThemePref) {
  try { if (p === "auto") localStorage.removeItem(KEY); else localStorage.setItem(KEY, p); } catch { /* ignora */ }
  applyTheme(p);
}

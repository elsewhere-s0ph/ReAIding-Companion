"use client";
import { PROVIDERS, loadConfig, maybePaid, saveConfig, type AiConfig, type Provider } from "./aiconfig";
import { chooseLang, getLangPref } from "./i18n";
import { applyTheme, getThemePref, setThemePref, type ThemePref } from "./theme";
import { t } from "./i18n";

// Backup delle sole impostazioni. NON contiene chiavi API né indirizzi di provider personalizzati:
// la promessa della Privacy è che le chiavi non finiscono mai in un file.
const TAG = "reaiding-companion-settings";
const PIDS = PROVIDERS.map((p) => p.id) as Provider[];
const rd = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const wr = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* ignora */ } };

export function exportSettings(): Blob {
  const c = loadConfig();
  const profiles: Record<string, { model: string; cheapModel: string }> = {};
  for (const p of PIDS) { const x = c.profiles[p]; if (x && (x.model || x.cheapModel)) profiles[p] = { model: x.model || "", cheapModel: x.cheapModel || "" }; }
  let reader: unknown = null; try { reader = JSON.parse(rd("rc_reader") || "null"); } catch { /* ignora */ }
  // Aspetti "solo per questo libro" (rc_look_<id>); il default generale viaggia in "reader"
  const looks: Record<string, unknown> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith("rc_look_")) continue;
      try { looks[k.slice("rc_look_".length)] = JSON.parse(rd(k) || "null"); } catch { /* ignora */ }
    }
  } catch { /* ignora */ }
  const data = {
    app: TAG, v: 2, exportedAt: new Date().toISOString(),
    settings: {
      lang: getLangPref(), theme: getThemePref(), reader, looks, font: Number(rd("rc_font")) || null, autoMemory: rd("rc_automem") === "1",
      ai: { provider: c.provider, fallbacks: c.fallbacks || [], profiles },
    },
  };
  return new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
}

export async function importSettings(file: File): Promise<{ ok: boolean; text: string }> {
  let d: any;
  try { d = JSON.parse(await file.text()); } catch { return { ok: false, text: t("Il file non è leggibile.") }; }
  if (!d || d.app !== TAG || !d.settings) return { ok: false, text: t("Questo non sembra un file di impostazioni di reAIding companion.") };
  const s = d.settings;
  if (s.lang === "auto" || s.lang === "it" || s.lang === "en") chooseLang(s.lang);
  if (s.theme === "auto" || s.theme === "light" || s.theme === "dark" || s.theme === "eink") setThemePref(s.theme as ThemePref);
  if (s.reader && typeof s.reader === "object") wr("rc_reader", JSON.stringify(s.reader));
  if (s.looks && typeof s.looks === "object") {
    for (const [id, lk] of Object.entries(s.looks)) {
      if (id && lk && typeof lk === "object") wr("rc_look_" + id, JSON.stringify(lk));
    }
  }
  // grandezza null nel file = mai personalizzata all'export (default 18): si azzera anche
  // la scelta attuale, altrimenti resta una grandezza vecchia invece di tornare al default
  if (typeof s.font === "number" && s.font >= 14 && s.font <= 30) wr("rc_font", String(s.font));
  else if (s.font === null) wr("rc_font", null);
  if (typeof s.autoMemory === "boolean") wr("rc_automem", s.autoMemory ? "1" : "0");
  let skippedPaid = false;
  const ai = s.ai;
  if (ai && typeof ai === "object") {
    const cur = loadConfig();
    const profiles = { ...cur.profiles };
    for (const p of PIDS) {
      const x = ai.profiles?.[p];
      if (x && typeof x === "object") profiles[p] = { apiKey: "", baseUrl: "", ...(profiles[p] || {}), model: String(x.model || "").slice(0, 120), cheapModel: String(x.cheapModel || "").slice(0, 120) };
    }
    const provider: Provider = PIDS.includes(ai.provider) ? ai.provider : cur.provider;
    // un provider a pagamento entra in catena solo con la conferma esplicita nelle Opzioni: qui non si riattiva da file
    const fallbacks: Provider[] = [];
    for (const p of Array.isArray(ai.fallbacks) ? ai.fallbacks : []) {
      if (!PIDS.includes(p) || p === "local" || p === provider || fallbacks.includes(p)) continue;
      if (maybePaid(p) && !(cur.fallbacks || []).includes(p)) { skippedPaid = true; continue; }
      fallbacks.push(p);
    }
    const next: AiConfig = { provider, profiles, fallbacks };
    saveConfig(next);
  }
  applyTheme();
  let text = t("Impostazioni ripristinate. Le chiavi API non sono nel file: se serve, inseriscile di nuovo in Opzioni.");
  if (skippedPaid) text += " " + t("I provider a pagamento nella catena di riserva vanno riattivati a mano in Opzioni.");
  return { ok: true, text };
}

"use client";
// Riconosce dove gira l'app: APK Android nativo (Capacitor), PWA installata o browser.
export type Env = "native" | "pwa" | "web";

export function appEnv(): Env {
  try {
    const C = (window as any).Capacitor;
    if (C && typeof C.isNativePlatform === "function" && C.isNativePlatform()) return "native";
  } catch { /* ignora */ }
  try {
    if ((window.matchMedia && window.matchMedia("(display-mode: standalone)").matches)
      || (navigator as any).standalone === true
      || (document.referrer || "").indexOf("android-app://") === 0) return "pwa";
  } catch { /* ignora */ }
  return "web";
}

// Un plugin nativo di Capacitor, se l'app gira nell'APK (sul web ritorna null)
export function nativePlugin(name: string): any | null {
  try {
    const C = (window as any).Capacitor;
    return (C && C.Plugins && C.Plugins[name]) || null;
  } catch { return null; }
}
export const selfUpdatePlugin = () => nativePlugin("SelfUpdate");

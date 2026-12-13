"use client";
// Salvataggio dei file prodotti dall'app.
// Nell'app Android (Capacitor) il download via <a download> non funziona e fallisce in silenzio:
// si usa il plugin nativo Downloads, che apre il selettore di sistema (nessun permesso richiesto).
// Contratto condiviso delle app dello studio: window.claude.use("downloads") (come Colophon).
// Sul web si torna al classico <a download>.
import { t } from "./i18n";

type DownloadsApi = { save: (o: { filename: string; data: Blob | string }) => Promise<unknown> };

declare global {
  interface Window { claude?: { use: (name: string) => Promise<DownloadsApi | null> } }
}

const blobToB64 = (b: Blob): Promise<string> => new Promise((res, rej) => {
  const fr = new FileReader();
  fr.onload = () => res(String(fr.result).split(",")[1] || "");
  fr.onerror = () => rej(new Error(t("Non sono riuscito a salvare il file.")));
  fr.readAsDataURL(b);
});

// Espone window.claude solo nell'app nativa; una volta sola, prima che serva.
export function installDownloadsBridge() {
  try {
    if (typeof window === "undefined" || window.claude) return;
    const C = (window as any).Capacitor;
    if (!(C && C.isNativePlatform && C.isNativePlatform())) return;
    window.claude = {
      use: async (name: string) => {
        if (name !== "downloads") return null;
        const P = C.Plugins && C.Plugins.Downloads;
        if (!P) return null;
        return {
          save: async (o: { filename: string; data: Blob | string }) => {
            const b64 = o.data instanceof Blob ? await blobToB64(o.data) : btoa(unescape(encodeURIComponent(o.data)));
            try {
              return await P.save({ filename: o.filename, data: b64 });
            } catch (err: any) {
              const m = (err && err.message) || "";
              if (/annullat|cancel/i.test(m)) { const e = new Error(t("Salvataggio annullato.")); (e as any).code = "declined"; throw e; }
              throw err;
            }
          },
        };
      },
    };
  } catch { /* ignora */ }
}

// Salva un file: nativo = selettore di sistema; web = <a download>. Ritorna true se ha usato il ponte nativo.
// Se l'utente annulla il selettore lancia un errore visibile ("Salvataggio annullato."), mai un finto successo.
export async function saveFile(filename: string, data: Blob | string): Promise<boolean> {
  installDownloadsBridge();
  let dl: DownloadsApi | null = null;
  try { dl = window.claude ? await window.claude.use("downloads") : null; } catch { dl = null; }
  if (dl) { await dl.save({ filename, data }); return true; }
  const blob = typeof data === "string" ? new Blob([data]) : data;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return false;
}

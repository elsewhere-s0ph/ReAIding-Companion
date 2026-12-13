"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { APP_VERSION } from "@/lib/legal";
import { chooseLang, getLang, getLangPref, t } from "@/lib/i18n";
import { getThemePref, setThemePref, type ThemePref } from "@/lib/theme";
import { exportSettings, importSettings } from "@/lib/settingsbackup";
import { faqEn, faqIt } from "./faq";

// Due accordion della home: Domande frequenti e Info e aggiornamenti (versione, lingua, tema, aggiornamenti, backup impostazioni).
const svg = (d: string, c = "h-6 w-6") => (<svg viewBox="0 0 24 24" aria-hidden="true" className={c} fill="currentColor"><path d={d} /></svg>);
const HELP = "M11 18h2v-2h-2v2zm1-16C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm0-14c-2.21 0-4 1.79-4 4h2c0-1.1.9-2 2-2s2 .9 2 2c0 2-3 1.75-3 5h2c0-2.25 3-2.5 3-5 0-2.21-1.79-4-4-4z";
const INFO = "M11 7h2v2h-2zm0 4h2v6h-2zm1-9C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z";

// Come "Sostieni il progetto": cambiando pagina e tornando in home gli accordion sono chiusi.
// Unica eccezione: cambiando lingua la pagina si ricostruisce sul posto, e allora restano aperti quelli che lo erano (una volta sola).
const opened = new Set<string>();
function keepOpenForLangSwitch() { try { opened.forEach((k) => sessionStorage.setItem(k, "1")); } catch { /* ignora */ } }
function Accordion({ icon, title, children, memo }: { icon: string; title: string; children: ReactNode; memo: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  useEffect(() => {
    try { if (sessionStorage.getItem(memo) === "1") { sessionStorage.removeItem(memo); setOpen(true); } } catch { /* ignora */ }
    return () => { opened.delete(memo); };
  }, [memo]);
  useEffect(() => { if (open) opened.add(memo); else opened.delete(memo); }, [open, memo]);
  const toggle = () => setOpen((o) => !o);
  return (
    <div className="rounded-[28px] bg-surface-container p-2">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={toggle} className="flex w-full items-center gap-4 rounded-[22px] p-3 text-left">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary-container text-on-primary-container">{svg(icon)}</span>
        <span className="flex-1 text-lg font-bold">{title}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true" className={`h-6 w-6 shrink-0 transition-transform duration-300 ${open ? "rotate-180" : ""}`} fill="currentColor"><path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z" /></svg>
      </button>
      <div id={id} hidden={!open} className="px-2 pb-2">{open && children}</div>
    </div>
  );
}

function Seg<T extends string>({ value, options, onPick, label }: { value: T; options: [T, string][]; onPick: (v: T) => void; label: string }) {
  return (
    <div className="flex flex-wrap gap-2" role="tablist" aria-label={label}>
      {options.map(([v, l]) => <button key={v} role="tab" aria-selected={value === v} onClick={() => onPick(v)} className="chip">{l}</button>)}
    </div>
  );
}

type Check = "idle" | "busy" | "latest" | "found" | "offline" | "unsupported";
async function checkUpdate(): Promise<Check> {
  if (!("serviceWorker" in navigator)) return "unsupported";
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return "unsupported";
  if (reg.waiting) return "found";
  if (!navigator.onLine) return "offline";
  try { await reg.update(); } catch { return "offline"; }
  if (reg.waiting) return "found";
  const w = reg.installing;
  if (!w) return "latest";
  return new Promise<Check>((res) => {
    const end = () => res(reg.waiting ? "found" : "latest");
    w.addEventListener("statechange", () => { if (w.state === "installed") end(); else if (w.state === "redundant") res("latest"); });
    setTimeout(end, 20000);
  });
}

function InfoBody() {
  const [, tick] = useState(0);
  const [theme, setTheme] = useState<ThemePref>("auto");
  const [lang, setLang] = useState<"auto" | "it" | "en">("auto");
  const [mode, setMode] = useState("");
  const [chk, setChk] = useState<Check>("idle");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTheme(getThemePref()); setLang(getLangPref());
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone;
    setMode(standalone ? t("App installata") : t("Browser"));
    const u = () => { setLang(getLangPref()); tick((n) => n + 1); };
    window.addEventListener("rc-lang", u); return () => window.removeEventListener("rc-lang", u);
  }, []);

  async function controlla() { setChk("busy"); setChk(await checkUpdate()); }
  async function aggiornaOra() { const reg = await navigator.serviceWorker.getRegistration(); reg?.waiting?.postMessage({ type: "SKIP_WAITING" }); }
  function scarica() {
    const url = URL.createObjectURL(exportSettings());
    const a = document.createElement("a"); a.href = url; a.download = "reaiding-impostazioni.json"; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setMsg({ ok: true, text: t("File salvato. Non contiene le chiavi API.") });
  }
  async function importa(f?: File | null) {
    if (!f) return;
    const r = await importSettings(f); setMsg(r);
    setTheme(getThemePref()); setLang(getLangPref()); if (file.current) file.current.value = "";
  }
  const row = "flex flex-col gap-2 border-t border-outline-variant py-3 first:border-t-0";
  const lab = "text-sm font-semibold";
  return (
    <div className="mt-3 rounded-[24px] bg-surface-lowest p-5">
      <div className={row}>
        <span className={lab}>{t("Versione")}</span>
        <span className="text-sm text-on-surface-variant">{APP_VERSION} · {mode}</span>
      </div>
      <div className={row}>
        <span className={lab}>{t("Lingua")}</span>
        <Seg label={t("Lingua")} value={lang} onPick={(v) => { keepOpenForLangSwitch(); chooseLang(v); setLang(v); }} options={[["auto", t("Auto")], ["it", "Italiano"], ["en", "English"]]} />
        <span className="text-xs text-on-surface-variant">{t("Auto segue la lingua del telefono.")}</span>
      </div>
      <div className={row}>
        <span className={lab}>{t("Tema")}</span>
        <Seg label={t("Tema")} value={theme} onPick={(v) => { setThemePref(v); setTheme(v); }} options={[["auto", t("Auto")], ["light", t("Chiaro")], ["dark", t("Scuro")]]} />
      </div>
      <div className={row}>
        <span className={lab}>{t("Aggiornamenti")}</span>
        <p className="text-sm text-on-surface-variant">{t("L'app si aggiorna da sola: quando c'è una versione nuova compare un avviso con il pulsante Aggiorna. Qui puoi controllare subito.")}</p>
        <button onClick={controlla} disabled={chk === "busy"} className="btn btn-tonal btn-sm self-start">{chk === "busy" ? t("Controllo...") : t("Controlla aggiornamenti")}</button>
        {chk === "latest" && <p role="status" className="text-sm font-semibold text-primary">{t("Sei aggiornato all'ultima versione disponibile.")}</p>}
        {chk === "found" && (<div role="status" className="space-y-2"><p className="text-sm font-semibold text-primary">{t("C'è una nuova versione.")}</p><button onClick={aggiornaOra} className="btn btn-filled btn-sm">{t("Aggiorna ora")}</button></div>)}
        {chk === "offline" && <p role="status" className="text-sm text-on-surface-variant">{t("Non riesco a controllare: sei offline?")}</p>}
        {chk === "unsupported" && <p role="status" className="text-sm text-on-surface-variant">{t("Questo browser non supporta gli aggiornamenti automatici.")}</p>}
      </div>
      <div className={row}>
        <span className={lab}>{t("Backup delle impostazioni")}</span>
        <p className="text-sm text-on-surface-variant">{t("Salva in un file tema, lingua, preferenze del lettore, memoria automatica e scelta di provider e modelli. Le chiavi API non sono incluse. I libri hanno il loro backup nella sezione Backup.")}</p>
        <div className="flex flex-wrap gap-2">
          <button onClick={scarica} className="btn btn-tonal btn-sm">{t("Salva impostazioni")}</button>
          <button onClick={() => file.current?.click()} className="btn btn-tonal btn-sm">{t("Ripristina impostazioni")}</button>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => importa(e.target.files?.[0])} />
        </div>
        {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-on-surface-variant" : "banner-error"}`}>{msg.text}</p>}
      </div>
    </div>
  );
}

export default function InfoCards() {
  const faq = getLang() === "en" ? faqEn : faqIt;
  return (
    <section aria-label={t("Domande e informazioni")} className="mt-10 space-y-3">
      <Accordion memo="rc_acc_faq" icon={HELP} title={t("Domande frequenti")}>
        <div className="mt-3 space-y-2">
          {faq.map((f) => (
            <details key={f.q} className="rounded-[20px] bg-surface-lowest p-4">
              <summary className="cursor-pointer list-none text-[15px] font-bold leading-snug">{f.q}</summary>
              <div className="mt-2 text-[15px] leading-relaxed text-on-surface-variant">{f.a}</div>
            </details>
          ))}
        </div>
      </Accordion>
      <Accordion memo="rc_acc_info" icon={INFO} title={t("Info e aggiornamenti")}><InfoBody /></Accordion>
    </section>
  );
}

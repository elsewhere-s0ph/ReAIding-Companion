"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { APP_VERSION } from "@/lib/legal";
import { chooseLang, getLang, getLangPref, t } from "@/lib/i18n";
import { getThemePref, setThemePref, type ThemePref } from "@/lib/theme";
import { exportSettings, importSettings } from "@/lib/settingsbackup";
import { saveFile } from "@/lib/savefile";
import { appEnv, selfUpdatePlugin, type Env } from "@/lib/appenv";
import { checkNativeRelease, installNativeUpdate, bgChecksOn, setBgChecks, type NativeRelease } from "@/lib/selfupdate";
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
  useEffect(() => {
    // la notifica di aggiornamento dell'app Android apre questo riquadro
    const openMe = (e: Event) => { if ((e as CustomEvent).detail === memo) setOpen(true); };
    window.addEventListener("rc-open-acc", openMe);
    return () => window.removeEventListener("rc-open-acc", openMe);
  }, [memo]);
  const toggle = () => setOpen((o) => !o);
  return (
    <div id={memo} className="rounded-[28px] bg-surface-container p-2">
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

type Check = "idle" | "busy" | "latest" | "found" | "offline" | "unsupported" | "error";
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
  const [env, setEnv] = useState<Env | null>(null);
  const [installed, setInstalled] = useState(APP_VERSION);
  const [rel, setRel] = useState<NativeRelease | null>(null);
  const [prog, setProg] = useState(-1);
  const [busyInst, setBusyInst] = useState(false);
  const [upd, setUpd] = useState<{ ok: boolean; text: string } | null>(null);
  const [bgOn, setBgOn] = useState(false);
  const [bgMsg, setBgMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTheme(getThemePref()); setLang(getLangPref());
    const e = appEnv(); setEnv(e);
    setMode(e === "native" ? t("App Android (APK)") : e === "pwa" ? t("App installata (PWA)") : t("Browser"));
    if (e === "native") selfUpdatePlugin()?.getInstalledVersion?.().then((v: any) => { if (v && v.version) setInstalled(String(v.version)); }).catch(() => {});
    setBgOn(bgChecksOn());
    const u = () => { setLang(getLangPref()); tick((n) => n + 1); };
    const chk = () => { if (appEnv() === "native") controllaNative(); else controlla(); };
    window.addEventListener("rc-lang", u);
    window.addEventListener("rc-check-update", chk);
    return () => { window.removeEventListener("rc-lang", u); window.removeEventListener("rc-check-update", chk); };
  }, []);

  async function controlla() { if (appEnv() === "native") return controllaNative(); setChk("busy"); setChk(await checkUpdate()); }
  async function aggiornaOra() { const reg = await navigator.serviceWorker.getRegistration(); reg?.waiting?.postMessage({ type: "SKIP_WAITING" }); }
  async function controllaNative() {
    setChk("busy"); setRel(null); setProg(-1); setUpd(null);
    const r = await checkNativeRelease(installed);
    if (r === "latest") { setChk("latest"); return; }
    if (r === "offline") { setChk("offline"); return; }
    if (r === "error") { setChk("error"); return; }
    setRel(r); setChk("found");
  }
  async function installa() {
    if (!rel) return;
    setBusyInst(true); setProg(0);
    try {
      const r = await installNativeUpdate(rel, (p) => setProg(p));
      setUpd(r === "need-permission"
        ? { ok: true, text: t("Consenti all'app di installare aggiornamenti dalla schermata che si apre, poi torna qui e riprova.") }
        : { ok: true, text: t("Scaricato e verificato. Conferma l'installazione nella schermata di Android.") });
    } catch (e: any) {
      setUpd(e?.message === "no-sha"
        ? { ok: false, text: t("Non riesco a verificare l'integrità del file: scarica l'APK dalla pagina della release.") }
        : { ok: false, text: t("Aggiornamento non riuscito. Riprova o scarica l'APK dalla pagina della release.") });
    } finally { setBusyInst(false); setProg(-1); }
  }
  async function toggleBg(on: boolean) {
    setBgOn(on); setBgMsg(null);
    try {
      const P = selfUpdatePlugin();
      if (on) { await P.requestNotificationPermission(); await P.scheduleBackgroundChecks(); setBgChecks(true); setBgMsg({ ok: true, text: t("Attivi: controllo ogni 12 ore.") }); }
      else { await P.cancelBackgroundChecks(); setBgChecks(false); setBgMsg({ ok: true, text: t("Disattivati.") }); }
    } catch { setBgOn(!on); setBgMsg({ ok: false, text: t("Non riesco a cambiare l'impostazione. Riprova.") }); }
  }
  async function scarica() {
    try {
      await saveFile("reaiding-impostazioni.json", exportSettings());
      setMsg({ ok: true, text: t("File salvato. Non contiene le chiavi API.") });
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || t("Non sono riuscito a salvare il file.") });
    }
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
        <span className="text-sm text-on-surface-variant">{installed} · {mode}</span>
      </div>
      <div className={row}>
        <span className={lab}>{t("Lingua")}</span>
        <Seg label={t("Lingua")} value={lang} onPick={(v) => { keepOpenForLangSwitch(); chooseLang(v); setLang(v); }} options={[["auto", t("Auto")], ["it", "Italiano"], ["en", "English"]]} />
        <span className="text-xs text-on-surface-variant">{t("Auto segue la lingua del telefono.")}</span>
      </div>
      <div className={row}>
        <span className={lab}>{t("Tema")}</span>
        <Seg label={t("Tema")} value={theme} onPick={(v) => { setThemePref(v); setTheme(v); }} options={[["auto", t("Auto")], ["light", t("Chiaro")], ["dark", t("Scuro")], ["eink", t("Carta E-Ink")]]} />
      </div>
      <div className={row}>
        <span className={lab}>{t("Aggiornamenti")}</span>
        {env !== "native" && <p className="text-sm text-on-surface-variant">{t("L'app si aggiorna da sola: quando c'è una versione nuova compare un avviso con il pulsante Aggiorna. Qui puoi controllare subito.")}</p>}
        {env === "native" && <p className="text-sm text-on-surface-variant">{t("L'app Android si aggiorna con un nuovo APK: controlla l'ultima versione pubblicata su GitHub, la scarica e la installa sopra quella attuale. I tuoi dati restano al loro posto.")}</p>}
        <button onClick={controlla} disabled={chk === "busy"} className="btn btn-tonal btn-sm self-start">{chk === "busy" ? t("Controllo...") : t("Controlla aggiornamenti")}</button>
        {chk === "latest" && <p role="status" className="text-sm font-semibold text-primary">{t("Sei aggiornato all'ultima versione disponibile.")}</p>}
        {chk === "found" && env !== "native" && (<div role="status" className="space-y-2"><p className="text-sm font-semibold text-primary">{t("C'è una nuova versione.")}</p><button onClick={aggiornaOra} className="btn btn-filled btn-sm">{t("Aggiorna ora")}</button></div>)}
        {chk === "found" && env === "native" && rel && (
          <div role="status" className="space-y-2">
            <p className="text-sm font-semibold text-primary">{t("È disponibile la versione {v} (tu hai la {u}).", { v: rel.version, u: installed })}</p>
            {prog >= 0 && <p className="text-sm text-on-surface-variant">{t("Download in corso... {n}%", { n: prog })}</p>}
            <div className="flex flex-wrap items-center gap-3">
              <button onClick={installa} disabled={busyInst || prog >= 0} className="btn btn-filled btn-sm">{t("Installa l'aggiornamento")}</button>
              <a href={rel.notesUrl} target="_blank" rel="noreferrer" className="text-sm font-semibold text-primary underline">{t("Note della versione")}</a>
            </div>
          </div>
        )}
        {chk === "offline" && <p role="status" className="text-sm text-on-surface-variant">{t("Non riesco a controllare: sei offline?")}</p>}
        {chk === "error" && <p role="status" className="text-sm text-on-surface-variant">{t("Non riesco a controllare in questo momento. Riprova più tardi.")}</p>}
        {chk === "unsupported" && <p role="status" className="text-sm text-on-surface-variant">{t("Questo browser non supporta gli aggiornamenti automatici.")}</p>}
        {upd && <p role={upd.ok ? "status" : "alert"} className={`text-sm ${upd.ok ? "text-on-surface-variant" : "banner-error"}`}>{upd.text}</p>}
      </div>
      {env === "native" && (
        <div className={row}>
          <span className={lab}>{t("Controlli in background")}</span>
          <label className="flex items-start gap-3">
            <input type="checkbox" checked={bgOn} onChange={(e) => toggleBg(e.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-[rgb(var(--c-primary))]" />
            <span className="text-sm text-on-surface-variant">{t("Controlla ogni 12 ore se è uscita una nuova versione e avisami con una notifica.")}</span>
          </label>
          {bgMsg && <p role="status" className={`text-sm ${bgMsg.ok ? "text-on-surface-variant" : "text-error"}`}>{bgMsg.text}</p>}
        </div>
      )}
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

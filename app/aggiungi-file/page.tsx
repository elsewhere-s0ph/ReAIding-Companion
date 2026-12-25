"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { parseEpub, parseMobi, type Parsed } from "@/lib/parsers";
import { saveWork } from "@/lib/library";
import { saveSpine } from "@/lib/kox";
import Cover from "../copertina";
import { Icon, TopBar } from "../ui";
import { t } from "@/lib/i18n";
import { takeSharedFile } from "@/lib/sharebook";

export default function AggiungiFile() {
  const [p, setP] = useState<Parsed | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<{ i: number; tot: number; name: string } | null>(null);

  async function onFile(f: File | undefined) {
    if (!f) return;
    setMsg({ ok: true, text: t("Lettura in corso...") }); setP(null); setSaved(false);
    try {
      const name = f.name.toLowerCase();
      if (name.endsWith(".epub")) setP(await parseEpub(f));
      else if (name.endsWith(".mobi") || name.endsWith(".azw3")) setP(await parseMobi(f));
      else { setMsg({ ok: false, text: t("Formati supportati: EPUB e MOBI.") }); return; }
      setMsg(null);
    } catch {
      setMsg({ ok: false, text: t("Non riesco a leggere questo file. Se arriva da un negozio potrebbe avere protezione DRM: in quel caso non posso aprirlo.") });
    }
  }

  // Più file insieme: uno alla volta (così i libri pesanti non si sommano in memoria) e
  // si salvano subito, senza passare dall'anteprima
  async function onFiles(list: FileList | null) {
    const files = list ? Array.from(list) : [];
    if (files.length === 0) return;
    if (files.length === 1) { onFile(files[0]); return; }
    let ok = 0;
    const failed: string[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      setP(null); setSaved(false); setMsg(null);
      setQueue({ i: i + 1, tot: files.length, name: f.name });
      try {
        const name = f.name.toLowerCase();
        let parsed: Parsed | null = null;
        if (name.endsWith(".epub")) parsed = await parseEpub(f);
        else if (name.endsWith(".mobi") || name.endsWith(".azw3")) parsed = await parseMobi(f);
        if (!parsed || parsed.chapters.length === 0) throw new Error("empty");
        const id = crypto.randomUUID();
        await saveWork({ id, title: parsed.title, author: parsed.author, kind: "libro", cover: parsed.cover, chapters: parsed.chapters, current: 1, maxRead: 1, createdAt: Date.now(), pmd5: parsed.pmd5 });
        await saveSpine(id, parsed.spineXhtml); // mappa capitolo↔DOM: il sync KOReader al carattere (silenziosa se manca)
        ok++;
      } catch { failed.push(f.name); }
    }
    setQueue(null);
    setMsg(failed.length === 0
      ? { ok: true, text: t("{n} libri aggiunti alla libreria.", { n: ok }) }
      : { ok: false, text: t("{n} aggiunti, {m} non riusciti: {list}", { n: ok, m: failed.length, list: failed.join(", ") }) });
  }

  // Il libro arrivato dall'esterno (app Android: "Apri con" o condivisione)
  useEffect(() => {
    const grab = () => { const f = takeSharedFile(); if (f) onFile(f); };
    grab();
    window.addEventListener("rc-shared", grab);
    return () => window.removeEventListener("rc-shared", grab);
  }, []);

  // Lo Spoiler Shield lavora per capitolo: con pochi capitoli giganti protegge meno
  function avvisoCapitoli(): string | null {
    if (!p || p.chapters.length === 0) return null;
    const sizes = p.chapters.map((c) => (c.text || "").length);
    const tot = sizes.reduce((a, b) => a + b, 0);
    if (p.chapters.length === 1) return t("Questo libro risulta di un solo capitolo: lo Spoiler Shield non potrà proteggerti dagli spoiler, perché l'AI vedrebbe tutto il libro. Se puoi, prova con un'altra edizione del file (EPUB) divisa in capitoli.");
    if (tot > 20000 && Math.max(...sizes) / tot > 0.4) return t("Un capitolo occupa gran parte del libro: lo Spoiler Shield proteggerà meno, perché agisce capitolo per capitolo. Se puoi, prova con un'altra edizione del file.");
    return null;
  }

  async function salva() {
    if (!p) return;
    const id = crypto.randomUUID();
    await saveWork({ id, title: p.title, author: p.author, kind: "libro", cover: p.cover, chapters: p.chapters, current: 1, maxRead: 1, createdAt: Date.now(), pmd5: p.pmd5 });
    await saveSpine(id, p.spineXhtml); // mappa capitolo↔DOM: il sync KOReader al carattere (silenziosa se manca)
    setSaved(true);
  }

  return (
    <main>
      <TopBar title={t("Aggiungi un libro")} back="/" backLabel={t("Torna alla home")} />
      <button type="button" onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); onFiles(e.dataTransfer.files); }}
        className={`mt-2 flex w-full flex-col items-center gap-3 rounded-[28px] border-2 border-dashed px-6 py-10 text-center transition ${drag ? "border-primary bg-primary-container" : "border-outline-variant bg-surface-container hover:bg-surface-high"}`}>
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-primary-container text-on-primary-container"><Icon name="upload" className="h-8 w-8" /></span>
        <span className="text-lg font-semibold">{t("Scegli un file EPUB o MOBI")}</span>
        <span className="text-sm text-on-surface-variant">{t("Il libro resta sul tuo dispositivo.")} {t("Puoi sceglierne più di uno.")} <span className="hidden md:inline">{t("Puoi anche trascinarlo qui.")}</span></span>
      </button>
      <input ref={input} type="file" accept=".epub,.mobi,.azw3" multiple className="hidden" onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />

      {queue && <p role="status" className="banner mt-4">{t("Aggiungo {i} di {tot}: {name}", { i: queue.i, tot: queue.tot, name: queue.name })}</p>}
      {msg && <p role="status" className={`mt-4 ${msg.ok ? "banner" : "banner-error"}`}>{msg.text}</p>}

      {p && (
        <section className="card mt-6">
          <div className="flex gap-4">
            <Cover work={{ title: p.title, cover: p.cover }} className="h-36 w-24" />
            <div className="min-w-0">
              <h2 className="font-serif text-xl font-semibold leading-snug">{p.title}</h2>
              <p className="mt-1 text-sm text-on-surface-variant">{p.author || t("Autore non trovato")}</p>
              <p className="mt-1 text-sm text-on-surface-variant">{t("{n} capitoli", { n: p.chapters.length })}</p>
            </div>
          </div>
          <ul className="mt-4 max-h-44 space-y-1 overflow-auto rounded-xl bg-surface p-3 text-sm">
            {p.chapters.slice(0, 30).map((c) => <li key={c.n} className="truncate"><span className="text-on-surface-variant">{c.n}.</span> {c.title.slice(0, 60)}</li>)}
          </ul>
          {avvisoCapitoli() && <p role="status" className="banner-error mt-3 text-sm">{avvisoCapitoli()}</p>}
          {p.chapters.length === 0 && <p className="mt-3 text-sm text-error">{t("Nessun testo trovato nel file.")}</p>}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button onClick={salva} disabled={saved || p.chapters.length === 0} className="btn btn-filled flex-1 sm:flex-none">
              {saved ? <><Icon name="check" className="h-5 w-5" />{t("Salvato")}</> : t("Salva in libreria")}
            </button>
            {saved && <Link href="/libreria" className="btn btn-tonal flex-1 sm:flex-none">{t("Vai alla libreria")}</Link>}
          </div>
        </section>
      )}
    </main>
  );
}

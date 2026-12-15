"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { getLastOpened, getWork, listBooks, type BookMeta, type Work } from "@/lib/library";
import Cover from "../copertina";
import { Empty, Icon, TopBar, AiChip } from "../ui";
import { buildCard, buildMemory, clearMem, loadMem, needsWork, type Card, type Item, type MemStore } from "@/lib/memory";
import { t } from "@/lib/i18n";
import { cancelWait, useRateWait } from "@/lib/ratewait";
import { fileName, memoriaMarkdown } from "@/lib/exportnotes";
import { saveFile } from "@/lib/savefile";

type Tab = "riassunti" | "personaggi" | "luoghi" | "oggetti" | "misteri" | "eventi";
const TABS: { id: Tab; label: string }[] = [
  { id: "riassunti", label: "Riassunti" }, { id: "personaggi", label: "Personaggi" }, { id: "luoghi", label: "Luoghi" }, { id: "oggetti", label: "Oggetti" },
  { id: "misteri", label: "Misteri" }, { id: "eventi", label: "Eventi" },
]; // le etichette si traducono al momento di mostrarle

// Senza libro scelto (apertura dalla home) mostra l'elenco dei libri già analizzati; con ?id= (dal lettore, dalla chat, dalla libreria) apre la memoria di quel libro.
export default function Memoria() {
  return (
    <Suspense fallback={<main><TopBar title={t("Memoria")} back="/" backLabel={t("Home")} /><p className="mt-4 text-sm text-on-surface-variant">{t("Caricamento...")}</p></main>}>
      <Scelta />
    </Suspense>
  );
}

// Lista e libro sono la STESSA rotta (/memoria, con o senza ?id=): l'id va letto con useSearchParams,
// che reagisce ai cambi di query. Con window.location.search al mount il tap sulla card non
// rimontava il componente (Next non rimonta la stessa pagina) e non succedeva nulla.
function Scelta() {
  const id = useSearchParams().get("id");
  return id ? <Libro id={id} /> : <Elenco />;
}

function Elenco() {
  const [rows, setRows] = useState<{ b: BookMeta; done: number }[] | null>(null);
  useEffect(() => {
    (async () => {
      const [books, last] = await Promise.all([listBooks(), getLastOpened()]);
      const all = await Promise.all(books.map(async (b) => ({ b, done: Object.keys(await loadMem(b.id)).length })));
      const scanned = all.filter((r) => r.done > 0);
      scanned.sort((x, y) => (y.b.id === last ? 1 : 0) - (x.b.id === last ? 1 : 0)); // l'ultimo aperto per primo
      setRows(scanned);
    })();
  }, []);
  return (
    <main>
      <TopBar title={t("Memoria")} sub={t("I libri che hai già analizzato")} back="/" backLabel={t("Home")} />
      {rows === null && <p className="mt-4 text-sm text-on-surface-variant">{t("Caricamento...")}</p>}
      {rows && rows.length === 0 && (
        <Empty icon="bulb" title={t("Nessun libro analizzato")}>
          <p>{t("Apri un libro dalla libreria, entra in Memoria e premi \"Aggiorna memoria\": comparirà qui.")}</p>
          <Link href="/libreria" className="btn btn-filled mt-6">{t("Vai alla libreria")}</Link>
        </Empty>
      )}
      {rows && rows.length > 0 && (
        <ul className="mt-2 space-y-3">
          {rows.map(({ b, done }) => (
            <li key={b.id}>
              <Link href={`/memoria?id=${b.id}`} className="card card-lift flex gap-4 hover:bg-surface-high">
                <Cover work={b} ribbon={false} className="h-28 w-20 shrink-0" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-serif text-lg font-bold leading-snug">{b.title}</span>
                  <span className="truncate text-sm text-on-surface-variant">{b.author || t("Autore non indicato")}</span>
                  <span className="mt-auto pt-2 text-xs font-semibold text-on-surface-variant">{t(done === 1 ? "{n} capitolo analizzato" : "{n} capitoli analizzati", { n: done })} · {t("letto fino al cap. {n}", { n: b.maxRead })}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function Libro({ id }: { id: string }) {
  const [others, setOthers] = useState(false);
  useEffect(() => { listBooks().then(async (bs) => { let n = 0; for (const b of bs) if (Object.keys(await loadMem(b.id)).length) n++; setOthers(n > 1); }); }, [id]);
  const [work, setWork] = useState<Work | null>(null);
  const [state, setState] = useState<"loading" | "missing" | "ok">("loading");
  const [mem, setMem] = useState<MemStore>({});
  const [tab, setTab] = useState<Tab>("riassunti");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const stop = useRef(false);
  const wait = useRateWait();

  useEffect(() => {
    getWork(id).then(async (w) => {
      if (!w) { setState("missing"); return; }
      setWork(w); setMem(await loadMem(w.id)); setState("ok");
    });
  }, [id]);

  if (state === "loading") return <main><TopBar title={t("Memoria")} back="/libreria" backLabel={t("Libreria")} /><p className="mt-4 text-sm text-on-surface-variant">{t("Caricamento...")}</p></main>;
  if (state === "missing" || !work) return (
    <main>
      <TopBar title={t("Memoria")} back="/libreria" backLabel={t("Libreria")} />
      <Empty icon="bulb" title={t("Libro non trovato")}><p>{t("Aprilo dalla libreria.")}</p><Link href="/libreria" className="btn btn-filled mt-6">{t("Vai alla libreria")}</Link></Empty>
    </main>
  );

  const current = work.maxRead; // limite Spoiler Shield: fin dove hai letto
  const card: Card = buildCard(mem, current); // SOLO capitoli <= capitolo corrente
  const missing = work.chapters.filter((c) => c.n <= current && needsWork(mem, c.n)).length;
  const oldCards = work.chapters.filter((c) => c.n <= current && mem[c.n] && !mem[c.n].riassunto).length;

  async function aggiorna() {
    if (!work) return;
    stop.current = false; setBusy(true); setError(""); setStatus("");
    const r = await buildMemory(work, current, setStatus, () => stop.current);
    setMem(await loadMem(work.id));
    if (r.error && !stop.current) setError(r.error + " " + t("I capitoli già analizzati sono stati salvati: puoi riprovare più tardi."));
    setStatus(stop.current ? t("Interrotto. Quello fatto è salvato.") : r.error ? "" : t("Fatto: {n} capitoli analizzati.", { n: r.done }));
    setBusy(false);
  }
  async function azzera() {
    if (!work || !window.confirm(t("Cancellare la memoria narrativa di questo libro? Dovrai rianalizzare i capitoli."))) return;
    await clearMem(work.id); setMem({}); setStatus("");
  }
  // Esporta la memoria narrativa in Markdown: un file portabile da rileggere fuori dall'app
  async function esporta() {
    if (!work) return;
    try {
      await saveFile(fileName(work.title) + "-memoria.md", new Blob([memoriaMarkdown(work, mem, current)], { type: "text/markdown" }));
      setStatus(t("Memoria esportata."));
    } catch { setStatus(t("Non riesco a salvare il file.")); }
  }

  const list = (items: Item[], vuoto: string) =>
    items.length === 0 ? <p className="mt-4 text-sm text-on-surface-variant">{vuoto}</p> : (
      <ul className="mt-3 space-y-3">
        {items.map((it) => (
          <li key={it.nome} className="card">
            <p className="font-semibold">{it.nome} <span className="ml-1 text-xs font-normal text-on-surface-variant">{t("dal cap. {n}", { n: it.first })}</span></p>
            <ul className="mt-1 space-y-1 text-sm">
              {it.note.slice(-3).map((n, i) => <li key={i}><span className="text-xs text-on-surface-variant">{t("Cap. {n}", { n: n.n })}</span> {n.testo}</li>)}
            </ul>
          </li>
        ))}
      </ul>
    );

  const lineList = (items: { n: number; testo: string }[], vuoto: string) =>
    items.length === 0 ? <p className="mt-4 text-sm text-on-surface-variant">{vuoto}</p> : (
      <ul className="mt-3 space-y-2">
        {items.map((e, i) => <li key={i} className="card py-3 text-sm"><span className="text-xs font-semibold text-primary">{t("Cap. {n}", { n: e.n })}</span><br />{e.testo}</li>)}
      </ul>
    );

  return (
    <main>
      <TopBar title={t("Memoria")} sub={work.title} back="/libreria" backLabel={t("Libreria")}
        actions={<Link href={`/lettore?id=${work.id}`} aria-label={t("Torna a leggere")} className="icon-btn"><Icon name="book" /></Link>} />
      {others && <p className="mb-2 mt-1 px-1 text-sm"><Link href="/memoria" className="font-semibold text-primary underline">{t("Memoria degli altri libri")}</Link></p>}
      <p className="banner mt-2 flex items-start gap-3">
        <Icon name="shield" className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <span>{t("Hai letto fino al capitolo {n} di {total}. La scheda mostra solo ciò che hai letto fino a qui: il resto resta nascosto.", { n: current, total: work.chapters.length })}</span>
      </p>

      <div className="mt-4 space-y-3">
        {!busy ? (
          <button onClick={aggiorna} disabled={missing === 0} className="btn btn-filled w-full">
            <Icon name="spark" className="h-5 w-5" />{missing === 0 ? t("Memoria aggiornata") : t(missing === 1 ? "Aggiorna memoria ({n} capitolo)" : "Aggiorna memoria ({n} capitoli)", { n: missing })}
          </button>
        ) : (
          <button onClick={() => { stop.current = true; cancelWait(); }} className="btn btn-outlined w-full">{t("Ferma")}</button>
        )}
        {busy && <div className="progress" aria-hidden><span className="animate-pulse" style={{ width: "100%" }} /></div>}
        <AiChip />
        {wait > 0 && busy && <p role="status" className="banner text-sm">{t("Limite di richieste al minuto raggiunto: riprendo da solo tra {s} s. Non chiudere la pagina.", { s: wait })}</p>}
        {status && <p role="status" className="text-sm text-on-surface-variant">{status}</p>}
        {error && <p role="alert" className="banner-error">{error}</p>}
      </div>

      <div className="-mx-1 mt-6 flex gap-2 overflow-x-auto px-1 pb-1" role="tablist">
        {TABS.map((tb) => (
          <button key={tb.id} role="tab" aria-selected={tab === tb.id} onClick={() => setTab(tb.id)} className="chip">{t(tb.label)}</button>
        ))}
      </div>

      {card.analizzati === 0 ? (
        <p className="mt-4 text-sm text-on-surface-variant">{t("Nessun capitolo analizzato. Premi \"Aggiorna memoria\" per costruire la scheda dai capitoli che hai letto.")}</p>
      ) : (
        <>
          {tab === "riassunti" && (
            <>
              {oldCards > 0 && <p className="mt-3 text-xs text-on-surface-variant">{t("Alcuni capitoli analizzati con una versione precedente non hanno ancora il riassunto: premi \"Aggiorna memoria\" per aggiungerlo.")}</p>}
              {lineList(card.riassunti, t("Nessun riassunto ancora: premi \"Aggiorna memoria\"."))}
            </>
          )}
          {tab === "personaggi" && list(card.personaggi, t("Nessun personaggio trovato finora."))}
          {tab === "luoghi" && list(card.luoghi, t("Nessun luogo trovato finora."))}
          {tab === "oggetti" && list(card.oggetti, t("Nessun oggetto importante trovato finora."))}
          {tab === "misteri" && (
            <>
              <p className="mt-3 text-xs text-on-surface-variant">{t("Domande aperte emerse nei capitoli letti. Alcune potrebbero essere già risolte più avanti nel tuo percorso di lettura.")}</p>
              {lineList(card.misteri, t("Nessun mistero aperto finora."))}
            </>
          )}
          {tab === "eventi" && lineList(card.eventi, t("Nessun evento registrato finora."))}
        </>
      )}

      {card.analizzati > 0 && (
        <div className="mt-6 flex flex-wrap gap-2">
          <button onClick={esporta} className="btn btn-tonal btn-sm"><Icon name="download" className="h-4 w-4" />{t("Esporta memoria in Markdown")}</button>
          <button onClick={azzera} className="btn btn-danger btn-sm"><Icon name="trash" className="h-4 w-4" />{t("Cancella la memoria di questo libro")}</button>
        </div>
      )}
      <p className="mt-4 text-xs text-on-surface-variant">{t("Le schede sono create dall'AI e possono contenere errori o omissioni. Anche la chat le usa per rispondere meglio (sempre solo fino al capitolo {n}).", { n: current })}</p>
    </main>
  );
}

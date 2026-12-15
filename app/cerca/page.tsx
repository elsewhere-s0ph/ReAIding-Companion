"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { getWork, listBooks, type Work } from "@/lib/library";
import { clearSearches, getSearches, pushSearch } from "@/lib/searchhist";
import { Empty, TopBar } from "../ui";
import { t } from "@/lib/i18n";

// Un risultato per capitolo (il primo), raggruppati per libro come nel lettore
type Hit = { book: Work; n: number; title: string; snip: string };
const BS = String.fromCharCode(92); // controbarra: rende sicuri i caratteri speciali nelle query
const esc = (x: string) => x.replace(/[^0-9A-Za-zÀ-ÖØ-öø-ÿ]/g, (c) => BS + c);

export default function Cerca() {
  const [query, setQuery] = useState("");
  const [works, setWorks] = useState<Work[] | null>(null);
  const [hist, setHist] = useState<string[]>([]);

  useEffect(() => {
    setHist(getSearches());
    listBooks().then(async (metas) => {
      const all: Work[] = [];
      for (const m of metas) { const w = await getWork(m.id); if (w) all.push(w); }
      setWorks(all);
    });
  }, []);

  const hits = useMemo(() => {
    const q = query.trim();
    if (!works || q.length < 2) return [] as Hit[];
    const re = new RegExp(esc(q), "i");
    const out: Hit[] = [];
    for (const w of works) {
      let perBook = 0;
      for (const c of w.chapters) {
        if (c.n > w.maxRead) break; // Spoiler Shield: si cerca solo nei capitoli già letti
        const m = re.exec(c.text);
        if (!m) continue;
        const a = Math.max(0, m.index - 40);
        out.push({ book: w, n: c.n, title: c.title, snip: (a > 0 ? "…" : "") + c.text.slice(a, m.index + q.length + 60).replace(/\s+/g, " ") + "…" });
        if (++perBook >= 5) break;
      }
      if (out.length >= 40) break;
    }
    return out;
  }, [query, works]);

  function registra() { pushSearch(query.trim()); setHist(getSearches()); }

  const q2 = query.trim().length >= 2;
  return (
    <main>
      <TopBar title={t("Cerca")} back="/libreria" backLabel={t("Libreria")} />
      <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") registra(); }}
        placeholder={t("Cerca in tutti i libri letti")} aria-label={t("Cerca in tutti i libri letti")} className="field mt-4" autoFocus />
      {works === null && <p className="mt-4 text-sm text-on-surface-variant">{t("Caricamento...")}</p>}
      {works !== null && works.length === 0 && (
        <Empty icon="book" title={t("Nessun libro")}>
          <p>{t("Aggiungi il tuo primo libro per iniziare a leggere.")}</p>
          <Link href="/aggiungi-file" className="btn btn-filled mt-6">{t("Aggiungi un libro")}</Link>
        </Empty>
      )}
      {!q2 && hist.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2" aria-label={t("Ricerche recenti")}>
          <p className="text-sm font-bold">{t("Ricerche recenti")}</p>
          {hist.map((h) => <button key={h} type="button" onClick={() => setQuery(h)} className="chip">{h}</button>)}
          <button type="button" onClick={() => { clearSearches(); setHist([]); }} className="btn btn-text btn-sm">{t("Cancella")}</button>
        </div>
      )}
      {q2 && works !== null && hits.length === 0 && <p className="mt-4 text-sm text-on-surface-variant">{t("Nessun risultato nei capitoli letti.")}</p>}
      {q2 && hits.length > 0 && (
        <>
          <p className="mt-4 text-xs text-on-surface-variant">{t("La ricerca copre solo i capitoli che hai già letto: nessuno spoiler.")}</p>
          <ul className="mt-2 space-y-1">
            {hits.map((h, i) => (
              <li key={h.book.id + "-" + h.n + "-" + i}>
                {(i === 0 || hits[i - 1].book.id !== h.book.id) && <p className="mb-1 mt-3 text-sm font-bold">{h.book.title}</p>}
                <Link href={"/lettore?id=" + h.book.id + "&cap=" + h.n + "&q=" + encodeURIComponent(query.trim())} className="block rounded-2xl p-2 text-left hover:bg-on-surface/5">
                  <span className="block text-xs font-bold text-primary">{t("Cap. {n}", { n: h.n })} · {h.title.slice(0, 40)}</span>
                  <span className="block text-sm text-on-surface-variant">{h.snip}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}

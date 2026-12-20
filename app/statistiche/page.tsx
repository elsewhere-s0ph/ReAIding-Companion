"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { listBooks, type BookMeta } from "@/lib/library";
import { byBook, byDay, clearStats, dayKey, loadStats, longestStreak, streakAlive, totalSeconds, type Stats } from "@/lib/stats";
import Cover from "../copertina";
import { Empty, Icon, TopBar, Wavy } from "../ui";
import { numLocale, t } from "@/lib/i18n";

// Tempo di lettura in forma compatta: "45 min", "3 h 20 min"
const fmt = (secs: number) => {
  const h = Math.floor(secs / 3600);
  const m = Math.round((secs % 3600) / 60);
  if (h <= 0) return m + " min";
  return m > 0 ? h + " h " + m + " min" : h + " h";
};
const WD_IT = ["D", "L", "M", "M", "G", "V", "S"]; // ripiego se Intl non fosse disponibile

export default function Statistiche() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [books, setBooks] = useState<BookMeta[] | null>(null);
  const [note, setNote] = useState("");
  useEffect(() => { loadStats().then(setStats); listBooks().then(setBooks); }, []);

  const days = useMemo(() => (stats ? byDay(stats) : {}), [stats]);
  // Iniziali dei giorni della settimana nella lingua dell'app (it: D L M M G V S · en: S M T W T F S).
  // L'1 gennaio 2023 era domenica: i sette giorni che seguono coprono lun..sab nell'ordine di getDay().
  // L'app si ricostruisce al cambio lingua, quindi la memo a montaggio basta.
  const wd = useMemo(() => Array.from({ length: 7 }, (_, i) => {
    try { return new Intl.DateTimeFormat(numLocale(), { weekday: "narrow" }).format(new Date(2023, 0, i + 1)); } catch { return WD_IT[i]; }
  }), []);
  const rows = useMemo(() => {
    const out: { key: string; label: string; secs: number }[] = [];
    const now = new Date();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      out.push({ key: dayKey(d), label: wd[d.getDay()], secs: days[dayKey(d)] || 0 });
    }
    return out;
  }, [days, wd]);
  const max = Math.max(60, ...rows.map((r) => r.secs));
  const perBook = useMemo(() => (stats ? byBook(stats) : {}), [stats]);
  const readBooks = useMemo(() => {
    if (!books) return [];
    return books.filter((b) => (perBook[b.id] || 0) > 0).sort((a, z) => (perBook[z.id] || 0) - (perBook[a.id] || 0));
  }, [books, perBook]);

  async function azzera() {
    if (!window.confirm(t("Azzerare tutte le statistiche di lettura?"))) return;
    await clearStats();
    setStats(await loadStats());
    setNote(t("Statistiche azzerate."));
  }

  if (!stats || !books) return (
    <main>
      <TopBar title={t("Statistiche")} back="/" backLabel={t("Home")} />
      <p className="mt-4 text-sm text-on-surface-variant">{t("Caricamento...")}</p>
    </main>
  );

  const empty = Object.keys(days).length === 0;
  return (
    <main>
      <TopBar title={t("Statistiche")} back="/" backLabel={t("Home")}
        actions={empty ? undefined : <button onClick={azzera} aria-label={t("Azzera statistiche")} title={t("Azzera statistiche")} className="icon-btn"><Icon name="trash" /></button>} />
      {empty ? (
        <Empty icon="eye" title={t("Ancora nessuna statistica")}>
          <p>{t("Leggi qualche capitolo e qui troviamo tempo di lettura, serie di giorni e progressi.")}</p>
          <Link href="/libreria" className="btn btn-filled mt-6">{t("Vai alla libreria")}</Link>
        </Empty>
      ) : (
        <>
          <section aria-label={t("Tempo totale")} className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="card p-4"><p className="text-xs font-bold text-on-surface-variant">{t("Tempo totale")}</p><p className="mt-1 text-2xl font-bold">{fmt(totalSeconds(stats))}</p></div>
            <div className="card p-4"><p className="text-xs font-bold text-on-surface-variant">{t("Oggi")}</p><p className="mt-1 text-2xl font-bold">{fmt(days[dayKey(new Date())] || 0)}</p></div>
            <div className="card p-4"><p className="text-xs font-bold text-on-surface-variant">{t("Serie attuale")}</p><p className="mt-1 text-2xl font-bold">{streakAlive(days)}</p><p className="text-xs text-on-surface-variant">{t("giorni di fila")}</p></div>
            <div className="card p-4"><p className="text-xs font-bold text-on-surface-variant">{t("Serie più lunga")}</p><p className="mt-1 text-2xl font-bold">{longestStreak(days)}</p><p className="text-xs text-on-surface-variant">{t("giorni di fila")}</p></div>
          </section>

          <section aria-label={t("Ultimi 14 giorni")} className="card mt-4 p-4">
            <h2 className="text-lg font-bold">{t("Ultimi 14 giorni")}</h2>
            <div className="mt-3 flex h-40 items-end gap-1.5" role="img" aria-label={t("Minuti di lettura degli ultimi 14 giorni")}>
              {rows.map((r) => (
                <div key={r.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                  <span className="text-[10px] font-bold text-on-surface-variant">{r.secs > 0 ? Math.max(1, Math.round(r.secs / 60)) : ""}</span>
                  <div title={r.key + " · " + fmt(r.secs)} className={"w-full rounded-full " + (dayKey(new Date()) === r.key ? "bg-primary" : "bg-secondary-container")} style={{ height: Math.min(85, Math.max(4, Math.round((r.secs / max) * 85))) + "%" }} />
                  <span className="text-[10px] font-bold text-on-surface-variant">{r.label}</span>
                </div>
              ))}
            </div>
          </section>

          <section aria-label={t("Per libro")} className="mt-4">
            <h2 className="mb-2 text-lg font-bold">{t("Per libro")}</h2>
            <ul className="stagger grid gap-3 md:grid-cols-2">
              {readBooks.map((b) => (
                <li key={b.id} className="card flex gap-3 p-3.5">
                  <Cover work={b} ribbon={b.current > 1} className="h-24 w-16" />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <Link href={"/lettore?id=" + b.id} className="truncate font-bold hover:underline">{b.title}</Link>
                    <p className="text-xs text-on-surface-variant">{t("Capitolo {n} di {total}", { n: b.current, total: b.chapterCount })}</p>
                    <div className="mt-1"><Wavy value={b.current} max={b.chapterCount} /></div>
                    <p className="mt-2 text-sm font-bold text-primary">{fmt(perBook[b.id] || 0)}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      {note && <p role="status" className="mt-3 text-sm text-on-surface-variant">{note}</p>}
    </main>
  );
}

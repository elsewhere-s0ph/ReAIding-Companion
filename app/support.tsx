"use client";
import { useId, useState, type ReactNode } from "react";
import { KOFI_URL, LANDING_URL, STUDIO_URL } from "@/lib/legal";
import { t } from "@/lib/i18n";

// Sezione "Sostieni il progetto" della home: accordion chiuso all'inizio, poi i link esterni.
const svg = (d: string, c = "h-6 w-6") => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={c} fill="currentColor"><path d={d} /></svg>
);
const CUP = "M4 19h14v2H4v-2zM20 3H6v10c0 1.1.9 2 2 2h6c1.1 0 2-.9 2-2v-3h4c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 5h-4V5h4v3zM8 1h1.5v1.5H8V1zm3 0h1.5v1.5H11V1z";
const HEART = "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z";
const ARROW = "M7 7h10v10h-2V10.41L6.41 19 5 17.59 13.59 9H7V7z";
const GLOBE = "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm6.93 6h-2.95a15.65 15.65 0 00-1.38-3.56A8.03 8.03 0 0118.93 8zM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96zM4.26 14C4.1 13.36 4 12.69 4 12s.1-1.36.26-2h3.38c-.08.66-.14 1.32-.14 2s.06 1.34.14 2H4.26zm.82 2h2.95c.32 1.25.78 2.45 1.38 3.56A7.99 7.99 0 015.08 16zm2.95-8H5.08a7.99 7.99 0 014.33-3.56A15.65 15.65 0 008.03 8zM12 19.96c-.83-1.2-1.48-2.53-1.91-3.96h3.82c-.43 1.43-1.08 2.76-1.91 3.96zM14.34 14H9.66c-.09-.66-.16-1.32-.16-2s.07-1.35.16-2h4.68c.09.65.16 1.32.16 2s-.07 1.34-.16 2zm.25 5.56c.6-1.11 1.06-2.31 1.38-3.56h2.95a8.03 8.03 0 01-4.33 3.56zM16.36 14c.08-.66.14-1.32.14-2s-.06-1.34-.14-2h3.38c.16.64.26 1.31.26 2s-.1 1.36-.26 2h-3.38z";

const ext = { target: "_blank", rel: "noopener noreferrer" } as const;

export default function SupportCard() {
  const [open, setOpen] = useState(false);
  const id = useId();
  const panel: ReactNode = (
    <div className="mt-3 rounded-[24px] bg-surface-lowest p-5">
      <h3 className="text-lg font-bold">{t("Sostieni reAIding companion")}</h3>
      <p className="mt-1 text-sm text-on-surface-variant">{t("L'app è gratis, senza pubblicità e senza account. Se ti torna utile, un caffè aiuta a tenerla viva e a farla crescere.")}</p>
      <a href={KOFI_URL} {...ext} className="btn btn-filled mt-4 w-full">{svg(HEART, "h-5 w-5")}{t("Offrimi un caffè su")}<span className="whitespace-nowrap">Ko-fi</span></a>
      <p className="mt-3 text-center text-sm text-on-surface-variant">{t("Nessun obbligo, nessun contenuto bloccato.")}</p>
      <p className="mt-2 flex justify-center"><span className="inline-flex items-center gap-1.5 rounded-full bg-primary-container px-3 py-1 text-sm font-semibold text-on-primary-container">{svg("M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z", "h-4 w-4")}{t("Tutto resta gratis per tutti")}</span></p>
    </div>
  );
  return (
    <section aria-label={t("Sostieni il progetto")} className="mt-10">
      <div className="rounded-[28px] bg-surface-container p-2">
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-4 rounded-[22px] p-3 text-left">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary-container text-on-primary-container">{svg(CUP)}</span>
          <span className="flex-1 text-lg font-bold">{t("Sostieni il progetto")}</span>
          <svg viewBox="0 0 24 24" aria-hidden="true" className={`h-6 w-6 shrink-0 transition-transform duration-300 ${open ? "rotate-180" : ""}`} fill="currentColor"><path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z" /></svg>
        </button>
        <div id={id} hidden={!open} className="px-2 pb-2">{open && panel}</div>
      </div>
      <div className="mt-5 flex flex-col items-center gap-3 text-sm">
        <a href={KOFI_URL} {...ext} className="inline-flex items-center gap-2 font-semibold text-on-surface-variant">{svg(CUP, "h-4 w-4")}{t("Sostieni")}</a>
        <hr className="w-52 border-outline-variant" />
        <p className="text-on-surface-variant">{t("Un progetto di")} <a href={STUDIO_URL} {...ext} className="inline-flex items-center gap-1 border-b border-primary font-bold text-on-surface">Little Elsewhere{svg(ARROW, "h-3.5 w-3.5")}</a></p>
        <a href={LANDING_URL} {...ext} className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-outline-variant bg-surface-lowest px-5 font-semibold">{svg(GLOBE, "h-5 w-5")}{t("Tutte le funzionalità")}{svg(ARROW, "h-4 w-4")}</a>
      </div>
    </section>
  );
}

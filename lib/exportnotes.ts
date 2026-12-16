import type { Work, BookMeta } from "./library";
import type { Bookmark } from "./bookmarks";
import type { Ann } from "./annotations";
import type { MemStore } from "./memory";
import { t } from "./i18n";

// Nome di file sicuro, ricavato dal titolo del libro
export const fileName = (title: string) =>
  title.split("").filter((c) => /[0-9A-Za-zÀ-ÖØ-öø-ÿ ]/.test(c)).join("").trim().slice(0, 60).replace(/ /g, "-") || "reaiding";

const header = (w: Work | BookMeta, out: string[]) => {
  out.push("# " + w.title);
  if (w.author) out.push("_" + w.author + "_");
  out.push("");
};

// Segnalibri di un libro in Markdown
export function bookmarksMarkdown(w: Work | BookMeta, bms: Bookmark[]): string {
  const out: string[] = [];
  header(w, out);
  out.push("## " + t("Segnalibri"));
  out.push("");
  for (const b of bms) out.push("- " + t("Cap. {n}", { n: b.chapter }) + " (" + Math.round(b.y * 100) + "%): " + b.label);
  out.push("");
  out.push("_" + t("Esportato da ReAIding Companion") + "_");
  return out.join("\n");
}

// Memoria narrativa in Markdown: SOLO i capitoli fino al limite dello Spoiler Shield,
// come la pagina che la mostra
export function memoriaMarkdown(w: Work | BookMeta, mem: MemStore, current: number): string {
  const out: string[] = [];
  header(w, out);
  const ns = Object.keys(mem).map(Number).filter((n) => mem[n] && n <= current).sort((a, b) => a - b);
  if (!ns.length) out.push(t("Nessun capitolo analizzato."));
  for (const n of ns) {
    const c = mem[n];
    out.push("");
    out.push("## " + t("Cap. {n}", { n }));
    if (c.riassunto) { out.push(""); out.push(c.riassunto); }
    const sec = (label: string, items: { nome: string; descrizione: string }[]) => {
      if (!items.length) return;
      out.push("");
      out.push("**" + label + ":**");
      for (const e of items) out.push("- " + e.nome + ": " + e.descrizione);
    };
    sec(t("Personaggi"), c.personaggi || []);
    sec(t("Luoghi"), c.luoghi || []);
    sec(t("Oggetti"), c.oggetti || []);
    if ((c.eventi || []).length) { out.push(""); out.push("**" + t("Eventi") + ":**"); for (const e of c.eventi) out.push("- " + e); }
    if ((c.misteri || []).length) { out.push(""); out.push("**" + t("Misteri") + ":**"); for (const m of c.misteri) out.push("- " + m); }
  }
  out.push("");
  out.push("_" + t("Esportato da ReAIding Companion") + "_");
  return out.join("\n");
}

// Annotazioni di un libro (evidenziazioni e note) in Markdown
export function annotationsMarkdown(w: Work | BookMeta, list: Ann[]): string {
  const out: string[] = [];
  header(w, out);
  out.push("## " + t("Annotazioni"));
  out.push("");
  if (!list.length) out.push(t("Nessuna annotazione. Seleziona una frase nel testo per evidenziarla o aggiungere una nota."));
  for (const a of list) {
    if (a.kind === "note") { out.push("- " + t("Cap. {n}", { n: a.chapter }) + " \u00b7 " + t("Nota del capitolo") + ": " + a.note); continue; }
    out.push("- " + t("Cap. {n}", { n: a.chapter }) + ": " + "\u201c" + a.quote + "\u201d" + (a.note ? " \u00b7 " + a.note : ""));
  }
  out.push("");
  out.push("_" + t("Esportato da ReAIding Companion") + "_");
  return out.join("\n");
}

import JSZip from "jszip";
import { initMobiFile, initKf8File } from "@lingo-reader/mobi-parser";
import { xhtmlText } from "./kox";
import type { Chapter } from "./library";
import { partialMD5 } from "./kosync";

export type Parsed = { title: string; author: string; cover?: string; chapters: Chapter[]; pmd5?: string; spineXhtml?: { f: number; h: string; c?: number }[] };
// spineXhtml: l'XHTML grezzo degli item dello spine di ogni EPUB. Serve al sync ESATTO
// con KOReader (lib/kox.ts): ri-costruisce il DOM come lo vede crengine per puntare la
// posizione al carattere dentro il capitolo, non solo alla sua cima. c = caratteri del
// testo pulito dell'item: il peso di OGNI item nella percentuale del libro intero
// (lib/kox.ts itemCharsOf), anche quelli scartati dai capitoli perché troppo corti.

const clean = (s: string) => s.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

// Il testo del capitolo nasce dallo STESSO walk del sync (lib/kox.ts): un solo modo di
// estrarre testo da un XHTML, così il testo salvato all'import e la mappa capitolo↔DOM
// combaciano per costruzione. Fino a qui c'era una pre-elaborazione testuale prima del
// parse (due replace: <br> → \n, \n dopo i tag di blocco chiusi): sui libri veri perdeva
// gli a capi dei <br> con attributi e dei tag di blocco mai chiusi (p e li senza
// chiusura, <p/>), il testo non combaciava più col walk e la mappa del sync si spegneva
// in silenzio: il record mandato tornava alla sola cima del capitolo. Bonus: gli a capi
// persi ora riappaiono anche nel testo letto in app.
function htmlToText(html: string): { text: string; head?: string } {
  return xhtmlText(html) ?? { text: "" };
}

// Se il libro arriva in un unico blocco, lo divide cercando "Capitolo N"; altrimenti per lunghezza
function splitText(raw: string): Chapter[] {
  const text = clean(raw);
  const re = /^\s*((?:cap[ií]tulo|capitolo|chapter|parte)\s+[\dIVXLC]+[^\n]{0,60})$/gim;
  const marks: { i: number; t: string }[] = [];
  for (const m of text.matchAll(re)) marks.push({ i: m.index ?? 0, t: m[1].trim() });
  if (marks.length >= 2)
    return marks.map((m, k) => ({ n: k + 1, title: m.t, text: text.slice(m.i, k + 1 < marks.length ? marks[k + 1].i : undefined) }));
  const words = text.split(/\s+/), out: Chapter[] = [];
  for (let i = 0, n = 1; i < words.length; i += 4000, n++)
    out.push({ n, title: "Sezione " + n, text: words.slice(i, i + 4000).join(" ") });
  return out;
}

function finalize(items: { text: string; head?: string; frag?: number }[]): Chapter[] {
  const kept = items.filter((x) => x.text.length >= 300);
  if (kept.length >= 2) return kept.map((x, k) => ({ n: k + 1, title: x.head || "Capitolo " + (k + 1), text: x.text, frag: x.frag }));
  return splitText(kept.map((x) => x.text).join("\n\n")); // senza frammenti (libro in un file solo o diviso da noi): il sync KOReader resta solo in percentuale
}

// Riduce la copertina (circa 240 px di larghezza) per occupare poco spazio
async function shrink(blob: Blob, w = 240): Promise<string | undefined> {
  const bmp = await createImageBitmap(blob);
  const h = Math.round((bmp.height * w) / bmp.width);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  c.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
  return c.toDataURL("image/jpeg", 0.8);
}

async function epubCover(zip: JSZip, opf: Document, base: string): Promise<string | undefined> {
  try {
    const items = Array.from(opf.getElementsByTagName("item"));
    let item = items.find((i) => (i.getAttribute("properties") || "").split(" ").includes("cover-image"));
    if (!item) {
      const meta = Array.from(opf.getElementsByTagName("meta")).find((m) => m.getAttribute("name") === "cover");
      const id = meta?.getAttribute("content");
      item = items.find((i) => i.getAttribute("id") === id);
    }
    const href = item?.getAttribute("href");
    if (!item || !href) return undefined;
    const f = zip.file(base + decodeURIComponent(href));
    if (!f) return undefined;
    const blob = new Blob([await f.async("uint8array")], { type: item.getAttribute("media-type") || "image/jpeg" });
    return await shrink(blob);
  } catch { return undefined; }
}

export async function parseEpub(file: File): Promise<Parsed> {
  const buf = await file.arrayBuffer();
  const pmd5 = partialMD5(new Uint8Array(buf)); // impronta alla KOReader: stesso file = stesso libro nel sync
  const zip = await JSZip.loadAsync(buf);
  const read = async (p: string) => (await zip.file(p)?.async("string")) || "";
  const xml = (s: string) => new DOMParser().parseFromString(s, "application/xml");

  const opfPath = xml(await read("META-INF/container.xml")).querySelector("rootfile")?.getAttribute("full-path") || "";
  const opf = xml(await read(opfPath));
  const base = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1) : "";
  const title = opf.getElementsByTagName("dc:title")[0]?.textContent?.trim() || file.name.replace(/\.epub$/i, "");
  const author = opf.getElementsByTagName("dc:creator")[0]?.textContent?.trim() || "";

  const manifest: Record<string, string> = {};
  Array.from(opf.getElementsByTagName("item")).forEach((it) => { manifest[it.getAttribute("id") || ""] = it.getAttribute("href") || ""; });

  const items: { text: string; head?: string; frag?: number }[] = [];
  const spineXhtml: { f: number; h: string }[] = [];
  let frag = 0; // 1-based: la posizione nello spine è il numero del DocFragment di crengine, quello che KOReader usa negli XPointer
  for (const ref of Array.from(opf.getElementsByTagName("itemref"))) {
    frag++;
    const href = manifest[ref.getAttribute("idref") || ""];
    if (href) {
      const h = await read(base + decodeURIComponent(href)); // letto una volta sola: testo, mappa e caratteri dallo stesso sorgente
      const t = htmlToText(h);
      spineXhtml.push({ f: frag, h, c: t.text.length });
      items.push({ ...t, frag });
    }
  }
  return { title, author, cover: await epubCover(zip, opf, base), chapters: finalize(items), pmd5, spineXhtml };
}

// MOBI / AZW3 (senza DRM). I file protetti da DRM non vengono letti: non aggiro le protezioni.
// Copertina MOBI/AZW3. Il parser incluso la scarta quando il suo indice è 0 (molto comune nei file di Calibre),
// quindi la leggo direttamente dalla risorsa indicata nei metadati.
async function mobiCover(book: any): Promise<string | undefined> {
  try {
    let blob: Blob | undefined;
    const mf = book.mobiFile, ex = mf?.exth;
    const off = Number(ex?.coverOffset ?? ex?.thumbnailOffset ?? 4294967295);
    if (mf && off < 4294967295) { const r = mf.loadResource(off); blob = new Blob([r.raw], { type: r.type }); }
    else { const url = book.getCoverImage?.(); if (url) blob = await (await fetch(url)).blob(); }
    return blob && blob.size > 100 ? await shrink(blob) : undefined;
  } catch { return undefined; }
}

export async function parseMobi(file: File): Promise<Parsed> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pmd5 = partialMD5(bytes); // impronta alla KOReader (vale anche per MOBI/AZW3)
  let book: any;
  try { book = await initMobiFile(bytes); } catch { book = await initKf8File(bytes); }
  const meta = book.getMetadata();
  const items: { text: string; head?: string }[] = [];
  for (const ch of book.getSpine()) {
    const loaded = book.loadChapter(ch.id);
    if (loaded?.html) items.push(htmlToText(loaded.html));
  }
  const author = Array.isArray(meta.author) ? meta.author.join(", ") : meta.author || "";
  const cover = await mobiCover(book);
  book.destroy?.();
  return { title: meta.title || file.name.replace(/\.[^.]+$/, ""), author, cover, chapters: finalize(items), pmd5 };
}

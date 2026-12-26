#!/usr/bin/env node
// diagnosync: il ground truth di CAMPO dell'oracolo XPointer.
//
// Prende un EPUB vero, tira giù il record kosync di un server vero (o un XPointer a
// mano, es. il pos0 di un highlight di KOReader letto dal file .sdr del libro) e lo
// risolve col NOSTRO convertitore (lib/kox.ts, il codice VERO dell'app, via domshim):
// capitolo, offset al carattere, paragrafo e contesto. Il confronto con lo schermo
// del dispositivo È l'oracolo: se il paragrafo è quello, la catena intera funziona.
//
// Uso (da scripts/xp-oracle, con npm install fatto QUI e alla RADICE del repo:
// lib/kox.ts importa idb-keyval, risolto da node_modules alla radice):
//   npx tsx diagnosync.mjs <libro.epub> <utente> '<password>' <server>      record del server, risolto
//   npx tsx diagnosync.mjs <libro.epub> --resolve '<xpointer>'             un XPointer a mano (highlight)
//   ...aggiungendo --capture                                               appende la fixture a fixtures-field.jsonl
//
// In Node non c'è CORS: funziona con qualunque server kosync, anche quelli che la PWA
// non può raggiungere. La password non lascia mai la macchina in chiaro: x-auth-key
// è l'hash MD5, esattamente come nell'app.
import { readFileSync, existsSync, appendFileSync } from "node:fs";
import JSZip from "jszip";
import { xmlMimeUsed } from "./domshim.mjs"; // import con effetto: installa DOMParser prima di kox
const kox = await import("../../lib/kox.ts");
const ksy = await import("../../lib/kosync.ts");

// --- spine: la lista degli itemref è la lista dei DocFragment di crengine (f 1-based) ---
// Pura e senza dipendenze, così la si può pinnare nei test: gli attributi di <item> e
// <itemref> non hanno ordine garantito, quindi si legge ogni tag per conto suo.
export function parseOpfSpine(opf, opfPath) {
  const dir = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1) : "";
  const href = {};
  for (const m of opf.matchAll(/<item\s[^>]*>/g)) {
    const id = /\bid="([^"]+)"/.exec(m[0]);
    const h = /\bhref="([^"]+)"/.exec(m[0]);
    if (id && h) href[id[1]] = h[1];
  }
  const out = [];
  for (const m of opf.matchAll(/<itemref\s[^>]*>/g)) {
    const id = /\bidref="([^"]+)"/.exec(m[0]);
    if (!id || !href[id[1]]) continue;
    out.push({ f: out.length + 1, path: decodeURIComponent(dir + href[id[1]]).replace(/#.*$/, "") });
  }
  return out;
}

async function epubSpine(zip, zipRoot) {
  const cont = zip.file("META-INF/container.xml");
  const contText = cont ? await cont.async("string") : null;
  const opfPath = contText ? /full-path="([^"]+)"/.exec(contText) : null;
  if (!opfPath) throw new Error("container.xml senza rootfile (non è un EPUB?)");
  const opf = zip.file(opfPath[1]);
  if (!opf) throw new Error("OPF assente nello zip: " + opfPath[1]);
  const spine = parseOpfSpine(await opf.async("string"), opfPath[1]);
  if (spine.length === 0) throw new Error("spine vuota o OPF non riconosciuto");
  for (const s of spine) {
    const file = zip.file(s.path);
    s.xhtml = file ? await file.async("string") : null;
  }
  void zipRoot;
  return spine;
}

const args = process.argv.slice(2);
const flags = args.filter((a) => a.startsWith("--"));
const pos = args.filter((a) => !a.startsWith("--"));
const epub = pos[0];
if (!epub || !existsSync(epub) || (flags.includes("--resolve") ? !pos[1] : !pos[3])) {
  console.error("uso: npx tsx diagnosync.mjs <libro.epub> <utente> '<password>' <server> [--capture]");
  console.error("     npx tsx diagnosync.mjs <libro.epub> --resolve '<xpointer>' [--capture]");
  process.exit(2);
}

const bytes = new Uint8Array(readFileSync(epub));
const doc = ksy.partialMD5(bytes);
console.log("EPUB     " + epub);
console.log("pmd5     " + doc + "   (document kosync)");
console.log("dom      " + xmlMimeUsed + "   (via XML del convertitore)");
const spine = await epubSpine(await JSZip.loadAsync(bytes));
console.log("spine    " + spine.length + " item   (f = 1-based: il DocFragment di crengine)");

let server = "", user = "", xp = null, recPct = null;
const ri = flags.indexOf("--resolve");
if (ri >= 0) {
  xp = pos[1];
  console.log("xpointer  " + xp + "   (a mano)");
} else {
  user = pos[1];
  const pass = pos[2];
  server = pos[3].replace(/\/+$/, "");
  const url = server + "/syncs/progress/" + doc;
  const r = await fetch(url, { headers: { accept: "application/vnd.koreader.v1+json", "x-auth-user": user, "x-auth-key": ksy.md5Text(pass) } });
  console.log("GET      " + r.status + "   " + url);
  if (r.status !== 200) {
    console.log("record   nessuno (status " + r.status + ": documento mai visto, credenziali, o server giù)");
  } else {
    const rec = await r.json().catch(() => null);
    if (rec && typeof rec === "object" && Object.keys(rec).length > 0) {
      console.log("progress " + rec.progress);
      console.log("pct      " + ((Number(rec.percentage) || 0) * 100).toFixed(2) + "%   device: " + rec.device + (rec.device_id ? "   id: " + rec.device_id : ""));
      console.log("ts       " + (rec.timestamp ? new Date(rec.timestamp * 1000).toISOString() : "?"));
      xp = rec.progress && /^\/body/.test(rec.progress) ? rec.progress : null;
      recPct = typeof rec.percentage === "number" ? rec.percentage : null;
    } else {
      console.log("record   nessuno (200 con corpo vuoto: mai sincronizzato)");
    }
  }
}

if (!xp) { console.log("\nniente da risolvere: record assente o ridotto (progress vuoto)."); process.exit(0); }
const frag = ksy.ksXpFrag(xp);
if (frag === null) { console.log("\nnon è un XPointer crengine: " + xp); process.exit(0); }
const item = spine.find((s) => s.f === frag);
if (!item || !item.xhtml) { console.log("\nDocFragment[" + frag + "] fuori dallo spine di questo EPUB"); process.exit(0); }
console.log("frag     " + frag + "   →  " + item.path);
const w = kox.walkXhtml(item.xhtml);
if (!w) { console.log("walk     nullo (XHTML non parsevole)"); process.exit(1); }
console.log("inizio   «" + w.clean.slice(0, 60).replace(/\n/g, " ") + "…»");
const off = kox.offFromXp(w, xp);
if (off === null) { console.log("OFF      NON risolvibile: l'albero/contatori di questo EPUB non tornano col nostro walk"); process.exit(1); }
let at = 0, par = w.clean;
for (const p of w.clean.split(/\n+/)) {
  const st = w.clean.indexOf(p, at);
  if (off < st + p.length) { par = p; break; }
  at = st + p.length;
}
console.log("offset   " + off + " / " + w.clean.length + "   (" + ((off / Math.max(1, w.clean.length)) * 100).toFixed(1) + "% del capitolo)");
console.log("para     «" + par.slice(0, 120) + (par.length > 120 ? "…" : "") + "»");
console.log("contesto «…" + w.clean.slice(Math.max(0, off - 45), Math.min(w.clean.length, off + 45)).replace(/\n/g, "⏎") + "…»");
// Audit della percentuale: il gate di alcuni client (lo smart sync di CrossInk) confronta
// SOLO questo numero, ma ogni client lo calcola col suo modello (noi: caratteri dei
// capitoli; CrossInk: locations o byte dei file; KOReader: pagine). Qui la frazione VERA
// a caratteri su TUTTI gli item dello spine: se il record dice altro, il modello di
// chi ha spinto è lo squilibrio.
let trueFrac = null;
{
  const lens = spine.map((s) => (s.xhtml ? kox.walkXhtml(s.xhtml)?.clean.length ?? 0 : 0));
  const tot = lens.reduce((a, b) => a + b, 0);
  const before = lens.slice(0, frag - 1).reduce((a, b) => a + b, 0);
  trueFrac = tot > 0 ? (before + off) / tot : 0;
  console.log("libro    " + spine.length + " item, " + tot + " caratteri di testo (TUTTI gli item)");
  console.log("frazione  " + (trueFrac * 100).toFixed(2) + "% di questa posizione sui caratteri del libro" +
    (recPct !== null ? "   (il record dice " + (recPct * 100).toFixed(2) + "%: delta " + ((recPct - trueFrac) * 100).toFixed(2) + " pp)" : "   (record senza percentuale)"));
}
console.log("\nL'ORACOLO: questo è dove l'app atterra. Confrontalo con lo schermo del dispositivo.");
if (flags.includes("--capture")) {
  const line = JSON.stringify({
    when: new Date().toISOString(), server, user, pmd5: doc, frag, xp, frac: trueFrac,
    around: w.clean.slice(Math.max(0, off - 40), off + 40), verdict: "resolved",
  }) + "\n";
  appendFileSync(new URL("./fixtures-field.jsonl", import.meta.url), line);
  console.log("fixture appesa a fixtures-field.jsonl (è gitignored: contiene testo del libro; committala a mano dopo revisione)");
}

#!/usr/bin/env node
// Caratteri del lettore, self-hosted. I .woff2 non stanno nella repo (sono binari):
// questo script li scarica da CDN npm a VERSIONE FISSATA prima del build, li mette
// in public/fonts e li riusa se già presenti e integri. Se un carattere manca o non
// è valido il build SI FERMA: mai fallire in silenzio. Per sviluppare senza rete
// (i caratteri restano mancati e il testo degrada ai font di sistema):
// RC_NO_FONTS=1 npm run build
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";

const VER = "5.3.1"; // pacchetti @fontsource: la versione fissata rende i file immutabili
const DIR = "public/fonts";
const MAGIC = "wOF2"; // firma di ogni file woff2
const MIN = 8000;     // sotto questa dimensione non è un carattere completo

const FONTS = [
  { file: "literata-400.woff2", pkg: "@fontsource/literata", path: "files/literata-latin-400-normal.woff2" },
  { file: "literata-400i.woff2", pkg: "@fontsource/literata", path: "files/literata-latin-400-italic.woff2" },
  { file: "literata-700.woff2", pkg: "@fontsource/literata", path: "files/literata-latin-700-normal.woff2" },
  { file: "literata-700i.woff2", pkg: "@fontsource/literata", path: "files/literata-latin-700-italic.woff2" },
  { file: "atkinson-400.woff2", pkg: "@fontsource/atkinson-hyperlegible", path: "files/atkinson-hyperlegible-latin-400-normal.woff2" },
  { file: "atkinson-700.woff2", pkg: "@fontsource/atkinson-hyperlegible", path: "files/atkinson-hyperlegible-latin-700-normal.woff2" },
  { file: "opendyslexic-400.woff2", pkg: "@fontsource/opendyslexic", path: "files/opendyslexic-latin-400-normal.woff2" },
  { file: "opendyslexic-700.woff2", pkg: "@fontsource/opendyslexic", path: "files/opendyslexic-latin-700-normal.woff2" },
];
const CDN = (f) => [
  "https://cdn.jsdelivr.net/npm/" + f.pkg + "@" + VER + "/" + f.path,
  "https://unpkg.com/" + f.pkg + "@" + VER + "/" + f.path,
];
const valid = (b) => b && b.length >= MIN && b.subarray(0, 4).toString("latin1") === MAGIC;

if (process.env.RC_NO_FONTS === "1") { console.log("fetch-fonts: RC_NO_FONTS=1, salto."); process.exit(0); }
mkdirSync(DIR, { recursive: true });
for (const f of FONTS) {
  const dest = DIR + "/" + f.file;
  if (existsSync(dest)) {
    try { if (valid(readFileSync(dest))) continue; } catch { /* lo riscarica */ }
  }
  let buf = null, err = null;
  for (const url of CDN(f)) {
    try {
      const res = await fetch(url, { redirect: "follow" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      buf = Buffer.from(await res.arrayBuffer());
      break;
    } catch (e) { err = e; }
  }
  if (!valid(buf)) {
    try { if (existsSync(dest)) unlinkSync(dest); } catch { /* ignora */ }
    console.error("fetch-fonts: impossibile scaricare " + f.file + (err ? " (" + err.message + ")" : ""));
    console.error("Serve la rete al primo build; poi il file resta in cache. Senza rete: RC_NO_FONTS=1");
    process.exit(1);
  }
  writeFileSync(dest, buf);
  console.log("fetch-fonts: " + f.file + " (" + Math.round(buf.length / 1024) + " KB)");
}
console.log("fetch-fonts: caratteri pronti (" + FONTS.length + ").");

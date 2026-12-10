#!/usr/bin/env node
// Gate post-build per l'APK di ReAIding Companion. Zero dipendenze: analizza l'APK come
// ZIP, estrae le stringhe di AndroidManifest.xml (binario AXML, con parser
// della string pool e fallback "raw strings") e decide se l'APK è pubblicabile.
//
// Accetta l'APK solo se, insieme:
//   1. il manifest dichiara un intent di apertura o condivisione EPUB
//      (ACTION_VIEW oppure ACTION_SEND / SEND_MULTIPLE);
//   2. dichiara il MIME application/epub+zip;
//   3. esiste un meccanismo di consegna riconoscibile: Capacitor
//      (assets/native-bridge.js, oppure assets/public/ + MainActivity) o TWA.
//
// Blocca sempre (exit 1):
//   - chiavi private dentro l'APK (*.keystore, *.jks, *.p12, *.pem, *.key);
//   - un AAB spacciato per APK (BundleConfig.pb o base/manifest/);
//   - MIME malformati con estensioni (".epub") → Android rifiuta l'installazione
//     con INSTALL_PARSE_FAILED_MANIFEST_MALFORMED.

import { readFileSync, existsSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { join } from "node:path";

const MIMES = [
  "application/epub+zip",           // EPUB
  "application/x-mobipocket-ebook", // MOBI / AZW
  "application/vnd.amazon.ebook",   // AZW3 (KF8)
];
const ACTION_VIEW = "android.intent.action.VIEW";
const ACTION_SEND = "android.intent.action.SEND";
const ACTION_SEND_MULTIPLE = "android.intent.action.SEND_MULTIPLE";

let oks = 0;
const fatals = [];
const warns = [];

function ok(m) { oks++; console.log("OK   " + m); }
function fatal(m) { fatals.push(m); console.log("FATAL " + m); }
function warn(m) { warns.push(m); console.log("WARN " + m); }

// ---------- ZIP ----------
function findEocd(b) {
  const min = Math.max(0, b.length - 65557);
  for (let i = b.length - 22; i >= min; i--) {
    if (b.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

function readCentral(b, eocd) {
  const count = b.readUInt16LE(eocd + 10);
  let off = b.readUInt32LE(eocd + 16);
  const entries = [];
  for (let n = 0; n < count; n++) {
    if (off + 46 > b.length || b.readUInt32LE(off) !== 0x02014b50) break;
    const method = b.readUInt16LE(off + 10);
    const compSize = b.readUInt32LE(off + 20);
    const nameLen = b.readUInt16LE(off + 28);
    const extraLen = b.readUInt16LE(off + 30);
    const commentLen = b.readUInt16LE(off + 32);
    const localOff = b.readUInt32LE(off + 42);
    const name = b.slice(off + 46, off + 46 + nameLen).toString("utf8");
    entries.push({ name, method, compSize, localOff });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function entryData(b, e) {
  const lo = e.localOff;
  if (lo + 30 > b.length || b.readUInt32LE(lo) !== 0x04034b50) {
    throw new Error("local header mancante per " + e.name);
  }
  const nameLen = b.readUInt16LE(lo + 26);
  const extraLen = b.readUInt16LE(lo + 28);
  const start = lo + 30 + nameLen + extraLen;
  const raw = b.slice(start, start + e.compSize);
  if (e.method === 0) return raw;
  if (e.method === 8) return inflateRawSync(raw);
  throw new Error("metodo di compressione " + e.method + " non supportato per " + e.name);
}

// ---------- AXML ----------
function axmlStrings(mf) {
  const strings = [];
  // File AXML: header (type 0x0003), poi il primo chunk è la string pool (type 0x0001).
  if (mf.length < 28 || mf.readUInt16LE(0) !== 0x0003) return strings;
  if (mf.readUInt16LE(8) !== 0x0001) return strings;
  const stringCount = mf.readUInt32LE(16);
  const flags = mf.readUInt32LE(24);
  const stringsStart = mf.readUInt32LE(28);
  const isUtf8 = (flags & 0x100) !== 0;
  const offsetsBase = 8 + 20 + 8; // header chunk (8) + pool header (20) → offset table
  const dataBase = 8 + stringsStart;
  for (let i = 0; i < stringCount && i < 20000; i++) {
    const o = dataBase + mf.readUInt32LE(offsetsBase + i * 4);
    try {
      if (isUtf8) {
        let p = o, chars = 0, bytes = 0, c;
        c = mf[p++]; if (c & 0x80) chars = ((c & 0x7f) << 8) | mf[p++];
        c = mf[p++]; if (c & 0x80) bytes = ((c & 0x7f) << 8) | mf[p++];
        strings.push(mf.slice(p, p + bytes).toString("utf8"));
      } else {
        let p = o, len = mf.readUInt16LE(p); p += 2;
        if (len & 0x8000) { len = ((len & 0x7fff) << 16) | mf.readUInt16LE(p); p += 2; }
        strings.push(mf.slice(p, p + len * 2).toString("utf16le"));
      }
    } catch { /* stringa corrotta: la saltiamo */ }
  }
  return strings;
}

function rawStrings(b) {
  const out = [];
  const re = /[\x20-\x7e]{4,}/g;
  const s = b.toString("latin1");
  let m;
  while ((m = re.exec(s))) out.push(m[0]);
  return out;
}

// ---------- Main ----------
const arg = process.argv[2];
if (!arg) {
  console.error("uso: node verify-apk.mjs <app.apk>");
  process.exit(1);
}
const path = existsSync(arg) ? arg : join(process.cwd(), arg);
if (!existsSync(path)) {
  console.error("FATAL file non trovato: " + arg);
  process.exit(1);
}
const buf = readFileSync(path);
console.log("Gate APK · " + path + " (" + Math.round(buf.length / 1024) + " KB)");

const eocd = findEocd(buf);
if (eocd < 0) fatal("ZIP non riconosciuto (EOCD assente): il file è corrotto?");
const entries = eocd >= 0 ? readCentral(buf, eocd) : [];
const names = entries.map(e => e.name);
if (entries.length === 0) fatal("nessuna entry nella central directory");

// 1. AAB travestito da APK
if (names.some(n => n === "BundleConfig.pb" || n.startsWith("base/manifest/"))) {
  fatal("questo è un Android App Bundle (AAB), non un APK");
} else {
  ok("il file è un APK, non un AAB");
}

// 2. Chiavi private dentro l'APK
const keyRe = /\.(keystore|jks|p12|pem|key)$/i;
const leaked = names.filter(n => keyRe.test(n));
if (leaked.length) {
  fatal("chiavi private dentro l'APK: " + leaked.join(", "));
} else {
  ok("nessuna chiave privata dentro l'APK");
}

// 3. Manifest
const mfEntry = entries.find(e => e.name === "AndroidManifest.xml");
if (!mfEntry) {
  fatal("AndroidManifest.xml mancante");
} else {
  const mf = entryData(buf, mfEntry);
  let strings = axmlStrings(mf);
  const parser = strings.length > 0 ? "string pool AXML" : "raw strings (fallback)";
  if (strings.length === 0) strings = rawStrings(mf);
  const has = needle => strings.some(s => s.includes(needle));
  console.log("      manifest letto via " + parser + " (" + strings.length + " stringhe)");

  // 3a. Intent di consegna EPUB
  const hasView = has(ACTION_VIEW);
  const hasSend = has(ACTION_SEND);
  const hasMulti = has(ACTION_SEND_MULTIPLE);
  if (hasView || hasSend) {
    ok("intent di consegna EPUB dichiarati"
      + (hasView ? " [VIEW]" : "") + (hasSend ? " [SEND]" : "") + (hasMulti ? " [SEND_MULTIPLE]" : ""));
  } else {
    fatal("nessun intent VIEW/SEND nel manifest: l'app non riceve EPUB da altre app");
  }

  // 3b. MIME dei libri (EPUB obbligatorio, MOBI/AZW3 attesi)
  const hasEpub = has(MIMES[0]);
  const missingExtra = MIMES.slice(1).filter(m => !has(m));
  const badMime = strings.some(s => /^\s*\.?\s*(epub|epub3|mobi|azw3?)\s*$/i.test(s));
  if (badMime) {
    fatal("MIME malformato: trovata un'estensione al posto dei MIME " + MIMES.join(", "));
  } else if (hasEpub && missingExtra.length === 0) {
    ok("MIME dichiarati: " + MIMES.join(", "));
  } else if (hasEpub) {
    warn("MIME EPUB presente, mancano: " + missingExtra.join(", "));
  } else {
    fatal("MIME " + MIMES[0] + " assente dal manifest");
  }

  // 3c. Meccanismo di consegna
  const bridge = names.includes("assets/native-bridge.js");
  const publicDir = names.includes("assets/public/index.html");
  const hasMainActivity = has("MainActivity");
  const capacitor = bridge || (publicDir && hasMainActivity);
  const twa = has("METADATA_SHARE_TARGET");
  if (capacitor) {
    ok("consegna Capacitor riconosciuta" + (bridge ? " (native-bridge.js)" : " (public/ + MainActivity)"));
  } else if (twa) {
    ok("consegna TWA riconosciuta (METADATA_SHARE_TARGET)");
  } else {
    fatal("nessun meccanismo di consegna riconoscibile (né Capacitor né TWA)");
  }

  if (!publicDir) warn("assets/public/ assente: il webDir non risulta bundlato nell'APK");
}

// 4. Firma v1 (solo WARN: può essere firma v2/v3 sola)
const v1 = names.some(n => /^META-INF\/.*\.(RSA|DSA|EC)$/i.test(n)) || names.includes("META-INF/MANIFEST.MF");
if (!v1) warn("firma v1 non trovata in META-INF (possibile firma solo v2/v3 con apksigner: normale)");

// ---------- Esito ----------
console.log("");
if (fatals.length) {
  console.log("GATE FALLITO: " + fatals.length + " errore/i bloccante/i, " + oks + " check superati, " + warns.length + " warn.");
  process.exit(1);
}
console.log("GATE SUPERATO: " + oks + " check superati, " + warns.length + " warn.");

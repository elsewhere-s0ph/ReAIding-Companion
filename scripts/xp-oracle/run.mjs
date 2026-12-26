#!/usr/bin/env node
// L'ORACLO XPTR, parte CI: le fixture sintetiche di fixtures.mjs pinnano la semantica
// crengine del convertitore (lib/kox.ts) così com'è stata VERIFICATA sul campo (regole
// del firmware CrossInk, sorgenti KOReader, ground truth Armada: commit 70a4a1d e
// 8476ca3), e il round-trip completo protegge il conteggio (text()[N], indici per tag,
// codepoint) da qualunque regresso. La verità NUOVA arriva dai dispositivi veri:
// diagnosync.mjs risolve i record kosync (e i pos0 degli highlight KOReader) al
// carattere e cattura fixture in fixtures-field.jsonl; qui se ne controlla la forma.
//
// NON è l'oracolo di Readest (xpointer-oracle.lua gira crengine VERA sotto
// l'emulatore KOReader): quello resta il tier futuro. Questo è il tier che gira a
// ogni push senza costi.
//
// Ambiente: jsdom espone a Node lo stesso DOMParser che l'app usa nel browser; la
// suite SANITY prova la fedeltà di quella via PRIMA di fidarsene. Sanity rossa =
// ambiente cambiato, non convertitore rotto.
import { readFileSync, existsSync } from "node:fs";
import { xmlMimeUsed } from "./domshim.mjs"; // effetto collaterale: installa DOMParser
import { FIXTURES } from "./fixtures.mjs";
const kox = await import("../../lib/kox.ts"); // DOPO il domshim
const ksy = await import("../../lib/kosync.ts");

let okCount = 0, failCount = 0;
function ok(m) { okCount++; console.log("OK   " + m); }
function fail(m) { failCount++; console.log("FAIL " + m); }
function check(cond, m) { cond ? ok(m) : fail(m); }

// --- Sanity dell'ambiente: jsdom dev'essere fedele al browser sulla via che conta ---
{
  const ax = new DOMParser().parseFromString('<r><a id="x"/></r>', "application/xhtml+xml");
  const a = ax && ax.getElementsByTagName("a")[0];
  check(!!a && a.childNodes.length === 0, "sanity: <a/> auto-chiuso resta VUOTO in via XML (la causa di 70a4a1d)");
  const ah = new DOMParser().parseFromString('<p><a id="x"/>dopo</p>', "text/html");
  const a2 = ah && ah.getElementsByTagName("a")[0];
  check(!!a2 && a2.childNodes.length > 0, "sanity: in text/html l'auto-chiuso si ANNIDA (i due parser differiscono)");
  const w = kox.walkXhtml('<html xmlns="http://www.w3.org/1999/xhtml"><body><div><p>Caff&eacute; ok</p></div></body></html>');
  check(!!w && w.clean === "Caffé ok", "sanity: entità nominate via XENT (tabella entità prima del parse XML)");
  ok("sanity: MIME XML in uso: " + xmlMimeUsed);
}

// --- Fixture: la semantica pinnata + la coerenza del round-trip ---
// La proprietà: xpFromWalk(off) → offFromXp → back, e back deve RIMANDARE allo stesso
// XPointer di partenza, mai indietro. NON è identità di offset: le unità sintetiche
// (a capo strutturale, spazio collassato) condividono la coordinata crengine del
// carattere reale che segue, e la risoluzione canonica atterra su quello (le due
// unità UTF-16 di un codepoint astrale: stesso XPointer). Le posizioni che mappano
// allo stesso punto crengine sono equivalenti: è la definizione giusta di round-trip.
for (const fx of FIXTURES) {
  const w = kox.walkXhtml(fx.xhtml);
  if (!w) { fail(fx.name + ": walk nullo"); continue; }
  check(w.clean === fx.clean, fx.name + ": clean identico (" + JSON.stringify(w.clean) + ")");
  for (const e of fx.expect) {
    const got = kox.xpFromWalk(w, fx.frag, e.off);
    check(got === e.xp, fx.name + ": off " + e.off + " → " + e.xp + (got !== e.xp ? "  (got " + got + ")" : ""));
  }
  let rt = 0, rtFail = 0;
  for (let off = 0; off < w.clean.length; off++) {
    const xp = kox.xpFromWalk(w, fx.frag, off);
    const back = xp ? kox.offFromXp(w, xp) : null;
    const backXp = back === null ? null : kox.xpFromWalk(w, fx.frag, back);
    if (back === null || back < off || backXp !== xp) {
      rtFail++;
      fail(fx.name + ": round-trip off " + off + " → xp " + xp + " → " + back + " → " + backXp);
    } else rt++;
  }
  if (rtFail === 0) ok(fx.name + ": round-trip su " + rt + " offset (stessa coordinata crengine, mai indietro)");
}

// --- kosync: il lato protocollo che l'oracolo tocca ---
check(ksy.md5Text("") === "d41d8cd98f00b204e9800998ecf8427e", "md5: vettore noto (stringa vuota)");
check(ksy.md5Text("abc") === "900150983cd24fb0d6963f7d28e17f72", "md5: vettore noto (abc)");
const b2 = new Uint8Array(2048).map((_, i) => (i * 7 + 3) & 255);
check(ksy.partialMD5(b2) === ksy.md5Hex(b2), "partialMD5: file ≤ 2048 byte = MD5 intero (i campioni a 0 e 1024 sono contigui)");
const b5 = new Uint8Array(5000).map((_, i) => (i * 31 + 11) & 255);
const cat = new Uint8Array(1024 + 1024 + 904);
cat.set(b5.subarray(0, 1024), 0); cat.set(b5.subarray(1024, 2048), 1024); cat.set(b5.subarray(4096, 5000), 2048);
check(ksy.partialMD5(b5) === ksy.md5Hex(cat), "partialMD5: 12 offset KOReader (primo a 0, ultimo troncato a EOF)");
check(ksy.ksXpFrag("/body/DocFragment[7]/body[1]/div[1]") === 7, "ksXpFrag: il frammento di un XPointer crengine");
check(ksy.ksXpFrag("/body[1]/DocFragment[12]/body[1]") === 12, "ksXpFrag: anche col body[1] esplicito (crengine nuovo)");

// --- Fixture di campo: la forma delle verità catturate coi dispositivi veri ---
const FIELD = new URL("./fixtures-field.jsonl", import.meta.url);
if (existsSync(FIELD)) {
  const lines = readFileSync(FIELD, "utf8").split("\n").filter((x) => x.trim());
  let n = 0;
  for (const ln of lines) {
    let j = null;
    try { j = JSON.parse(ln); } catch { /* riga rotta */ }
    const good = j && /^[0-9a-f]{32}$/.test(j.pmd5 || "") && Number.isInteger(j.frag) && j.frag >= 1
      && /^\/body(\[1\])?\/DocFragment\[\d+\]/.test(j.xp || "") && (j.around || "").length >= 8;
    check(!!good, "campo: fixture " + (j && j.when ? j.when.slice(0, 10) : (n + 1)) + " in forma piena");
    n++;
  }
  ok("fixture di campo: " + n + " (ground truth crengine catturata con diagnosync --capture)");
} else ok("nessuna fixture di campo (catturane con: npx tsx diagnosync.mjs <epub> <utente> '<password>' <server> --capture)");

console.log("\n" + okCount + " OK, " + failCount + " FAIL");
process.exit(failCount ? 1 : 0);

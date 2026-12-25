// Mappa capitolo↔DOM crengine: il sync ESATTO al carattere con KOReader (livello 2).
//
// KOReader salta usando il campo progress del kosync come XPointer crengine, che punta
// DENTRO un nodo di testo: /body[1]/DocFragment[N]/body[1]/div[1]/p[19]/text()[2].28
// Fino a qui sapevamo costruire solo la CIMA del frammento (inizio capitolo). Il
// firmware CrossInk (uxjulia/crossink) sincronizza la posizione esatta, e il metodo
// portato qui è il suo, adattato al nostro modello di testo. Le regole crengine
// replicate (verificate da CrossInk contro KOReader reale):
//
//   - gli elementi si numerano 1-based per TAG fra i fratelli dello stesso padre
//     (div[1], div[2], p[1], p[2]...), qualunque sia il tag dei fratelli;
//   - text()[N] conta i nodi di testo NON vuoti dell'elemento (i <a id/> nudi creano
//     nodi vuoti, che crengine salta); commenti, CDATA e PI chiudono il nodo di testo
//     precedente (nel DOM XML sono già nodi separati: la numerazione combacia);
//   - l'offset di text() è in CODEPOINT (non byte, non unità UTF-16);
//   - il testo visibile esclude head/style/script/title/rp/rt.
//
// Per puntare lo stesso carattere che vede l'app, il testo pulito del capitolo viene
// ricostruito in streaming con la STESSA pipeline di htmlToText + clean (i due moduli
// di lib/parsers.ts): se il risultato non combacia col testo del capitolo la mappa
// non si usa e si torna al livello capitolo (safe by construction). Le unità: gli
// offset NOSTRI (caratteri nel capitolo) sono in unità UTF-16 come ch.text.length,
// quelli crengine in codepoint: le due mappe convertono.
//
// L'XHTML di ogni item dello spine si salva in IndexedDB all'import e quando si
// collega il file EPUB (gzippato se il browser lo sa fare, con un tetto: oltre ~4 MB
// il libro resta al livello capitolo). MOBI e capitoli divisi da noi non hanno mappa:
// degradano in silenzio, senza errori.

import { get, set, del } from "idb-keyval";

// --- XHTML degli item dello spine (grezzo: a sync time si ri-walka il DOM) ---
export type SpineHtml = { f: number; h: string };
const key = (id: string) => "xp_" + id;
const MAX_RAW = 4_000_000;

async function gzip(s: string): Promise<Uint8Array> {
  const buf = await new Response(new Blob([s]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
  return new Uint8Array(buf);
}
async function gunzip(u8: Uint8Array): Promise<string> {
  return await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
}

// Salva la mappa di un libro (import e «Collega il file EPUB»). Silenzioso: spazio
// finito o libri enormi = quel libro resta al livello capitolo.
export async function saveSpine(bookId: string, items: SpineHtml[] | undefined) {
  if (!items || items.length === 0) return;
  try {
    const total = items.reduce((n, i) => n + i.h.length, 0);
    if (total > MAX_RAW) return;
    const zipped = typeof CompressionStream !== "undefined";
    const out: { f: number; g?: Uint8Array; h?: string }[] = [];
    for (const it of items) out.push(zipped ? { f: it.f, g: await gzip(it.h) } : { f: it.f, h: it.h });
    await set(key(bookId), { v: 1, zipped, items: out });
  } catch { /* il libro resta al livello capitolo */ }
}
export async function delSpine(bookId: string) { try { await del(key(bookId)); } catch { /* ignora */ } }

// --- Entità HTML con nome che l'XML stretto non conosce (le cinque predefinite restano) ---
const ENT: Record<string, number> = {
  nbsp: 160, iexcl: 161, cent: 162, pound: 163, curren: 164, yen: 165, brvbar: 166, sect: 167,
  uml: 168, copy: 169, ordf: 170, laquo: 171, not: 172, shy: 173, reg: 174, macr: 175,
  deg: 176, plusmn: 177, sup2: 178, sup3: 179, acute: 180, micro: 181, para: 182, middot: 183,
  cedil: 184, sup1: 185, ordm: 186, raquo: 187, frac14: 188, frac12: 189, frac34: 190, iquest: 191,
  Agrave: 192, Aacute: 193, Acirc: 194, Atilde: 195, Auml: 196, Aring: 197, AElig: 198, Ccedil: 199,
  Egrave: 200, Eacute: 201, Ecirc: 202, Euml: 203, Igrave: 204, Iacute: 205, Icirc: 206, Iuml: 207,
  ETH: 208, Ntilde: 209, Ograve: 210, Oacute: 211, Ocirc: 212, Otilde: 213, Ouml: 214, times: 215,
  Oslash: 216, Ugrave: 217, Uacute: 218, Ucirc: 219, Uuml: 220, Yacute: 221, THORN: 222, szlig: 223,
  agrave: 224, aacute: 225, acirc: 226, atilde: 227, auml: 228, aring: 229, aelig: 230, ccedil: 231,
  egrave: 232, eacute: 233, ecirc: 234, euml: 235, igrave: 236, iacute: 237, icirc: 238, iuml: 239,
  eth: 240, ntilde: 241, ograve: 242, oacute: 243, ocirc: 244, otilde: 245, ouml: 246, divide: 247,
  oslash: 248, ugrave: 249, uacute: 250, ucirc: 251, uuml: 252, yacute: 253, thorn: 254, yuml: 255,
  OElig: 338, oelig: 339, Scaron: 352, scaron: 353, fnof: 402, circ: 710, tilde: 732,
  ensp: 8194, emsp: 8195, thinsp: 8201, ndash: 8211, mdash: 8212, lsquo: 8216, rsquo: 8217,
  sbquo: 8218, ldquo: 8220, rdquo: 8221, bdquo: 8222, dagger: 8224, Dagger: 8225, bull: 8226,
  hellip: 8230, permil: 8240, prime: 8242, Prime: 8243, lsaquo: 8249, rsaquo: 8250,
  oline: 8254, frasl: 8260, euro: 8364, trade: 8482, larr: 8592, uarr: 8593, rarr: 8594,
  darr: 8595, harr: 8596, minus: 8722, infin: 8734, ne: 8800, le: 8804, ge: 8805,
};

// Mette l'XHTML in condizione di passare dal parser XML stretto (crengine numera su
// un DOM reale): entità con nome → numeriche, <br>/<hr> sciolti → autochiusi. Se dopo
// tutto questo il file resta malformato il parse fallisce e si degrada (safe).
function xmlReady(html: string): string {
  const s = html.replace(/&([a-zA-Z][a-zA-Z0-9]*);/g, (m, n) =>
    n === "amp" || n === "lt" || n === "gt" || n === "quot" || n === "apos" || ENT[n] === undefined ? m : "&#" + ENT[n] + ";");
  return s.replace(/<(br|hr)\b([^<>]*?)(\/?)>/gi, "<$1$2/>");
}

// --- Walk del body: elementi numerati come crengine + testo pulito in streaming ---
type El = { tag: string; idx: number; parent: number }; // parent = indice in els, -1 = figlio del body
type Nd = { el: number; tn: number; cs: number; cl: number; rl: number; mr: number[] | null };
// cs/cl: offset e lunghezza nel testo PULITO del capitolo (unità UTF-16, modello dell'app).
// rl: codepoint raw del nodo (unità di crengine). mr: posizione pulita → codepoint raw
// del nodo (null quando i due indici combaciano, il caso normale senza whitespace strano).
export type Walk = { clean: string; els: El[]; nds: Nd[] };

const INVISIBLE = new Set(["script", "style", "title", "rp", "rt"]);

function walkXhtml(html: string): Walk | null {
  let doc: Document | null = null;
  try { doc = new DOMParser().parseFromString(xmlReady(html), "application/xhtml+xml"); } catch { return null; }
  if (!doc || doc.querySelector("parsererror")) return null; // XHTML malformato: si degrada
  const body = doc.getElementsByTagName("body")[0];
  if (!body) return null;

  const els: El[] = [];
  const nds: Nd[] = [];
  const parts: string[] = [];
  let clen = 0;          // unità UTF-16 del testo pulito (come ch.text.length)
  let started = false;   // niente ancora scritto: il trim iniziale di clean()
  let pendSpace = false; // spazio in sospeso: lo vale solo un carattere vero dopo (trim di coda)
  let nlRun = 0;         // a capi in sospeso (al massimo 2 al flush: \n{3,} → \n\n)
  let pendP = 0, nlP = 0; // il raw p di chi ha messo in sospeso (per l'XPointer del flush)
  let flushedPs: number[] = []; // riempito a ogni pushClean: il raw p di ogni unità pulita emessa
  const pushClean = (c: string, p: number): void => {
    flushedPs = [];
    if (c === "\r") return;                       // .replace(/\r/g, "")
    if (c === " " || c === "\t") { if (nlRun === 0) { if (!pendSpace) pendP = p; pendSpace = true; } return; } // [ \t]+ → " "; dopo \n si butta
    if (c === "\n") { if (nlRun === 0) nlP = p; nlRun++; return; } // differito: lo emette il prossimo carattere vero
    if (!started) { started = true; pendSpace = false; nlRun = 0; for (let i = 0; i < c.length; i++) { parts.push(c[i]); flushedPs.push(p); } clen += c.length; return; } // trim iniziale
    if (pendSpace) { parts.push(" "); clen++; pendSpace = false; flushedPs.push(pendP); }
    if (nlRun) { const k = Math.min(nlRun, 2); for (let i = 0; i < k; i++) { parts.push("\n"); clen++; flushedPs.push(nlP); } nlRun = 0; }
    for (let i = 0; i < c.length; i++) { parts.push(c[i]); flushedPs.push(p); }
    clen += c.length;
  };

  const tagCount = new Map<number, Map<string, number>>();
  const nextIdx = (parent: number, tag: string): number => {
    let m = tagCount.get(parent);
    if (!m) { m = new Map(); tagCount.set(parent, m); }
    const n = (m.get(tag) || 0) + 1;
    m.set(tag, n);
    return n;
  };
  const tnCount = new Map<number, number>();

  const visitText = (node: Node, me: number, tn: number, invisible: boolean): void => {
    const data = node.nodeValue || "";
    if (!data) return;
    const cps = Array.from(data); // codepoint: le unità di crengine
    const cs0 = clen;
    // sospesi nati PRIMA di questo nodo (spazio in coda al nodo prima, a capo di fine
    // blocco): non hanno coordinate raw qui, valgono il primo carattere del nodo
    if (pendSpace) pendP = 0;
    if (nlRun > 0) nlP = 0;
    let map: number[] | null = null;
    if (invisible) {
      for (let p = 0; p < cps.length; p++) pushClean(cps[p], p); // nel testo pulito c'è (textContent), crengine non lo vede
    } else {
      const m: number[] = [];
      for (let p = 0; p < cps.length; p++) {
        const b = clen;
        pushClean(cps[p], p);
        for (let q = b - cs0; q < clen - cs0; q++) {
          // il raw p dell'unità pulita emessa (clamp di sicurezza: sempre dentro il nodo)
          m.push(Math.min(flushedPs[q - (b - cs0)], cps.length - 1));
        }
      }
      map = m.length === cps.length && m.every((p, q) => p === q) ? null : m; // identità: il caso normale
    }
    const cl = clen - cs0;
    if (!invisible && cl > 0) nds.push({ el: me, tn, cs: cs0, cl, rl: cps.length, mr: map });
  };

  const visit = (el: Element, parent: number): void => {
    const tag = (el.localName || el.nodeName || "").toLowerCase();
    const idx = nextIdx(parent, tag);
    const me = els.length;
    els.push({ tag, idx, parent });
    if (tag === "br") pushClean("\n", -1); // come htmlToText: <br> vale un a capo
    const invisible = INVISIBLE.has(tag);
    for (let ch = el.firstChild; ch; ch = ch.nextSibling) {
      const t = ch.nodeType;
      if (t === 3 || t === 4) { // Text o CDATA: nodi separati, come li conta crengine
        const tn = (tnCount.get(me) || 0) + 1;
        tnCount.set(me, tn);
        visitText(ch, me, tn, invisible);
      } else if (t === 1) visit(ch as Element, me);
      // commenti e PI non scendono nel testo: in XML spezzano già i nodi, come crengine
    }
    if (/^(p|div|h[1-6]|li|tr)$/.test(tag)) pushClean("\n", -1); // come htmlToText: \n dopo il blocco
  };

  for (let ch = body.firstChild; ch; ch = ch.nextSibling) {
    const t = ch.nodeType;
    if (t === 1) visit(ch as Element, -1);
    else if (t === 3 || t === 4) {
      const tn = (tnCount.get(-1) || 0) + 1;
      tnCount.set(-1, tn);
      visitText(ch, -1, tn, false); // testo nudo nel body: XPointer senza elementi (lo gestisce crengine)
    }
  }
  return { clean: parts.join(""), els, nds };
}

// offset nel capitolo → XPointer crengine profondo
function xpFromWalk(w: Walk, frag: number, off: number): string | null {
  if (w.nds.length === 0) return null;
  let lo = 0, hi = w.nds.length - 1, best = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (w.nds[m].cs <= off) { best = m; lo = m + 1; } else hi = m - 1; }
  const nd = w.nds[best < 0 ? 0 : best];
  const q = Math.max(0, Math.min(nd.cl - 1, off - nd.cs)); // nel gap (a capo strutturale): fine del nodo prima
  const r = nd.mr ? nd.mr[q] : q;
  let path = "";
  let e = nd.el;
  while (e >= 0) { const x = w.els[e]; path = "/" + x.tag + "[" + x.idx + "]" + path; e = x.parent; }
  return "/body[1]/DocFragment[" + frag + "]/body[1]" + path + "/text()[" + nd.tn + "]." + r;
}

// XPointer crengine in arrivo → offset nel capitolo (null se non risolvibile qui)
function offFromXp(w: Walk, xp: string): number | null {
  const m = /^\/body(?:\[1\])?\/DocFragment\[\d+\](?:\/body(?:\[1\])?)?(.*)$/.exec((xp || "").trim());
  if (!m) return null;
  let rem = m[1] || "";
  const steps: { tag: string; idx: number }[] = [];
  let tn = 1, k = 0;
  while (rem) {
    const tx = /^\/text\(\)(?:\[(\d+)\])?(?:\.(\d+))?$/.exec(rem);
    if (tx) { tn = Number(tx[1] || "1"); k = Number(tx[2] || "0"); break; }
    const st = /^\/([a-zA-Z][\w:.-]*)(?:\[(\d+)\])?/.exec(rem);
    if (!st) return null;
    steps.push({ tag: st[1].toLowerCase(), idx: Number(st[2] || "1") });
    rem = rem.slice(st[0].length);
  }
  for (const nd of w.nds) {
    if (nd.tn !== tn) continue;
    let e = nd.el, ok = true;
    for (let i = steps.length - 1; i >= 0; i--) { // la catena si risale dal basso
      if (e < 0) { ok = false; break; }
      const x = w.els[e];
      if (x.tag !== steps[i].tag || x.idx !== steps[i].idx) { ok = false; break; }
      e = x.parent;
    }
    if (!ok || e !== -1) continue; // deve combaciare TUTTA la catena fino al body
    const kk = Math.min(k, nd.rl - 1);
    let q: number;
    if (nd.mr) { q = 0; for (let i = 0; i < nd.cl; i++) { if (nd.mr[i] <= kk) q = i; else break; } }
    else q = Math.min(kk, nd.cl - 1);
    return nd.cs + Math.max(0, Math.min(q, nd.cl - 1));
  }
  return null;
}

// --- Cache di sessione (il walk di un capitolo costa un parse: si fa una volta) ---
const walkCache = new Map<string, Walk | null>();
const spineCache = new Map<string, Promise<Record<number, string> | null>>();
function cacheTrim<K, V>(m: Map<K, V>, keep: K, max: number) {
  for (const k of m.keys()) { if (m.size <= max) break; if (k !== keep) m.delete(k); }
}

async function spineOf(bookId: string): Promise<Record<number, string> | null> {
  let p = spineCache.get(bookId);
  if (!p) {
    p = (async () => {
      try {
        const raw: any = await get(key(bookId));
        if (!raw || raw.v !== 1 || !Array.isArray(raw.items)) return null;
        const out: Record<number, string> = {};
        for (const it of raw.items) out[it.f] = it.g ? await gunzip(it.g) : it.h;
        return out;
      } catch { return null; }
    })();
    spineCache.set(bookId, p);
    cacheTrim(spineCache, bookId, 2);
  }
  return p;
}

async function walkOf(bookId: string, frag: number): Promise<Walk | null> {
  const ck = bookId + "|" + frag;
  if (walkCache.has(ck)) return walkCache.get(ck) ?? null;
  const spine = await spineOf(bookId);
  const w = spine && spine[frag] ? walkXhtml(spine[frag]) : null;
  walkCache.set(ck, w);
  cacheTrim(walkCache, ck, 6);
  return w;
}

// L'XPointer PROFONDO della posizione off (caratteri del nostro capitolo): il punto
// esatto, anche dentro lo stesso capitolo. null = niente mappa per quel capitolo, o
// testo del capitolo non combaciante: il chiamante torna al livello capitolo.
export async function xpFor(bookId: string, frag: number, text: string, off: number): Promise<string | null> {
  try {
    const w = await walkOf(bookId, frag);
    if (!w || w.clean !== text) return null; // verifica: si mappa solo ciò che è davvero il capitolo letto
    return xpFromWalk(w, frag, Math.max(0, Math.min(text.length - 1, Math.floor(off))));
  } catch { return null; }
}

// L'inverso: XPointer crengine in arrivo (da KOReader o da un altro reAIding) →
// caratteri del nostro capitolo. null = non mappabile.
export async function offForXp(bookId: string, frag: number, text: string, xp: string): Promise<number | null> {
  try {
    const w = await walkOf(bookId, frag);
    if (!w || w.clean !== text) return null;
    return offFromXp(w, xp);
  } catch { return null; }
}

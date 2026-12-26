// KOReader Sync: il protocollo kosync v1, lo stesso che usa il plugin di KOReader.
// La posizione resta A CARATTERI (il modello nostro: {ch, chars}); la percentuale
// (0-1 sul libro intero) è ciò che viaggia davvero, perché KOReader ragiona così.
// L'impronta del libro (document) è il partial MD5 del file EPUB calcolato con gli
// STESSI parametri di KOReader (frontend/util.lua): stesso file = stesso libro.
//
// Protocollo (kosync v1, verificato sul sorgente di KOReader e del server ufficiale):
//   POST /users/create  {username, password}            -> 201 (402 se esiste)
//   GET  /users/auth    header x-auth-user / x-auth-key -> 200 / 401
//   PUT  /syncs/progress {document, progress, percentage, device, device_id}
//                                                        -> 200 {document, timestamp}
//   GET  /syncs/progress/:document                       -> 200 (JSON vuoto se assente)
// x-auth-key è il MD5 esadecimale minuscolo della password: la password in chiaro
// non lascia mai il dispositivo (come in KOReader). Acc: application/vnd.koreader.v1+json.

import { appEnv, nativePlugin } from "./appenv";
import { xpFor as koxXp, offForXp as koxOff } from "./kox";

// --- MD5 puro, senza dipendenze (SubtleCrypto non lo include) ---
const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
const K = new Uint32Array(64);
for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296);
const rotl = (x: number, c: number) => ((x << c) | (x >>> (32 - c))) >>> 0;

function md5Bytes(bytes: Uint8Array): Uint8Array {
  const len = bytes.length;
  const pad = new Uint8Array((((len + 8) >> 6) + 1) << 6);
  pad.set(bytes);
  pad[len] = 0x80;
  const dv = new DataView(pad.buffer);
  dv.setUint32(pad.length - 8, (len << 3) >>> 0, true);
  dv.setUint32(pad.length - 4, Math.floor(len / 0x20000000) >>> 0, true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const M = new Uint32Array(16);
  for (let off = 0; off < pad.length; off += 64) {
    for (let i = 0; i < 16; i++) M[i] = dv.getUint32(off + i * 4, true);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F: number, g: number;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + K[i] + M[g]) >>> 0;
      A = D; D = C; C = B;
      B = (B + rotl(F, S[i])) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  const out = new Uint8Array(16);
  const odv = new DataView(out.buffer);
  odv.setUint32(0, a0, true); odv.setUint32(4, b0, true); odv.setUint32(8, c0, true); odv.setUint32(12, d0, true);
  return out;
}
const hex = (u8: Uint8Array) => Array.from(u8, (b) => b.toString(16).padStart(2, "0")).join("");
export function md5Hex(bytes: Uint8Array): string { return hex(md5Bytes(bytes)); }
export function md5Text(s: string): string { return md5Hex(new TextEncoder().encode(s)); }

// Partial MD5 alla KOReader: 12 campioni da 1024 byte agli offset 0, 1 KiB, 4 KiB,
// 16 KiB... (ognuno 4 volte il precedente; il primo è 0, NON 256: LuaJIT maschera
// lo shift a 5 bit). Ci si ferma al primo offset oltre la fine del file, l'ultimo
// campione si tronca, si concatena in ordine e si fa MD5 una volta sola.
const KS_OFFSETS = [0, 1024, 4096, 16384, 65536, 262144, 1048576, 4194304, 16777216, 67108864, 268435456, 1073741824];
export function partialMD5(bytes: Uint8Array): string {
  const parts: Uint8Array[] = [];
  for (const off of KS_OFFSETS) {
    if (off >= bytes.length) break;
    parts.push(bytes.subarray(off, Math.min(bytes.length, off + 1024)));
  }
  const cat = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { cat.set(p, at); at += p.length; }
  return md5Hex(cat);
}

// --- Impostazioni (per dispositivo, come KOReader memorizza il suo userkey) ---
export type KSyncCfg = { url: string; user: string; key: string; device: string };
const SET = "rc_ksync";
const rd = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
export function loadKSync(): KSyncCfg | null {
  try {
    const c = JSON.parse(rd(SET) || "null");
    if (c && typeof c.url === "string" && typeof c.user === "string" && typeof c.key === "string" && typeof c.device === "string"
      && c.url && c.user && c.key && c.device) return c;
  } catch { /* ignora */ }
  return null;
}
export function saveKSync(c: KSyncCfg) { try { localStorage.setItem(SET, JSON.stringify(c)); } catch { /* ignora */ } }
export function clearKSync() { try { localStorage.removeItem(SET); } catch { /* ignora */ } }
export function ksyncOn(): boolean { return !!loadKSync(); }

// Server kosync consigliato, gestito da Little Elsewhere: memorizza solo impronta
// del libro, percentuale, nome dispositivo e credenziali (mai il contenuto dei
// libri). Preimpostato SOLO sulla PWA (Impostazioni), dove il browser esige CORS
// e i server kosync qualsiasi di solito non lo mandano; nell'APK il campo resta
// vuoto perché il client nativo funziona con qualunque server.
export const KSYNC_SUGGESTED = "https://kosync-worker.littlelsewhere.workers.dev";

// Nome utente senza ":", come impone il protocollo (il server ne fa una chiave)
export function validUser(u: string): boolean { return !!u && !u.includes(":"); }

// Id stabile di questo dispositivo (serve al server a mostrare "da quale dispositivo")
function deviceId(): string {
  let id = rd("rc_devid") || "";
  if (!id) {
    try { id = crypto.randomUUID(); localStorage.setItem("rc_devid", id); } catch { id = "reaiding"; }
  }
  return id;
}

// --- Client ---
const ACCEPT = "application/vnd.koreader.v1+json";
// Nell'APK la richiesta passa dal plugin nativo CapacitorHttp (già dentro
// Capacitor, senza flag né installazioni): viaggia fuori dalla WebView, quindi
// niente CORS né mixed content e FUNZIONA CON QUALSIASI server kosync, anche
// uno già in uso con KOReader o altri dispositivi (stesse credenziali, zero
// migrazioni). Dal browser/PWA resta fetch: lì il server deve consentire CORS
// (il nostro Worker lo fa; il server ufficiale no). Su Android il plugin
// risolve con {status, data} per qualunque codice HTTP (anche 401/402) e il
// corpo JSON è già parsato quando il content-type è application/json.
async function ksFetch(path: string, method: string, body: Record<string, unknown> | null, cfg: KSyncCfg, timeoutMs = 10000): Promise<{ status: number; json: any }> {
  const url = cfg.url.replace(/\/+$/, "") + path;
  const headers = { accept: ACCEPT, "content-type": "application/json", "x-auth-user": cfg.user, "x-auth-key": cfg.key };
  if (appEnv() === "native") {
    const P = nativePlugin("CapacitorHttp");
    if (P && typeof P.request === "function") {
      try {
        const r = await P.request({ url, method, headers, data: body ?? undefined, connectTimeout: timeoutMs, readTimeout: timeoutMs });
        return { status: typeof r?.status === "number" ? r.status : 0, json: r?.data ?? null };
      } catch { return { status: 0, json: null }; } // rete assente: come il timeout del fetch
    }
  }
  const ac = new AbortController();
  const to = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: ac.signal });
    let json: any = null;
    try { json = await r.json(); } catch { /* corpo non JSON: vale lo status */ }
    return { status: r.status, json };
  } finally { clearTimeout(to); }
}

export async function ksRegister(url: string, user: string, key: string, device: string): Promise<{ ok: boolean; status: number }> {
  const r = await ksFetch("/users/create", "POST", { username: user, password: key }, { url, user, key, device }, 15000);
  return { ok: r.status === 201, status: r.status };
}
export async function ksAuth(cfg: KSyncCfg): Promise<{ ok: boolean; status: number }> {
  const r = await ksFetch("/users/auth", "GET", null, cfg, 15000);
  return { ok: r.status === 200, status: r.status };
}

export type KSyncRec = { percentage: number; progress: string; device: string; device_id?: string; timestamp: number } | null;
export type KsPushOut = { ts: number; status: number }; // status 0 = rete assente o timeout
export async function ksPush(cfg: KSyncCfg, doc: string, progress: string, percentage: number): Promise<KsPushOut> {
  // timestamp del server (secondi); silenzioso: il sync non disturba la lettura
  try {
    const r = await ksFetch("/syncs/progress", "PUT", { document: doc, progress, percentage, device: cfg.device, device_id: deviceId() }, cfg);
    // [K-FLD-13]: il timestamp è MUST nella risposta del GET, solo SHOULD in quella del
    // PUT. Certi server rispondono {status:"success"} o un timestamp come stringa ISO:
    // il push è riuscito lo stesso. Successo = 200; il timestamp mancante si stima con
    // l'orologio locale (sempre "secondi da epoch", l'unità che confronta KOReader).
    if (r.status === 200) return { ts: typeof r.json?.timestamp === "number" ? r.json.timestamp : Math.floor(Date.now() / 1000), status: 200 };
    return { ts: 0, status: r.status };
  } catch { /* ignora */ }
  return { ts: 0, status: 0 };
}
export async function ksPullRaw(cfg: KSyncCfg, doc: string): Promise<{ status: number; rec: KSyncRec }> {
  try {
    const r = await ksFetch("/syncs/progress/" + encodeURIComponent(doc), "GET", null, cfg);
    if (r.status !== 200 || !r.json || typeof r.json !== "object") return { status: r.status, rec: null };
    const j = r.json;
    // "Mai sincronizzato" si riconosce dall'ASSENZA di percentage, non da altro
    // ([K-GET-3]). Il timestamp può mancare su server non del tutto conformi
    // ([K-FLD-13]): il record resta valido con ts 0 ("di epoca ignota", sempre vecchio
    // nei confronti). Buttarlo farebbe sembrare il libro mai letto... e sovrascriverlo.
    if (typeof j.percentage !== "number") return { status: 200, rec: null };
    const ts = typeof j.timestamp === "number" ? j.timestamp : 0;
    return { status: 200, rec: { percentage: j.percentage, progress: String(j.progress ?? ""), device: String(j.device ?? ""), device_id: j.device_id, timestamp: ts } };
  } catch { return { status: 0, rec: null }; }
}
export async function ksPull(cfg: KSyncCfg, doc: string): Promise<KSyncRec> {
  return (await ksPullRaw(cfg, doc)).rec;
}

// --- Ultimo sync visto per ogni libro (confronto col timestamp del server) ---
const LAST = "rc_ks_last";
export function lastSync(bookId: string): { ts: number; pct: number } | null {
  try {
    const all = JSON.parse(rd(LAST) || "null") || {};
    const one = all[bookId];
    return one && typeof one.ts === "number" ? one : null;
  } catch { return null; }
}
export function setLastSync(bookId: string, ts: number, pct: number) {
  try {
    const all = JSON.parse(rd(LAST) || "null") || {};
    all[bookId] = { ts, pct };
    localStorage.setItem(LAST, JSON.stringify(all));
  } catch { /* ignora */ }
}

// --- Push mai arrivate: si riprova (coda semplificata, come il reference client) ---
// KOReader mette in coda le push fallite non-401 e ritenta per 4 settimane (kosync
// conformance §6.4): una posizione letta col server giù non va persa. Qui basta un
// marcatore per libro: finché c'è, il prossimo salvataggio riprova ANCHE a posizione
// ferma (la percentuale identica non deve fermare un record che sul server non c'è
// ancora). Il 401 è permanente (credenziali rifiutate) e non si accoda, come nel
// reference: ritentarlo per un mese sarebbe solo rumore.
const PEND = "rc_ks_pending";
function loadPending(): Record<string, number> {
  try {
    const p = JSON.parse(rd(PEND) || "{}");
    const out: Record<string, number> = {};
    const cut = Date.now() - 28 * 86400000;
    for (const k of Object.keys(p || {})) if (typeof p[k] === "number" && p[k] >= cut) out[k] = p[k];
    return out;
  } catch { return {}; }
}
function markPending(bookId: string) {
  try { const p = loadPending(); p[bookId] = Date.now(); localStorage.setItem(PEND, JSON.stringify(p)); } catch { /* ignora */ }
}
function clearPending(bookId: string) {
  try {
    const p = loadPending();
    if (p[bookId] !== undefined) { delete p[bookId]; localStorage.setItem(PEND, JSON.stringify(p)); }
  } catch { /* ignora */ }
}

// --- Il modello di percentuale del libro: la frazione a caratteri di TUTTO lo spine ---
// È il modello con cui contano gli altri client (CrossInk: locations ~caratteri di
// ogni item, fallback byte dei file; KOReader: tutto il documento renderizzato), non
// uno nostro: noi siamo gli ultimi arrivati e la percentuale deve essere confrontabile
// con la loro, perché i gate di upload/atterraggio la confrontano (KOReader al pull e
// CrossInk nello smart sync). Contare solo i capitoli tenuti invertiva l'ordine reale.
// I pesi per item (itemCharsOf in lib/kox.ts) coprono anche gli item scartati dai
// capitoli perché troppo corti; books senza mappa (MOBI, capitoli divisi da noi,
// EPUB importati prima del sync) restano sul modello vecchio: proporzionale ai
// capitoli tenuti, che senza frammenti è tutto ciò che sappiamo.
// (I pesi per item arrivano da itemCharsOf in lib/kox.ts: { f, c }[] in ordine di spine.)
export type BookChars = { total: number; before: Record<number, number> };
export function bookCharsOf(items: { f: number; c: number }[]): BookChars {
  const total = items.reduce((a, x) => a + x.c, 0);
  const before: Record<number, number> = {};
  let seen = 0;
  for (const x of items) { before[x.f] = seen; seen += x.c; }
  return { total, before };
}

// Percentuale del libro (0-1) -> capitolo nostro. Col modello del libro intero (bc dal
// libro collegato) il punto ricade in un item preciso dello spine: se cade in un item
// scartato (copertina, indice) si atterra nel capitolo tenuto PRECEDENTE, mai oltre.
// Senza bc: pesando i capitoli per i loro caratteri (il modello vecchio).
export function chapterOfPct(chapters: { n: number; text: string; frag?: number }[], pct: number, bc?: BookChars | null): number {
  const p = Math.min(1, Math.max(0, pct));
  if (bc && bc.total > 0 && chapters.length > 0 && chapters.every((c) => c.frag)) {
    const want = p * bc.total;
    let prev = chapters[0].n;
    for (const c of chapters) {
      const start = bc.before[c.frag as number] ?? 0;
      if (want < start) break; // il punto sta in un item prima di questo capitolo (scartato): resta il capitolo prima
      if (want < start + (c.text || "").length) return c.n;
      prev = c.n;
    }
    return prev; // oltre l'ultimo capitolo tenuto (item scartati di coda): l'ultimo, mai oltre
  }
  const lens = chapters.map((c) => (c.text || "").length);
  const total = lens.reduce((a, b) => a + b, 0);
  if (total <= 0 || chapters.length === 0) return 1;
  let want = p * total, seen = 0;
  for (let i = 0; i < chapters.length; i++) {
    seen += lens[i];
    if (want < seen) return chapters[i].n;
  }
  return chapters[chapters.length - 1].n;
}

// Atterraggio del pull: le percentuali delle due app differiscono per costruzione
// (KOReader ragiona sul suo layout, noi sui caratteri del testo estratto), quindi il
// capitolo mappato può scivolare in avanti di uno. Si atterra un po' PRIMA del punto
// mappato: mezzo capitolo di rilettura al peggio, MAI un capitolo oltre il punto letto.
export const KS_LAND_BIAS = 0.02;

// Il progress che VIAGGIA sul server deve essere leggibile da KOReader, che al pull salta
// usando proprio quel campo come XPointer crengine (verificato sui sorgenti e sui test di
// koreader: /body[1]/DocFragment[N]/body[1]/.../text()[j].k). Con la mappa capitolo↔DOM
// (lib/kox.ts) mandiamo l'XPointer PROFONDO: il punto esatto dentro il capitolo, uguale
// a come lo scrive KOReader. Senza mappa (MOBI, capitoli divisi da noi, libri importati
// prima di questa versione e mai ri-collegati) degradiamo: XPointer alla cima del
// frammento, o formato interno {ch, chars} per i libri senza frammento (KOReader non ci
// salta, ma gli altri dispositivi reAIding sì). In ogni caso il push passa da
// planKsPush: la nostra posizione non sovrascrive MAI una più avanti già sul server.
export function ksProgress(ch: { n: number; frag?: number }, chars = 0): string {
  return ch.frag ? "/body[1]/DocFragment[" + ch.frag + "]/body[1]" : JSON.stringify({ ch: ch.n, chars });
}

// Il progress da MANDARE: XPointer PROFONDO (il punto esatto dentro il capitolo, come
// sa fare KOReader) quando la mappa capitolo↔DOM c'è (lib/kox.ts: EPUB importati o
// collegati con questa versione), altrimenti il formato ridotto di ksProgress.
export async function ksProgressFor(bookId: string, ch: { n: number; frag?: number; text?: string }, chars: number): Promise<string> {
  if (ch.frag && ch.text) {
    const deep = await koxXp(bookId, ch.frag, ch.text, chars);
    if (deep) return deep;
  }
  return ksProgress(ch, chars);
}

// Se il progress in arrivo è un XPointer crengine (lo è sempre quando arriva da KOReader),
// il suo numero di frammento dice ESATTAMENTE in quale item dello spine sta il dispositivo.
export function ksXpFrag(progress: string): number | null {
  const m = /^\/body(?:\[1\])?\/DocFragment\[(\d+)\]/.exec(progress || "");
  return m ? Number(m[1]) : null;
}
// Un XPointer nella forma ESATTA che manda questa app (cima del frammento, niente di più
// profondo) era un record NOSTRO pre-mappa. MA non è più solo nostro: anche altri client
// scrivono la cima del frammento (KOReader nightlies con [1] espliciti, Readest quando la
// sua posizione È la cima dell'item, o quando ri-pusca la posizione appena tirata dal pull).
// La percentuale di un record nostro è nel NOSTRO modello (caratteri), quella di uno
// straniero nel suo (Readest: pagine!) e mescolarle può atterrare avanti al punto letto.
// Il device_id distingue (fallback sul nome): record nostro → stima come sempre;
// straniero → solo il capitolo è certo, si atterra alla CIMA del capitolo, MAI stime.
const KS_OWN_XP = /^\/body(?:\[1\])?\/DocFragment\[\d+\]\/body(?:\[1\])?$/;
// Un record ridotto è NOSTRO (scritto da questa app prima della mappa) quando il
// device_id combacia: lo mandiamo a ogni PUT ed è l'unico confronto esatto ([K-FLD-8]:
// l'autorilevamento È il ruolo di quel campo nel protocollo). Il NOME del dispositivo
// non basta: è editabile e il default ("reAIding") è uguale su ogni installazione,
// così due reAIding si scambierebbero i record come "nostri" stimandoli col modello
// sbagliato. Senza device_id (client che non lo manda) si ripiega sul nome, come KOReader.
const ownRec = (rec: { device: string; device_id?: string }): boolean => {
  if (rec.device_id) return rec.device_id === deviceId();
  const own = loadKSync()?.device || "";
  return !!own && rec.device === own;
};

// Atterraggio del pull: dal record remoto ricava il capitolo e, quando può, anche il
// punto ESATTO dentro il capitolo (off = caratteri dal suo inizio; frac = la sua
// frazione). I casi:
// - XPointer PROFONDO (KOReader, o un reAIding con la mappa) → capitolo dal frammento,
//   ESATTO zero sfasamento. Con la mappa del libro l'XPointer si risolve al carattere:
//   frac e off precisi. Senza mappa: solo il capitolo (si atterra alla cima, prudente).
// - XPointer con la forma di ksProgress (cima del frammento, niente di più profondo):
//   se il device è il NOSTRO è un record pre-mappa e la percentuale viaggia nel nostro
//   modello (frazione stimata dai caratteri pesati, come prima). Se è di un ALTRO client
//   (Readest, KOReader nightlies) la sua percentuale vive in un ALTRO modello (pagine,
//   byte...): si atterra alla CIMA del capitolo, mai stime dentro il capitolo.
// - JSON {ch, chars} → formato interno (libri senza frammenti): capitolo e caratteri precisi.
// - Frammento non riconosciuto o formato sconosciuto → null: il chiamante cade sulla mappa
//   percentuale (col suo bias prudente).
export type KsLand = { cap: number; frac: number | null; off: number | null };
export async function ksLanding(bookId: string, chapters: { n: number; text: string; frag?: number }[], rec: NonNullable<KSyncRec>, bc?: BookChars | null): Promise<KsLand | null> {
  const frag = ksXpFrag(rec.progress);
  if (frag !== null) {
    const c = chapters.find((x) => x.frag === frag);
    if (!c) return null;
    const len = Math.max(1, (c.text || "").length);
    if (!KS_OWN_XP.test((rec.progress || "").trim())) {
      const off = await koxOff(bookId, frag, c.text || "", rec.progress || "");
      if (off !== null) return { cap: c.n, frac: Math.min(1, Math.max(0, off / len)), off }; // punto esatto, di chiunque sia la penna
      return { cap: c.n, frac: null, off: null }; // capitolo esatto, punto interno non mappabile
    }
    let tot = 0, before = 0;
    if (!ownRec(rec)) return { cap: c.n, frac: 0, off: null }; // ridotto di un ALTRO client: dice solo "questo capitolo", la sua percentuale vive in un altro modello (Readest: pagine): si atterra alla cima, MAI stime dentro il capitolo
    if (bc && bc.total > 0) {
      // record nostro: la percentuale viaggia nel modello del libro intero (caratteri
      // di TUTTI gli item); i caratteri prima del frammento sono quelli, non la somma
      // dei soli capitoli tenuti
      const b = bc.before[c.frag as number] ?? 0;
      const frac = (rec.percentage * bc.total - b) / len;
      return { cap: c.n, frac: Math.min(1, Math.max(0, frac)), off: null };
    }
    for (const x of chapters) { tot += (x.text || "").length; if (x.n < c.n) before += (x.text || "").length; }
    const frac = tot > 0 ? (rec.percentage * tot - before) / len : 0;
    return { cap: c.n, frac: Math.min(1, Math.max(0, frac)), off: null };
  }
  let j: any = null;
  try { j = JSON.parse(rec.progress || ""); } catch { /* non nostro */ }
  if (j && typeof j.ch === "number" && typeof j.chars === "number" && chapters.some((x) => x.n === j.ch)) {
    const c = chapters.find((x) => x.n === j.ch)!;
    const off = Math.max(0, Math.floor(j.chars));
    return { cap: j.ch, frac: Math.min(1, Math.max(0, off / Math.max(1, (c.text || "").length))), off };
  }
  return null;
}

// --- Push che non torna mai indietro ---
// Il record sul server può essere la posizione ESATTA di un dispositivo KOReader (o di
// un altro reAIding). Il protocollo non dice quanto è avanti chi legge: KOReader al pull
// guarda solo il TIMESTAMP (più recente = "avanti", verificato in getProgress del
// plugin). Prima di scrivere si LEGGE il record e si decide:
//   XPointer → capitolo per frammento: più avanti del nostro = non si tocca; più indietro
//              = si manda; STESSO capitolo = confronto al CARATTERE via mappa (senza mappa
//              non si tocca: la nostra posizione meno precisa non lo può sostituire).
//              Forma RIDOTTA di un altro client nello stesso capitolo = si manda: dice
//              solo "questo capitolo" e il nostro XPointer profondo è più preciso.
//   JSON      → formato interno: confronto esatto su capitolo e caratteri.
//   Altro     → non si tocca (meglio perdere un sync che mandare qualcuno indietro).
export type KsPlan = "push" | "ahead" | "same" | "unknown";
export async function planKsPush(bookId: string, rec: KSyncRec | null, chapters: { n: number; text: string; frag?: number }[], our: { n: number; pct: number; chars: number }): Promise<KsPlan> {
  if (!rec) return "push";
  const frag = ksXpFrag(rec.progress);
  if (frag !== null) {
    const remote = chapters.find((c) => c.frag === frag);
    if (!remote) return "unknown"; // capitoli senza frammenti (o rimappati): la posizione di KOReader non si tocca
    if (remote.n > our.n) return "ahead";
    if (remote.n < our.n) return "push";
    if (KS_OWN_XP.test((rec.progress || "").trim())) {
      if (!ownRec(rec)) return "push"; // ridotto di un ALTRO client nello stesso capitolo: dice solo "questo capitolo", il nostro XPointer è al carattere: più preciso, si sovrascrive (l'altro dispositivo resta nel capitolo, mai un capitolo indietro)
      return our.pct > rec.percentage ? "push" : "same"; // record nostro pre-mappa (device_id combacia): percentuale confrontabile
    }
    const off = await koxOff(bookId, frag, remote.text || "", rec.progress || ""); // posizione profonda: esatta
    if (off === null) return "same"; // non mappabile: meglio non toccare
    return off < our.chars ? "push" : "same";
  }
  let j: any = null;
  try { j = JSON.parse(rec.progress || ""); } catch { /* non nostro */ }
  if (j && typeof j.ch === "number" && typeof j.chars === "number") {
    if (j.ch > our.n) return "ahead";
    if (j.ch < our.n) return "push";
    return our.chars > j.chars ? "push" : "same";
  }
  return "unknown";
}

// Pull + piano + push in una chiamata: dice se ha scritto e, se no, perché. Il progress
// lo calcola qui (deep se c'è la mappa): serve il capitolo corrente e il libro.
export type KsPushRes = { pushed: boolean; reason: "ok" | "ahead" | "same" | "unknown" | "error"; ts: number };
export async function ksPushGuarded(cfg: KSyncCfg, bookId: string, doc: string, chapters: { n: number; text: string; frag?: number }[], ch: { n: number; frag?: number; text?: string }, our: { n: number; pct: number; chars: number }): Promise<KsPushRes> {
  // Un GET che non riesce NON blocca più il push: il client di riferimento scrive senza
  // leggere prima, e certi server "quasi" conformi rispondono 404 o 502 per un documento
  // mai visto (kosync-conformance, survey §11.4), che per noi vale "nessun record da
  // proteggere". Se sono le credenziali o la rete, fallirà uguale anche il PUT sotto.
  const cur = await ksPullRaw(cfg, doc);
  const plan = await planKsPush(bookId, cur.rec, chapters, our);
  if (plan !== "push") return { pushed: false, reason: plan, ts: 0 };
  const progress = await ksProgressFor(bookId, ch, our.chars);
  const pu = await ksPush(cfg, doc, progress, our.pct);
  if (pu.ts > 0) { clearPending(bookId); return { pushed: true, reason: "ok", ts: pu.ts }; }
  if (pu.status !== 401) markPending(bookId); // si riprova al prossimo salvataggio
  return { pushed: false, reason: "error", ts: 0 };
}

// --- Push mentre si legge: mai più spesso di ogni 30 s (come il debounce di KOReader)
// e solo se la percentuale è davvero cambiata. Prima di scrivere si GUARDA il record sul
// server (planKsPush): la nostra posizione non sovrascrive mai una più avanti. Il
// chiamante passa i CARATTERI del primo carattere visibile in cima allo schermo (il modello vero,
// non la proporzione sui pixel). Gli errori sono silenziosi.
let lastAt = 0;
let lastPct = -1;
export async function pushThrottled(bookId: string, doc: string, chapters: { n: number; text: string; frag?: number }[], ch: { n: number; frag?: number; text: string }, chars: number, pct: number): Promise<void> {
  const cfg = loadKSync();
  if (!cfg) return;
  const now = Date.now();
  // Record in coda (ultima push mai arrivata): si riprova anche a posizione ferma,
  // resta solo il limite di tempo tra i tentativi
  const retry = loadPending()[bookId] !== undefined;
  if (now - lastAt < 30000 || (!retry && Math.abs(pct * 100 - lastPct) < 0.5)) return; // troppo presto o posizione identica
  lastAt = now;
  const r = await ksPushGuarded(cfg, bookId, doc, chapters, ch, { n: ch.n, pct, chars });
  if (r.pushed) { lastPct = pct * 100; setLastSync(bookId, r.ts, pct * 100); }
}
export function resetThrottle() { lastAt = 0; lastPct = -1; } // dopo un salto di posizione (pull o collegamento): il prossimo push parte subito

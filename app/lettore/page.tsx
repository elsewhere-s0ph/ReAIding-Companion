"use client";
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import Link from "next/link";
import { getWork, setChapters, setLastOpened, setPmd5, setProgress, type Work } from "@/lib/library";
import { parseEpub } from "@/lib/parsers";
import { chunkWork } from "@/lib/rag";
import Conversazione from "../conversazione";
import { Empty, Icon, TopBar } from "../ui";
import { loadBm, markDeleted, newBm, saveBm, visibleBm, type Bookmark } from "@/lib/bookmarks";
import { loadAnn, saveAnn, visibleAnn, newHl, newNote, markDeleted as markAnnDeleted, type Ann } from "@/lib/annotations";
import { useRateWait } from "@/lib/ratewait";
import { autoMemOn, autoUpdateMemory, dismissAutoMemError, useAutoMemStatus } from "@/lib/automem";
import { addReadTime, loadStats } from "@/lib/stats";
import { savePos } from "@/lib/position";
import { getSearches, pushSearch } from "@/lib/searchhist";
import { annotationsMarkdown, bookmarksMarkdown, fileName } from "@/lib/exportnotes";
import { saveFile } from "@/lib/savefile";
import { t } from "@/lib/i18n";
import { bookCharsOf, chapterOfPct, KS_LAND_BIAS, ksyncOn, ksLanding, ksPull, ksPushGuarded, lastSync, loadKSync, partialMD5, pushThrottled, resetThrottle, setLastSync, type BookChars, type KSyncRec } from "@/lib/kosync";
import { itemCharsOf, saveSpine } from "@/lib/kox";

// Aspetto del testo. I campi aggiunti nel tempo si fondono con i default:
// un salvataggio fatto da una versione vecchia resta valido.
type Look = {
  theme: "auto" | "light" | "sepia" | "sage" | "dark" | "oled";
  font: "serif" | "sans" | "literata" | "atkinson" | "dyslexic";
  lh: number;                                // interlinea
  width: "narrow" | "normal" | "wide";      // larghezza della colonna
  justify: boolean;                         // testo giustificato
  para: "compact" | "normal" | "airy";       // spazio tra i paragrafi
};
const DEF_LOOK: Look = { theme: "auto", font: "serif", lh: 1.75, width: "normal", justify: false, para: "normal" };
const THEMES: Record<string, { bg: string; fg: string } | null> = {
  auto: null,
  light: { bg: "#FFFFFF", fg: "#1B1B1B" },
  sepia: { bg: "#F4ECD8", fg: "#433422" },
  sage: { bg: "#E7EDE2", fg: "#2F3A2C" },
  dark: { bg: "#121212", fg: "#E4E4E4" },
  oled: { bg: "#000000", fg: "#C3C3C3" },
};
// Caratteri del lettore: Literata, Atkinson Hyperlegible e OpenDyslexic sono
// self-hosted in public/fonts (li scarica scripts/fetch-fonts.mjs prima del build).
const FONTS: Record<Look["font"], { stack: string; label: string }> = {
  serif: { stack: 'Georgia, "Times New Roman", serif', label: "Georgia" },
  sans: { stack: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', label: "Sistema" },
  literata: { stack: '"Literata", Georgia, serif', label: "Literata" },
  atkinson: { stack: '"Atkinson Hyperlegible", system-ui, sans-serif', label: "Atkinson Hyperlegible" },
  dyslexic: { stack: '"OpenDyslexic", "Atkinson Hyperlegible", system-ui, sans-serif', label: "OpenDyslexic" },
};
// Larghezza della colonna di lettura. Il "ch" segue la dimensione del carattere, la
// percentuale fa sentire l'opzione anche su telefono: una colonna fissa di 52ch a 18px
// è ~470px, sempre più larga dello schermo, e non si vedeva mai il cambio.
const WIDTHS: Record<Look["width"], string> = { narrow: "min(82%, 36ch)", normal: "min(100%, 68ch)", wide: "min(100%, 84ch)" };

// Ogni libro può ricordare un aspetto suo (rc_look_<id>); per tutti gli altri (e per
// i libri nuovi) vale il default generale rc_reader.
const lookKey = (id: string) => "rc_look_" + id;
function loadLook(id: string): { look: Look; own: boolean } {
  const fix = (o: any) => ({ ...DEF_LOOK, ...o, lh: typeof o.lh === "number" && o.lh >= 1.3 && o.lh <= 2.3 ? o.lh : DEF_LOOK.lh });
  try {
    const o = JSON.parse(localStorage.getItem(lookKey(id)) || "null");
    if (o && THEMES[o.theme] !== undefined) return { look: fix(o), own: true };
  } catch { /* ignora */ }
  try {
    const g = JSON.parse(localStorage.getItem("rc_reader") || "null");
    if (g && THEMES[g.theme] !== undefined) return { look: fix(g), own: false };
  } catch { /* ignora */ }
  return { look: DEF_LOOK, own: false };
}
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const chip = (on: boolean) => `chip ${on ? "!bg-secondary-container !text-on-secondary-container" : ""}`;

// I cinque colori delle evidenziazioni (gli stessi rgb di .rc-hl-* in globals.css)
const HL_COLORS = ["rgb(255 214 10 / .45)", "rgb(0 191 102 / .32)", "rgb(41 171 246 / .32)", "rgb(240 98 146 / .32)", "rgb(158 106 226 / .32)"];

export default function Lettore() {
  const [work, setWork] = useState<Work | null>(null);
  const [state, setState] = useState<"loading" | "missing" | "ok">("loading");
  const [n, setN] = useState(1);
  const [maxRead, setMaxRead] = useState(1); // limite Spoiler Shield
  const [size, setSize] = useState(18);
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<null | "aa" | "find" | "bm" | "ann">(null);
  const [look, setLook] = useState<Look>(DEF_LOOK);
  const [own, setOwn] = useState(false); // questo libro ha un aspetto suo?
  const [query, setQuery] = useState("");
  const [hist, setHist] = useState<string[]>([]);
  const [hl, setHl] = useState("");
  const [bms, setBms] = useState<Bookmark[]>([]);
  const [note, setNote] = useState("");
  const [immerse, setImmerse] = useState(false);
  const [awake, setAwake] = useState(false);
  const [paged, setPaged] = useState(false); // true = sfoglia a pagine (colonne orizzontali), false = scorrimento
  const [pg, setPg] = useState(0);           // pagina corrente del capitolo (0-based)
  const [tp, setTp] = useState(1);           // pagine totali del capitolo corrente
  const [chapFrac, setChapFrac] = useState(0); // frazione del capitolo che stai leggendo (0-1): alimenta la percentuale del libro
  const [jump, setJump] = useState<{ tick: number; y?: number; find?: boolean; ann?: string; off?: number }>({ tick: 0 });
  const [anns, setAnns] = useState<Ann[]>([]);
  const [sel, setSel] = useState<{ start: number; end: number; quote: string; x: number; y: number } | null>(null);
  const [edit, setEdit] = useState<Ann | null>(null);
  const [draftNote, setDraftNote] = useState("");
  const [editBox, setEditBox] = useState<{ x: number; y: number } | null>(null);
  const articleRef = useRef<HTMLElement>(null);
  const botRef = useRef<HTMLDivElement>(null);     // barra in basso: misura lo spazio utile della pagina
  const landEndRef = useRef(false);                // tornando al capitolo precedente, atterra all'ultima pagina
  const landFracRef = useRef<number | null>(null); // frazione di capitolo da ritrovare quando si passa a pagine
  const landElRef = useRef<Element | null>(null);  // paragrafo visibile al passaggio a pagine: atterra sulla sua pagina
  const fracRef = useRef(0);                       // frazione raggiunta: non perde il punto quando cambia il layout (0 = in cima al capitolo all'apertura, come nello scorrimento)
  const pgRef = useRef(0); pgRef.current = pg;      // valori freschi anche dentro rAF e setTimeout
  const tpRef = useRef(1); tpRef.current = tp;
  const downRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const gapRef = useRef(40); // gap reale tra le colonne: 40 come il column-gap di globals.css, poi riletto dal CSS a ogni misura (rem e px non coincidono sui telefoni col font di sistema scalato)
  const colWRef = useRef(0); // larghezza REALE (frazionaria) della colonna: clientWidth arrotonda all'intero e lo sfasamento si accumula pagina dopo pagina
  const posNRef = useRef(-1); // capitolo dell'ultimo savePos: cambiando capitolo la frazione del vecchio non deve finire nello Shield del nuovo
  const linkInput = useRef<HTMLInputElement>(null); // file EPUB da collegare a KOReader Sync (libri aggiunti prima del sync)
  const bookCharsRef = useRef<BookChars | null>(null); // pesi di caratteri di TUTTI gli item dello spine: il modello di percentuale del libro intero (null = libro senza mappa: modello vecchio sui capitoli tenuti)
  const goRef = useRef<(next: number, to?: { y?: number; find?: boolean; ann?: string; off?: number }, fromSync?: boolean) => void>(() => {}); // go() fresco d'ogni render: il pull all'apertura parte da una closure dove work è ancora null
  const autoMem = useAutoMemStatus();
  const rateWait = useRateWait();
  // conferma visibile quando l'analisi automatica completa un giro senza errori
  const [memDone, setMemDone] = useState<number | null>(null);
  const memRunRef = useRef(false);
  useEffect(() => {
    if (memRunRef.current && !autoMem.running && !autoMem.error && autoMem.done > 0) {
      setMemDone(autoMem.done);
      const id = setTimeout(() => setMemDone(null), 2500);
      memRunRef.current = autoMem.running;
      return () => clearTimeout(id);
    }
    memRunRef.current = autoMem.running;
  }, [autoMem.running, autoMem.error, autoMem.done]);

  // Dove sta l'avviso dell'automem: agganciato nel margine SOPRA l'articolo finché la
  // cima del capitolo è in vista (mai sopra le righe del libro), snackbar in basso
  // quando hai già scorso oltre. A pagine non c'è scroll: resta sempre agganciato.
  const [pillTop, setPillTop] = useState<number | null>(null);
  const [pillBottom, setPillBottom] = useState<number | null>(null);
  useEffect(() => {
    const visible = (autoMem.running && autoMem.chapter > 0) || !!autoMem.error || memDone !== null;
    if (!visible) { setPillTop(null); setPillBottom(null); return; }
    let raf = 0;
    const place = () => {
      raf = 0;
      const art = articleRef.current;
      const top = art ? art.getBoundingClientRect().top : 0;
      if (art && top >= 100) { setPillTop(Math.max(6, top - 34)); setPillBottom(null); }
      else { setPillTop(null); setPillBottom(immerse ? 12 : 86); }
    };
    place();
    const onMove = () => { if (!raf) raf = requestAnimationFrame(place); };
    window.addEventListener("scroll", onMove, { passive: true });
    window.addEventListener("resize", onMove);
    return () => { if (raf) cancelAnimationFrame(raf); window.removeEventListener("scroll", onMove); window.removeEventListener("resize", onMove); };
  }, [autoMem.running, autoMem.chapter, autoMem.error, memDone, immerse]);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("id");
    setHist(getSearches());
    getWork(id).then((w) => {
      if (!w) { setState("missing"); return; }
      loadBm(w.id).then(setBms);
      loadAnn(w.id).then(setAnns);
      const lk = loadLook(w.id); setLook(lk.look); setOwn(lk.own);
      setWork(w); setMaxRead(w.maxRead); setN(Math.min(Math.max(w.current, 1), w.chapters.length)); setState("ok"); setLastOpened(w.id);
      if (autoMemOn()) autoUpdateMemory(w.id, w.current); // all'apertura la memoria si mette in pari da sola: i capitoli rimasti indietro vengono analizzati anche senza girare pagina
      // arrivo dalla ricerca nella libreria: salta al capitolo trovato e accendo l'evidenziazione
      // (solo se il capitolo è già letto: nemmeno un link costruito a mano scavalca lo Spoiler Shield)
      const p = new URLSearchParams(window.location.search);
      const cap = Number(p.get("cap"));
      const qs = p.get("q") || "";
      if (qs && cap >= 1 && cap <= w.chapters.length && cap <= w.maxRead) {
        setHl(qs); setN(cap); setProgress(w.id, cap); setJump({ tick: 1, find: true });
      }
      // KOReader Sync: all'apertura guarda se lì sei più avanti. Chiede SOLO se il
      // record remoto è più recente di quelli già visti e avanza di più dell'1,5%
      // (fisiologico: due app mappano la percentuale in modo leggermente diverso);
      // il salto atterra nel capitolo mappato sui caratteri, mai oltre il punto letto
      // (e per i record di un altro reAIding, al punto esatto dentro il capitolo).
      if (w.pmd5) getBookChars(w.id); // i pesi del libro intero, pronti per il primo push
      const cfg = loadKSync();
      if (cfg && w.pmd5) {
        ksPull(cfg, w.pmd5).then(async (rec) => {
          if (!rec) return;
          const last = lastSync(w.id);
          if (last && rec.timestamp <= last.ts) return;
          setLastSync(w.id, rec.timestamp, rec.percentage * 100); // visto, qualunque cosa si decida
          const bc = await getBookChars(w.id); // i pesi del libro intero, se non erano ancora pronti
          const cur = w.chapters.find((c) => c.n === w.current);
          const curFrag = cur && typeof cur.frag === "number" ? cur.frag : undefined;
          let lpct = 0; // alla riapertura sei alla cima del capitolo del segnalibro
          if (bc && bc.total > 0 && curFrag) lpct = ((bc.before[curFrag] ?? 0) / bc.total) * 100;
          else {
            const total = w.chapters.reduce((a, c) => a + (c.text || "").length, 0);
            let before = 0;
            for (const c of w.chapters) if (c.n < w.current) before += (c.text || "").length;
            lpct = total > 0 ? (before / total) * 100 : 0;
          }
          const rpct = rec.percentage * 100;
          // atterraggio: capitolo esatto dal frammento dell'XPointer (o dalla mappa
          // percentuale col bias); se la posizione si risolve al carattere, anche la
          // frazione esatta dentro il capitolo (KOReader o altri reAIding con la mappa)
          const land = await ksOffer(w.id, w.chapters, rec, w.current, 0, 0, bc);
          if (!land) return;
          // salto di CAPITOLO: serve il margine fisiologico dell'1,5% (le percentuali
          // delle due app non sono confrontabili); NELLO STESSO capitolo il confronto
          // è al carattere: se è più avanti lo è davvero, niente margine necessario
          if (land.cap > w.current && rpct - lpct <= 1.5) return;
          if (window.confirm(t("Su KOReader sei più avanti: capitolo {n} (≈{p}% del libro).\n\nLo Spoiler Shield considererà letti tutti i capitoli fino al {n}: l'AI potrà rivelarti ciò che succede fino a lì.\n\nSalti lì?", { n: land.cap, p: Math.round(rpct) }))) {
            resetThrottle();
            goRef.current(land.cap, land.off !== null ? { off: land.off } : land.frac !== null ? { y: land.frac } : undefined, true);
          }
        });
      }
    });
    try { const s = Number(localStorage.getItem("rc_font")); if (s >= 14 && s <= 30) setSize(s); } catch { /* ignora */ }
    try { setAwake(localStorage.getItem("rc_awake") === "1"); } catch { /* ignora */ }
    try { setPaged(localStorage.getItem("rc_rmode") === "pages"); } catch { /* ignora */ }
  }, []);

  // Statistiche di lettura: il tempo scorre solo a schermo visibile, 5 secondi alla volta,
  // e si scarica in archivio ogni 30 s, quando l'app va in secondo piano e quando esci dal libro.
  useEffect(() => {
    if (state !== "ok" || !work) return;
    const id = work.id;
    let acc = 0;
    const flush = () => { if (acc >= 5) { const s = acc; acc = 0; addReadTime(id, s); } };
    const iv = setInterval(() => { if (document.visibilityState === "visible") acc += 5; if (acc >= 30) flush(); }, 5000);
    const onHide = () => { if (document.visibilityState !== "visible") flush(); };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => { clearInterval(iv); document.removeEventListener("visibilitychange", onHide); window.removeEventListener("pagehide", flush); flush(); };
  }, [state, work?.id]);

  // Shield per posizione: ricorda fin dove sei arrivato nel capitolo (mai all'indietro), per il contesto della chat
  useEffect(() => {
    if (state !== "ok" || !work) return;
    const wid = work.id, cn = n, ch = work.chapters.find((c) => c.n === n);
    if (!ch) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cleanupScroll: (() => void) | undefined;
    const save = () => {
      const el = articleRef.current;
      if (!el) return;
      // a pagine la frazione del capitolo è quanta ne hai vista girando (1 pagina = 1 colonna);
      // nello scorrimento è la posizione della finestra, come i segnalibri
      const y = paged ? Math.min(1, (pg + 1) / Math.max(1, tp)) : Math.min(1, Math.max(0, (window.scrollY - el.offsetTop + 80) / Math.max(1, el.offsetHeight)));
      savePos(wid, cn, Math.floor(y * ch.text.length));
      setChapFrac(y); // la percentuale del libro segue la stessa frazione dello Shield
      // KOReader Sync: la posizione viaggia con calma (al massimo ogni 30 s), e solo
      // per i libri collegati; gli errori restano silenziosi, la lettura non si ferma
      if (ksyncOn() && work.pmd5) {
        let tot = 0, before = 0;
        for (const c of work.chapters) { tot += (c.text || "").length; if (c.n < cn) before += (c.text || "").length; }
        const frac = Math.min(1, Math.max(0, y));
        const chars = charOffNow() ?? Math.floor(frac * ch.text.length); // il primo carattere visibile, non la proporzione
        // prima il modello del libro intero (come contano gli altri client), poi il vecchio
        const whole = pctOf(bookCharsRef.current, ch.frag, chars, ch.text.length);
        pushThrottled(work.id, work.pmd5, work.chapters, ch, chars, whole !== null ? whole : tot > 0 ? (before + Math.min(chars, ch.text.length)) / tot : 0);
      }
    };
    // al cambio capitolo (o al primo avvio) niente salvataggio immediato: la frazione
    // del capitolo appena lasciato finirebbe nello Shield di quello nuovo. Il primo
    // giro di pagina dopo l'atterraggio salva il valore giusto.
    const freshCh = posNRef.current !== cn; posNRef.current = cn;
    if (freshCh) setChapFrac(0); // capitolo appena aperto: la percentuale riparte dalla cima finché non ti muovi
    if (paged && !freshCh) save();
    else {
      // arrivi a metà capitolo dal cambio di modalità a pagine: la posizione è già quella giusta
      if (!paged && !freshCh) save();
      const onScroll = () => { if (timer) clearTimeout(timer); timer = setTimeout(save, 700); };
      window.addEventListener("scroll", onScroll, { passive: true });
      cleanupScroll = () => window.removeEventListener("scroll", onScroll);
    }
    window.addEventListener("pagehide", save);
    return () => { if (cleanupScroll) cleanupScroll(); window.removeEventListener("pagehide", save); if (timer) clearTimeout(timer); };
  }, [state, work, n, paged, pg, tp]); // work intero: dopo «Collega il file EPUB» i capitoli hanno i frammenti e il push diventa XPointer

  // Schermo sempre attivo durante la lettura (Wake Lock): si riattiva da solo quando
  // l'app torna in primo piano, e finisce appena esci dal libro
  useEffect(() => {
    if (!awake || state !== "ok") return;
    let sentinel: any = null;
    const release = () => { try { sentinel?.release?.(); } catch { /* ignora */ } sentinel = null; };
    const acquire = async () => {
      if (document.visibilityState !== "visible") return;
      try { sentinel = await (navigator as any).wakeLock?.request("screen"); } catch { /* non supportato o negato */ }
    };
    const onVis = () => { if (document.visibilityState === "visible") acquire(); else release(); };
    acquire();
    document.addEventListener("visibilitychange", onVis);
    return () => { release(); document.removeEventListener("visibilitychange", onVis); };
  }, [awake, state]);

  // Tempo di lettura di questo libro, per stimare quanto manca (si rilegge a ogni capitolo)
  const [bookSecs, setBookSecs] = useState(0);
  const wid = work?.id ?? "";
  useEffect(() => {
    if (!wid) return;
    loadStats().then((s) => { let tot = 0; const b = s[wid] || {}; for (const v of Object.values(b)) tot += v; setBookSecs(tot); });
  }, [wid, n]);

  // uscendo dal libro si esce anche dal fullscreen della modalità immersione
  useEffect(() => () => { try { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); } catch { /* ignora */ } }, []);
  // la barra della selezione si chiude quando scorri: la sua posizione diventerebbe vecchia
  useEffect(() => {
    if (!sel) return;
    const close = () => setSel(null);
    window.addEventListener("scroll", close, { passive: true });
    return () => window.removeEventListener("scroll", close);
  }, [sel]);
  // su telefono il solo touchend non basta: i WebView aprono il menu nativo e i tempi cambiano,
  // quindi la barra segue la selezione anche con selectionchange e si chiude quando la selezione sparisce
  const selEndRef = useRef(selEnd);
  selEndRef.current = selEnd;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onChange = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const s = window.getSelection();
        const art = articleRef.current;
        if (!s || s.isCollapsed || !art || !art.contains(s.anchorNode)) { setSel(null); return; }
        selEndRef.current();
      }, 350);
    };
    document.addEventListener("selectionchange", onChange);
    return () => { document.removeEventListener("selectionchange", onChange); if (timer) clearTimeout(timer); };
  }, []);

  // --- Modalità a pagine: il capitolo scorre in colonne orizzontali (una per pagina) ---
  // Il modello di posizione resta quello a caratteri (Shield, segnalibri): le pagine sono
  // solo presentazione, la frazione del capitolo si mappa avanti e indietro. È la base
  // pulita anche per il futuro sync con KOReader, che ragiona a percentuale del libro.
  // il contenitore delle colonne è il primo figlio dell'articolo (c'è sempre, anche a scorrimento)
  function pagedInner(): HTMLElement | null {
    const el = articleRef.current?.firstElementChild;
    return el instanceof HTMLElement ? el : null;
  }
  // passo di pagina: larghezza colonna REALE (frazionaria) + gap. clientWidth arrotonda
  // all'intero: con schermi che danno larghezze non intere (dpr non interi, larghezze in
  // percentuale) lo sfasamento cresce col numero di pagina e un salto atterra "una riga
  // più in là", peggio ancora dopo interlinea e font grandi (più pagine = più errore)
  function pgStep(): number {
    const inner = pagedInner();
    const w = colWRef.current || (inner ? inner.clientWidth : 0);
    return w + gapRef.current;
  }
  function pageTotal(): number {
    const art = articleRef.current, inner = pagedInner();
    if (!art || !inner) return 1;
    const step = pgStep();
    return Math.max(1, Math.round((inner.scrollWidth + gapRef.current) / step));
  }
  // come pageOfEl ma dal rettangolo DIPINTO di un carattere: l'atterraggio del sync al
  // carattere deve scegliere la colonna in cui sta QUEL carattere, non quella del paragrafo
  function pageOfRect(rc: { left: number }): number {
    const art = articleRef.current, inner = pagedInner();
    if (!art || !inner) return 0;
    const step = pgStep();
    // floor, non round: un carattere in fondo alla colonna giusta non deve saltare alla successiva
    const j = Math.floor((rc.left - inner.getBoundingClientRect().left) / step);
    return Math.max(0, Math.min(pageTotal() - 1, j));
  }
  function pageOfEl(el: Element): number {
    const art = articleRef.current, inner = pagedInner();
    if (!art || !inner) return 0;
    const step = pgStep();
    // offsetLeft dentro le colonne è ROTTO nei motori Blink/WebKit (bug noto: la posizione
    // non risale l'offset di colonna risalendo i parent, e i box inline peggio ancora): per
    // questo i salti alle evidenziazioni atterravano sfasati, sempre peggio capitolo dentro.
    // La differenza dei getBoundingClientRect è la verità DIPINTA (dove si vede l'elemento)
    // e il transform si cancella da solo: elemento e contenitore si spostano insieme.
    // floor, non round: un elemento in fondo alla colonna giusta non deve saltare alla successiva
    const j = Math.floor((el.getBoundingClientRect().left - inner.getBoundingClientRect().left) / step);
    return Math.max(0, Math.min(pageTotal() - 1, j));
  }
  // frazione di capitolo -> pagina passando dai CARATTERI (il modello vero, non i pixel):
  // così atterrano bene anche i segnalibri creati quando il libro si leggeva a scorrimento
  // Il paragrafo RENDERIZZATO che contiene un carattere del capitolo: l'ancora vera
  // per gli atterraggi del sync KOReader (e non solo). pageOfChar atterrava già così
  // in modalità pagine; qui la logica è unica e riusabile.
  // Il paragrafo (indice e inizio nel testo del capitolo) che contiene un carattere
  function parAt(off: number): { idx: number; at: number } | null {
    const ch = work?.chapters.find((c) => c.n === n);
    if (!ch) return null;
    const parts = ch.text.split(/\n+/);
    if (parts.length === 0) return null;
    const o = Math.max(0, Math.min(ch.text.length - 1, Math.floor(off)));
    let pos = 0, idx = 0, at = 0;
    for (let i = 0; i < parts.length; i++) {
      at = ch.text.indexOf(parts[i], pos);
      if (at > o) break; // nel separatore prima di questo paragrafo: vale il precedente
      idx = i;
      pos = at + parts[i].length;
      if (pos > o) break; // dentro questo paragrafo
    }
    return { idx, at };
  }
  function elOfChar(off: number): Element | null {
    const art = articleRef.current, p = parAt(off);
    return art && p ? art.querySelectorAll("p")[p.idx] || null : null;
  }
  // Il carattere di capitolo off nel DOM renderizzato: il suo paragrafo e l'indice LOCALE
  // dentro il paragrafo. Serve all'atterraggio del sync al CARATTERE: il paragrafo che lo
  // contiene può occupare più schermate da solo, e la sua cima sarebbe "una pagina" prima.
  function charPoint(off: number): { pe: Element; k: number } | null {
    const art = articleRef.current, p = parAt(off);
    if (!art || !p) return null;
    const pe = art.querySelectorAll("p")[p.idx];
    const ch = work?.chapters.find((c) => c.n === n);
    const parts = ch ? ch.text.split(/\n+/) : [];
    if (!pe || !parts[p.idx]) return null;
    return { pe, k: Math.max(0, Math.min(parts[p.idx].length - 1, Math.max(0, Math.floor(off)) - p.at)) };
  }
  // I nodi di testo di un elemento in ordine di lettura: le evidenziazioni spezzano i
  // nodi, l'indice LOCALE di un carattere si ricostruisce solo percorrendoli tutti
  function textNodesOf(pe: Element): Text[] {
    const tns: Text[] = [];
    (function w(el: Node) {
      for (let k = 0; k < el.childNodes.length; k++) {
        const c = el.childNodes[k];
        if (c.nodeType === 3) { if ((c.textContent || "").length > 0) tns.push(c as Text); }
        else if (c.nodeType === 1) w(c);
      }
    })(pe);
    return tns;
  }
  // Il rettangolo DIPINTO del carattere locale k di un paragrafo: un Range di UN solo
  // carattere, la verità del layout (come per le colonne: offsetLeft è rotto in
  // Blink/WebKit, e qui serve il punto esatto DENTRO il paragrafo). Null se non dipinge
  // un rettangolo proprio (non dovrebbe succedere per un carattere renderizzato).
  function charRectLocal(pe: Element, k: number, tns?: Text[]): DOMRect | null {
    const list = tns || textNodesOf(pe);
    let m = 0;
    for (const tn of list) {
      const l = (tn.textContent || "").length;
      if (k < m + l) {
        const r = document.createRange();
        r.setStart(tn, k - m); r.setEnd(tn, k - m + 1);
        const rc = r.getClientRects();
        return rc.length ? (rc[0] as DOMRect) : null;
      }
      m += l;
    }
    return null;
  }
  // Il PRIMO CARATTERE VISIBILE di un paragrafo renderizzato, come indice LOCALE (0 = la
  // cima del paragrafo): la granularità di crengine. KOReader pusha il carattere in cima
  // alla SUA pagina, non il paragrafo che lo contiene; senza questo il sync era esatto
  // solo al paragrafo e dentro un paragrafo lungo (più schermate da solo) scivolava
  // indietro di "una pagina". Si cerca per BISEZIONE sui rettangoli dipinti: lungo
  // l'ordine di lettura il bordo del rettangolo è non-decrescente (il basso nello
  // scorrimento, il destro nelle colonne), quindi il primo carattere oltre il taglio si
  // trova in pochi Range, non uno per carattere. Nello scorrimento il taglio è quello
  // della barra in alto (90, come per i paragrafi); a pagine il carattere è nella pagina
  // corrente quando entra nella finestra da destra.
  function firstVisibleLocal(pe: Element): number {
    const tns = textNodesOf(pe);
    let l = 0;
    for (const tn of tns) l += (tn.textContent || "").length;
    if (l === 0) return 0;
    const vis = (k: number): boolean => {
      const rc = charRectLocal(pe, k, tns);
      if (!rc) return true; // non misurabile: non si torna indietro per un carattere strano
      return paged ? rc.right > 0 : rc.bottom > 90;
    };
    let lo = 0, hi = l - 1, ans = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (vis(m)) { ans = m; hi = m - 1; } else lo = m + 1; }
    return ans < 0 ? 0 : ans; // nessun carattere oltre il taglio: la cima del paragrafo
  }
  function pageOfChar(frac: number): number {
    const ch = work?.chapters.find((c) => c.n === n);
    const pe = ch ? elOfChar(Math.min(1, Math.max(0, frac)) * ch.text.length) : null;
    return pe ? pageOfEl(pe) : 0;
  }
  // Il punto di lettura nel MODELLO A CARATTERI: il PRIMO CARATTERE VISIBILE, in cima allo
  // schermo (o alla pagina corrente), non la cima del paragrafo che lo contiene. È questo
  // che va mandato al sync KOReader: la frazione proporzionale sui pixel sfasava di
  // paragrafi interi (titoli, spaziature, paragrafi di lunghezza diversa), e la cima del
  // paragrafo lasciava il sync indietro di "una pagina" dentro i paragrafi lunghi:
  // crengine pusha il carattere in cima alla SUA pagina, e questo è il nostro equivalente.
  function charOffNow(): number | null {
    const art = articleRef.current, ch = work?.chapters.find((c) => c.n === n);
    if (!art || !ch) return null;
    const ps = art.querySelectorAll("p");
    const parts = ch.text.split(/\n+/);
    if (ps.length === 0 || parts.length === 0) return null;
    const charOf = (i: number): number => { let pos = 0; for (let k = 0; k <= i && k < parts.length; k++) { const at = ch.text.indexOf(parts[k], pos); if (k === i) return at; pos = at + parts[k].length; } return 0; };
    const cap = (i: number, k: number): number => Math.min(ch.text.length - 1, charOf(i) + Math.min(k, Math.max(0, (parts[i] || "").length - 1)));
    if (paged) {
      // la cima della pagina è la coda del paragrafo prima: si prende quello, mai oltre
      // il punto che stai leggendo (stessa regola del passaggio pagine→scorrimento)
      let best = -1, prev = -1;
      for (let i = 0; i < ps.length; i++) { if (pageOfEl(ps[i]) >= pg) { best = i; break; } prev = i; }
      if (best >= 0 && pageOfEl(ps[best]) > pg) best = prev >= 0 ? prev : best;
      if (best < 0) best = prev;
      return best >= 0 ? cap(best, firstVisibleLocal(ps[best])) : null; // il primo carattere della COLONNA corrente
    }
    for (let i = 0; i < ps.length && i < parts.length; i++) {
      if (ps[i].getBoundingClientRect().bottom > 90) return cap(i, firstVisibleLocal(ps[i])); // primo carattere visibile
    }
    return null; // lo schermo è sotto l'ultimo paragrafo (controlli di fine capitolo)
  }
  // mostra un elemento (risultato di ricerca, evidenziazione): a pagine salta alla sua pagina
  function showEl(el: Element | null) {
    if (!el) return;
    if (!paged) { el.scrollIntoView({ block: "center" }); return; }
    setPg(pageOfEl(el));
  }
  function turn(d: number) {
    if (!paged || !work) return;
    if (d > 0) { if (pg < tp - 1) setPg(pg + 1); else go(n + 1); }
    else { if (pg > 0) setPg(pg - 1); else if (n > 1) { landEndRef.current = true; go(n - 1); } }
  }
  const turnRef = useRef(turn); turnRef.current = turn;
  function togglePaged(on: boolean) {
    const art = articleRef.current, inner = pagedInner();
    if (on && art && !paged) {
      // passa a pagine restando dove sei: si riparte dal primo paragrafo visibile, col
      // modello a caratteri (come i segnalibri): le pagine non sono piene tutte uguali
      // e la frazione uniforme sui pixel atterrava "un po' più in là"
      const ch = work?.chapters.find((c) => c.n === n);
      let f: number | null = null;
      if (ch) {
        const parts = ch.text.split(/\n+/);
        const ps = art.querySelectorAll("p");
        let pos = 0;
        for (let i = 0; i < ps.length && i < parts.length; i++) {
          const at = ch.text.indexOf(parts[i], pos);
          if (ps[i].getBoundingClientRect().bottom > 90) { landElRef.current = ps[i]; f = Math.min(1, Math.max(0, at / Math.max(1, ch.text.length))); break; }
          pos = at + parts[i].length;
        }
      }
      landFracRef.current = f !== null ? f : Math.min(1, Math.max(0, (window.scrollY - art.offsetTop + 80) / Math.max(1, art.offsetHeight)));
      setPg(0);
    } else if (!on && paged && art) {
      // passa a scorrimento restando dove sei: finché le colonne sono ancora dipinte,
      // trova il paragrafo in cima alla pagina corrente (se la pagina inizia a metà
      // paragrafo atterra all'inizio di quello: mai oltre il punto che stai leggendo),
      // poi smonta le colonne e ci arriva con lo scorrimento
      const ps = art.querySelectorAll("p");
      let best: Element | null = null, prev: Element | null = null;
      for (let i = 0; i < ps.length; i++) {
        const pe = ps[i];
        if (pageOfEl(pe) >= pg) { best = pe; break; }
        prev = pe;
      }
      if (best && pageOfEl(best) > pg) best = prev ?? best; // la cima della pagina è la coda del paragrafo prima
      if (!best) best = prev; // pagina di soli controlli: atterra all'ultimo paragrafo
      art.style.height = "";
      if (inner) { inner.style.columnWidth = ""; inner.style.transform = ""; }
      if (pg === 0) window.scrollTo(0, Math.max(0, art.offsetTop - 80));
      else if (best) window.scrollTo(0, best.getBoundingClientRect().top + window.scrollY - 80);
      else window.scrollTo(0, art.offsetTop + (pg / Math.max(1, tp)) * art.offsetHeight - 80);
    }
    setPaged(on);
    try { localStorage.setItem("rc_rmode", on ? "pages" : "scroll"); } catch { /* ignora */ }
  }
  // Misura: altezza utile (fino alla barra in basso o al bordo in immersione), larghezza
  // colonna, totale pagine e spostamento della pagina corrente. Riesegue a ogni cambio
  // che tocca il layout (capitolo, aspetto, dimensione, barre, pagina).
  useEffect(() => {
    if (!paged || state !== "ok") return;
    const art = articleRef.current, inner = pagedInner();
    if (!art || !inner) return;
    let alive = true;
    const measure = () => {
      if (!alive) return;
      const bot = immerse ? window.innerHeight : (botRef.current ? botRef.current.getBoundingClientRect().top : window.innerHeight);
      // top nel documento, non nella finestra: se la pagina può scorrere un po', la
      // misura non deve oscillare con la posizione dello scroll
      const top = art.getBoundingClientRect().top + window.scrollY;
      art.style.height = Math.max(200, Math.floor(bot - top - 10)) + "px";
      // il gap lo chiedo al CSS: il valore in rem dell'app non è mai abbastanza affidabile
      const g = parseFloat(getComputedStyle(inner).columnGap);
      if (g > 0) gapRef.current = g;
      // larghezza colonna REALE, con la virgola: getBoundingClientRect non arrotonda e non
      // sente il translate (lo sposta, non lo scala). Il passo esatto tiene la pagina
      // allineata alla colonna vera anche dopo decine di pagine e cambi di aspetto.
      const w = Math.round(inner.getBoundingClientRect().width * 100) / 100;
      if (w > 0) colWRef.current = w;
      inner.style.columnWidth = colWRef.current + "px";
      const step = colWRef.current + gapRef.current;
      const total = Math.max(1, Math.round((inner.scrollWidth + gapRef.current) / step));
      setTp(total);
      // UN solo posizionamento per misura, deciso qui e IDEMPOTENTE: il target aggiorna
      // subito pgRef e fracRef (niente frazione ricalcolata con la pagina vecchia ancora
      // in coda), così la misura può rifare il giro (resize, fonts.ready) senza spostare
      // il punto di lettura. Prima, a ogni cambio di interlinea/font la frazione veniva
      // riscritta con la pagina di prima e la lettura scivolava indietro a ogni tick.
      if (landFracRef.current !== null) {
        const f = landFracRef.current; landFracRef.current = null;
        // atterra sulla pagina del paragrafo che stavi leggendo (modello a caratteri):
        // le colonne non sono piene tutte uguali e la frazione uniforme sfasava
        const target = landElRef.current && art.contains(landElRef.current) ? pageOfEl(landElRef.current) : pageOfChar(f);
        landElRef.current = null;
        setPg(target); pgRef.current = target;
        fracRef.current = Math.min(1, (target + 1) / Math.max(1, total));
      } else if (total !== tpRef.current) {
        // il layout è cambiato (font, interlinea, tema, nota del capitolo, mark): resta al
        // punto di lettura per frazione, con il valore già assestato del tick precedente
        const target = Math.max(0, Math.min(total - 1, Math.round(fracRef.current * total) - 1));
        setPg(target); pgRef.current = target;
        fracRef.current = Math.min(1, (target + 1) / Math.max(1, total));
      } else {
        fracRef.current = Math.min(1, (pgRef.current + 1) / Math.max(1, total));
      }
      inner.style.transform = "translateX(" + -(pgRef.current * step) + "px)";
    };
    measure();
    const onResize = () => measure();
    window.addEventListener("resize", onResize);
    (document as any).fonts?.ready?.then(() => { if (alive) measure(); });
    return () => { alive = false; window.removeEventListener("resize", onResize); };
    // anns e hl stanno qui perché cambiano il layout verticale (la nota del capitolo è un
    // blocco nuovo in cima, i mark hanno padding): senza rimescolare, le pagine sfasano
  }, [paged, state, n, look, size, immerse, open, pg, anns, hl]);
  // a pagine non c'è lo scroll: la barra della selezione si chiude girando pagina
  useEffect(() => { if (sel && paged) setSel(null); }, [pg]);
  // frecce e pagine su tastiera fisico (desktop)
  useEffect(() => {
    if (!paged) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || "").toLowerCase();
      if (panel || edit || tag === "input" || tag === "textarea" || tag === "select") return;
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") { e.preventDefault(); turnRef.current(1); }
      else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); turnRef.current(-1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [paged, panel, edit]);
  // tap ai bordi e swipe orizzontale sul testo (la selezione e i bottoni vincono sul giro di pagina)
  function pgDown(ev: RPointerEvent) { if (!paged) return; downRef.current = { x: ev.clientX, y: ev.clientY, t: Date.now() }; }
  function pgUp(ev: RPointerEvent) {
    if (!paged) return;
    const d = downRef.current; downRef.current = null;
    if (!d) return;
    const s = window.getSelection();
    if (s && !s.isCollapsed) return;
    const dx = ev.clientX - d.x, dy = ev.clientY - d.y, dt = Date.now() - d.t;
    // lo swipe passa anche sopra evidenziazioni e bottoni: è un gesto, non un tocco
    if (Math.abs(dx) > 40 && Math.abs(dx) > 1.5 * Math.abs(dy)) { turn(dx < 0 ? 1 : -1); return; }
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12 && dt < 400) {
      if ((ev.target as HTMLElement).closest("button, a, .rc-hl, blockquote")) return;
      const r = articleRef.current?.getBoundingClientRect();
      if (!r) return;
      const rel = (ev.clientX - r.left) / Math.max(1, r.width);
      if (rel < 0.3) turn(-1); else if (rel > 0.7) turn(1);
    }
  }

  // Collega il file EPUB originale di un libro aggiunto prima del sync: ne calcola
  // l'impronta alla KOReader, così le due app parlano dello stesso libro
  async function collegaEpub(f: File | undefined) {
    if (!f || !work) return;
    try {
      const d = partialMD5(new Uint8Array(await f.arrayBuffer()));
      await setPmd5(work.id, d);
      let next: Work = { ...work, pmd5: d };
      try {
        // oltre all'impronta, ricava i frammenti spine dei capitoli: senza quelli il
        // progress mandato non è un XPointer e KOReader non saprebbe saltarci
        const parsed = await parseEpub(f);
        if (parsed.chapters.length === work.chapters.length
          && parsed.chapters.every((c, k) => c.frag && c.title === work.chapters[k].title)) {
          const chapters = work.chapters.map((c, k) => ({ ...c, frag: parsed.chapters[k].frag }));
          await setChapters(work.id, chapters);
          await saveSpine(work.id, parsed.spineXhtml); // la mappa capitolo↔DOM: il sync esatto al carattere
          next = { ...next, chapters };
        }
      } catch { /* senza frammenti il sync resta solo in percentuale */ }
      setWork(next);
      getBookChars(work.id); // i pesi del libro intero, dallo spine appena (ri)salvato
      setNote(t("Impronta salvata: libro collegato a KOReader."));
      resetThrottle();
    } catch { setNote(t("Non riesco a leggere questo file.")); }
  }

  // --- KOReader Sync a mano (pannello Aa): manda e prendi la posizione quando vuoi ---
  // I pesi del libro intero (caratteri di TUTTI gli item dello spine, anche gli item
  // scartati dai capitoli): è il modello con cui gli altri client contano la
  // percentuale, e il gate di KOReader/CrossInk la confronta. Letti una volta per
  // sessione (in kox è una cache); null = libro senza mappa: si resta sul modello
  // vecchio, proporzionale ai soli capitoli tenuti.
  async function getBookChars(id: string): Promise<BookChars | null> {
    const ic = await itemCharsOf(id);
    const bc = ic && ic.length ? bookCharsOf(ic) : null;
    bookCharsRef.current = bc;
    return bc;
  }
  function pctOf(bc: BookChars | null, frag: number | undefined, chars: number, len: number): number | null {
    // la frazione REALE del libro: caratteri di tutti gli item prima del mio + quanto
    // sono entrato nel mio, sui caratteri di tutto lo spine. null = modello vecchio.
    if (!bc || bc.total <= 0 || !frag) return null;
    return (Math.min(chars, len) + (bc.before[frag] ?? 0)) / bc.total;
  }
  function ksPosNow(): { pct: number; frac: number; chars: number } | null {
    if (!work || !chapter) return null;
    const el = articleRef.current;
    if (!el) return null;
    const y = paged ? Math.min(1, (pg + 1) / Math.max(1, tp)) : Math.min(1, Math.max(0, (window.scrollY - el.offsetTop + 80) / Math.max(1, el.offsetHeight)));
    const frac = Math.min(1, Math.max(0, y));
    const chars = charOffNow() ?? Math.floor(frac * chapter.text.length); // il carattere in cima allo schermo, non la proporzione
    const whole = pctOf(bookCharsRef.current, chapter.frag, chars, chapter.text.length);
    if (whole !== null) return { pct: whole, frac, chars };
    let tot = 0, before = 0; // modello vecchio (MOBI, libro senza mappa): i soli capitoli tenuti
    for (const c of work.chapters) { tot += (c.text || "").length; if (c.n < n) before += (c.text || "").length; }
    return { pct: tot > 0 ? (before + Math.min(chars, chapter.text.length)) / tot : 0, frac, chars };
  }
  // Atterraggio dal record remoto: capitolo (dal frammento dell'XPointer, o dalla mappa
  // percentuale col bias prudente) e, quando la mappa capitolo↔DOM c'è, il punto ESATTO
  // dentro il capitolo (off), di KOReader o di un altro reAIding. myChars = dove sei
  // adesso dentro il capitolo myN: NELLO STESSO capitolo si offre il salto solo se il
  // punto remoto è più avanti di almeno 40 caratteri (altrimenti siamo noi più avanti);
  // senza punto esatto si torna al confronto approssimato di una volta.
  async function ksOffer(bookId: string, chapters: { n: number; text: string; frag?: number }[], rec: NonNullable<KSyncRec>, myN: number, myFrac: number, myChars: number, bc: BookChars | null): Promise<{ cap: number; frac: number | null; off: number | null } | null> {
    const land = (await ksLanding(bookId, chapters, rec, bc)) ?? { cap: chapterOfPct(chapters, Math.max(0, rec.percentage - KS_LAND_BIAS), bc), frac: null as number | null, off: null as number | null };
    if (land.cap < myN) return null;
    if (land.cap === myN) {
      if (land.off !== null) {
        if (land.off <= myChars + 40) return null; // siamo noi più avanti (o pari): non si torna indietro
        return land; // punto esatto più avanti: si offre (il confronto è al carattere, niente margine percentuale)
      }
      if (land.frac === null || land.frac <= myFrac + 0.02) return null; // punto interno non noto: prudenza
    }
    return land;
  }
  async function ksPushNow() {
    if (!work || !work.pmd5) return;
    const cfg = loadKSync();
    const pos = ksPosNow();
    if (!cfg || !pos || !chapter) return;
    // anche a mano non si sovrascrive una posizione più avanti o più precisa (planKsPush);
    // il progress lo calcola ksPushGuarded (deep, se la mappa c'è)
    const r = await ksPushGuarded(cfg, work.id, work.pmd5, work.chapters, chapter, { n, pct: pos.pct, chars: pos.chars });
    if (r.pushed) { setLastSync(work.id, r.ts, pos.pct * 100); resetThrottle(); setNote(t("Posizione mandata a KOReader Sync.")); return; }
    setNote(t(r.reason === "error" ? "KOReader Sync: il server non risponde." : "Posizione non sovrascritta: sul server c'è già una posizione più avanti o più precisa."));
  }
  async function ksPullNow() {
    if (!work || !work.pmd5) return;
    const cfg = loadKSync();
    if (!cfg) return;
    const rec = await ksPull(cfg, work.pmd5);
    if (!rec) { setNote(t("KOReader Sync: il server non risponde.")); return; }
    setLastSync(work.id, rec.timestamp, rec.percentage * 100); // visto, qualunque cosa si decida (come all'apertura)
    const pos = ksPosNow();
    const bc = await getBookChars(work.id); // il modello del libro intero, fresco (collegaEpub può averlo rigenerato)
    const land = await ksOffer(work.id, work.chapters, rec, n, pos ? pos.frac : 0, pos ? pos.chars : 0, bc);
    if (!land) { setNote(t("Nessuna posizione più avanti su KOReader.")); return; }
    if (window.confirm(t("Su KOReader sei più avanti: capitolo {n} (≈{p}% del libro).\n\nLo Spoiler Shield considererà letti tutti i capitoli fino al {n}: l'AI potrà rivelarti ciò che succede fino a lì.\n\nSalti lì?", { n: land.cap, p: Math.round(rec.percentage * 100) }))) {
      resetThrottle();
      setPanel(null); // il salto si vede sul libro, non dietro il pannello
      goRef.current(land.cap, land.off !== null ? { off: land.off } : land.frac !== null ? { y: land.frac } : undefined, true);
    }
  }
  function saveLook(l: Look) {
    // con "solo per questo libro" attivo l'aspetto si salva sul libro, non sul default
    try { localStorage.setItem(own && work ? lookKey(work.id) : "rc_reader", JSON.stringify(l)); } catch { /* ignora */ }
  }
  function changeLook(p: Partial<Look>) {
    const l = { ...look, ...p }; setLook(l); saveLook(l);
  }
  // Interruttore "solo per questo libro": copia l'aspetto attuale nel ricordo del libro,
  // o lo cancella per tornare a quello generale
  function toggleOwn(on: boolean) {
    if (!work) return;
    if (on) {
      try { localStorage.setItem(lookKey(work.id), JSON.stringify(look)); } catch { /* ignora */ }
      setOwn(true);
    } else {
      try { localStorage.removeItem(lookKey(work.id)); } catch { /* ignora */ }
      const g = loadLook(work.id); setLook(g.look); setOwn(false);
    }
  }
  // Reset totale: default generale per tutti, via anche l'aspetto di questo libro.
  // La Dimensione sta nello stesso pannello Aa: anche lei torna al default (via rc_font),
  // altrimenti resta una grandezza scelta chissà quando.
  function resetLook() {
    if (work) { try { localStorage.removeItem(lookKey(work.id)); } catch { /* ignora */ } }
    setOwn(false); setLook(DEF_LOOK);
    try { localStorage.setItem("rc_reader", JSON.stringify(DEF_LOOK)); } catch { /* ignora */ }
    try { localStorage.removeItem("rc_font"); } catch { /* ignora */ }
    setSize(18);
  }
  // Modalità a tutto schermo: nasconde le barre e chiede il fullscreen al browser (se lo dà)
  async function toggleImmerse() {
    const on = !immerse;
    setImmerse(on);
    try {
      if (on) await document.documentElement.requestFullscreen();
      else if (document.fullscreenElement) await document.exitFullscreen();
    } catch { /* rifiutato o non supportato: l'immersione visiva vale comunque */ }
  }

  // Dopo un cambio di capitolo: vai al punto richiesto (segnalibro, risultato di ricerca) oppure in cima
  useEffect(() => {
    if (!jump.tick) return;
    const id = requestAnimationFrame(() => {
      const el = articleRef.current;
      if (jump.find) { const m = el?.querySelector("mark"); if (m) { if (paged) setPg(pageOfEl(m)); else m.scrollIntoView({ block: "center" }); return; } }
      if (jump.off !== undefined && el) {
        // atterraggio del sync KOReader: al CARATTERE, la granularità di crengine (quel
        // carattere finisce in cima allo schermo, come era in cima alla pagina di chi ha
        // scritto il record), non alla frazione proporzionale dei pixel (i titoli e le
        // spaziature spostano il punto anche di uno schermo intero nei capitoli veri) e
        // nemmeno alla cima del PARAGRAFO: dentro un paragrafo lungo (più schermate da
        // solo) sarebbe indietro di "una pagina"
        const cp = charPoint(jump.off);
        const rc = cp ? charRectLocal(cp.pe, cp.k) : null;
        if (rc) { if (paged) setPg(pageOfRect(rc)); else window.scrollTo(0, rc.top + window.scrollY - 80); return; }
        const pe = cp ? cp.pe : elOfChar(jump.off); // carattere non misurabile: il paragrafo, come prima
        if (pe) { if (paged) setPg(pageOfEl(pe)); else window.scrollTo(0, pe.getBoundingClientRect().top + window.scrollY - 80); return; }
      }
      if (jump.y !== undefined && el) {
        if (paged) setPg(pageOfChar(jump.y));
        else window.scrollTo(0, el.offsetTop + jump.y * el.offsetHeight - 80);
        return;
      }
      // salto a un'annotazione di un altro capitolo: l'atterraggio avviene QUI, nello
      // stesso rAF del cambio capitolo (un solo proprietario del posizionamento). Prima
      // goToAnn usava un setTimeout a 160 ms: su capitoli pesanti da impaginare (font e
      // interlinea grandi = più colonne) questo rAF arrivava dopo il timeout e il suo
      // setPg(0) cancellava l'atterraggio già avvenuto.
      if (jump.ann) {
        const a = document.getElementById("ann-" + jump.ann);
        if (a) { if (paged) setPg(pageOfEl(a)); else a.scrollIntoView({ block: "center" }); return; }
      }
      if (paged) { if (landEndRef.current) { landEndRef.current = false; setPg(pageTotal() - 1); } else setPg(0); }
      else window.scrollTo(0, 0);
    });
    return () => cancelAnimationFrame(id);
  }, [jump.tick]);

  const chunks = useMemo(() => (open && work ? chunkWork(work) : []), [open, work]);
  const chapter = work?.chapters.find((c) => c.n === n);
  // I paragrafi non dipendono dall'aspetto (font, righi e spaziature stanno sul
  // contenitore): cambiarli non li ricostruisce, e trascinare l'interlinea resta
  // fluido anche sui capitoli lunghi
  // I paragrafi non dipendono dall'aspetto (font, righi e spaziature stanno sul
  // contenitore): qui si applicano solo le evidenziazioni delle annotazioni
  const parags = useMemo(() => {
    if (!chapter) return null;
    const parts = chapter.text.split(/\n+/);
    const offs: number[] = [];
    let pos = 0;
    for (const p of parts) { const at = chapter.text.indexOf(p, pos); offs.push(at); pos = at + p.length; }
    const hlAnns = visibleAnn(anns).filter((a) => a.kind === "hl" && a.chapter === n);
    return parts.map((p, i) => {
      const base = offs[i];
      const kids: ReactNode[] = [];
      let cut = 0;
      const pushPlain = (txt: string) => {
        if (!txt) return;
        if (hl) {
          txt.split(new RegExp("(" + esc(hl) + ")", "i")).forEach((x, k) => { const key = kids.length; kids.push(k % 2 ? <mark key={key} className="rounded bg-tertiary-container px-0.5 text-on-tertiary-container">{x}</mark> : x); });
        } else kids.push(txt);
      };
      for (const a of hlAnns) {
        const s = a.start - base, e = a.end - base;
        if (e <= cut || s >= p.length || s < cut) continue;
        if (s > cut) pushPlain(p.slice(cut, s));
        const key = kids.length;
        kids.push(<span key={key} id={"ann-" + a.id} onClick={(ev) => openAnn(ev, a)} className={"rc-hl rc-hl-" + a.color + (a.note ? " rc-hl-note" : "")}>{p.slice(Math.max(0, s), e)}</span>);
        cut = e;
      }
      pushPlain(p.slice(cut));
      return <p key={i}>{kids}</p>;
    });
  }, [chapter, hl, anns, n]);

  function go(next: number, to?: { y?: number; find?: boolean; ann?: string; off?: number }, fromSync?: boolean) {
    if (!work || next < 1 || next > work.chapters.length) return;
    // fromSync: il salto arriva dal dialog di KOReader Sync, che porta già dentro di sé
    // l'avviso dello Spoiler Shield (chiedere due volte lo stesso permesso confonde)
    if (!fromSync && next > maxRead + 1 && !window.confirm(t("Stai saltando avanti al capitolo {next}.\n\nLo Spoiler Shield considererà letti tutti i capitoli fino al {next}: l'AI potrà rivelarti ciò che succede fino a lì.\n\nVuoi continuare?", { next }))) return;
    const forward = next > n, wid = work.id;
    setN(next); setProgress(wid, next).then(() => { if (forward && autoMemOn()) autoUpdateMemory(wid, next - 1); });
    setMaxRead((m) => Math.max(m, next));
    if (!to?.find) setHl("");
    setJump((j) => ({ tick: j.tick + 1, ...to }));
  }
  goRef.current = go; // ogni render: la versione con lo stato fresco (niente closure stantie per chi chiama da effetti o da async)
  function resize(d: number) {
    const s = Math.min(30, Math.max(14, size + d)); setSize(s);
    try { localStorage.setItem("rc_font", String(s)); } catch { /* ignora */ }
  }

  const results = useMemo(() => {
    const q = query.trim();
    if (!work || q.length < 2) return [];
    const re = new RegExp(esc(q), "i"); const out: { n: number; title: string; snip: string }[] = [];
    for (const c of work.chapters) {
      if (c.n > maxRead) break; // si cerca solo nei capitoli letti: nessun anticipo
      const m = re.exec(c.text); if (!m) continue;
      const a = Math.max(0, m.index - 40);
      out.push({ n: c.n, title: c.title, snip: (a > 0 ? "…" : "") + c.text.slice(a, m.index + q.length + 60).replace(/\s+/g, " ") + "…" });
      if (out.length >= 40) break;
    }
    return out;
  }, [query, work, maxRead]);

  function addBookmark() {
    const el = articleRef.current; if (!work || !chapter || !el) return;
    const y = paged ? Math.min(1, (pg + 1) / Math.max(1, tp)) : Math.min(1, Math.max(0, (window.scrollY - el.offsetTop + 80) / Math.max(1, el.offsetHeight)));
    if (bms.some((b) => !b.del && b.chapter === n && Math.abs(b.y - y) < 0.01)) { setNote(t("Segnalibro già presente qui.")); return; }
    const i = Math.floor(y * chapter.text.length);
    const start = chapter.text.indexOf(" ", i); const from = start === -1 ? i : start + 1;
    const next = [...bms, newBm(n, y, chapter.text.slice(from, from + 70).replace(/\s+/g, " ").trim() || chapter.title)];
    setBms(next); saveBm(work.id, next); setNote(t("Segnalibro aggiunto."));
  }
  function removeBookmark(id: string) { if (!work) return; const next = markDeleted(bms, id); setBms(next); saveBm(work.id, next); }

  // --- Annotazioni: evidenziazioni e note sul testo ---
  function persist(list: Ann[]) { setAnns(list); if (work) saveAnn(work.id, list); }
  function lastColor(): number { try { const c = Number(localStorage.getItem("rc_ann_color")); return c >= 0 && c <= 4 ? c : 0; } catch { return 0; } }
  function addHl(color: number) {
    if (!sel || !work) return;
    persist([...anns, newHl(n, sel.start, sel.end, sel.quote, color)]);
    try { localStorage.setItem("rc_ann_color", String(color)); } catch { /* ignora */ }
    try { window.getSelection()?.removeAllRanges(); } catch { /* ignora */ }
    setSel(null); setNote(t("Evidenziazione aggiunta."));
  }
  function noteFromSel() {
    if (!sel) return;
    setEdit(newHl(n, sel.start, sel.end, sel.quote, lastColor()));
    setDraftNote("");
    setEditBox({ x: Math.min(Math.max(8, sel.x), Math.max(8, window.innerWidth - 268)), y: Math.min(sel.y + 56, Math.max(8, window.innerHeight - 260)) });
  }
  function openAnn(ev: { currentTarget: HTMLElement }, a: Ann) {
    const r = ev.currentTarget.getBoundingClientRect();
    setEdit(a); setDraftNote(a.note);
    setEditBox({ x: Math.min(Math.max(8, r.left + r.width / 2 - 130), Math.max(8, window.innerWidth - 268)), y: r.bottom > window.innerHeight - 300 ? Math.max(8, r.top - 240) : r.bottom + 8 });
    try { window.getSelection()?.removeAllRanges(); } catch { /* ignora */ }
  }
  function openChapterNote() {
    const cur = visibleAnn(anns).find((a) => a.kind === "note" && a.chapter === n);
    setEdit(cur || newNote(n, ""));
    setDraftNote(cur?.note || "");
    setEditBox({ x: Math.min(Math.max(8, window.innerWidth / 2 - 130), Math.max(8, window.innerWidth - 268)), y: 88 });
  }
  function saveChapterNote(text: string) {
    if (!work) return;
    const clean = text.trim().slice(0, 2000);
    const cur = anns.find((a) => !a.del && a.kind === "note" && a.chapter === n);
    let next: Ann[];
    if (!clean) next = cur ? markAnnDeleted(anns, cur.id) : anns;
    else if (cur) next = anns.map((a) => (a.id === cur.id ? { ...a, note: clean, ts: Date.now() } : a));
    else next = [...anns, newNote(n, clean)];
    persist(next); setEdit(null); setNote(clean ? t("Nota salvata.") : t("Annotazione eliminata."));
  }
  function confirmEdit() {
    if (!edit) return;
    if (edit.kind === "note") { saveChapterNote(draftNote); return; }
    const text = draftNote.trim().slice(0, 2000);
    const next = anns.some((x) => x.id === edit.id)
      ? anns.map((x) => (x.id === edit.id ? { ...x, note: text, color: edit.color, ts: Date.now() } : x))
      : [...anns, { ...edit, note: text }];
    persist(next); setEdit(null); setSel(null);
    try { window.getSelection()?.removeAllRanges(); } catch { /* ignora */ }
    setNote(text ? t("Nota salvata.") : t("Evidenziazione aggiunta."));
  }
  function removeAnn(id: string) { if (!work) return; persist(markAnnDeleted(anns, id)); setEdit(null); setNote(t("Annotazione eliminata.")); }
  function goToAnn(a: Ann) {
    setPanel(null);
    // la nota di capitolo sta in cima al capitolo: toccarla deve RIportare lì, anche se
    // sei già nel capitolo giusto (prima in quel caso non faceva nulla)
    if (a.kind === "note") {
      if (a.chapter !== n) go(a.chapter);
      else if (paged) setPg(0);
      else window.scrollTo(0, Math.max(0, (articleRef.current?.offsetTop ?? 0) - 80));
      return;
    }
    if (a.chapter === n) { showEl(document.getElementById("ann-" + a.id)); return; }
    // l'atterraggio lo fa l'effetto jump nel rAF: niente setTimeout che gareggia col
    // setPg(0) del cambio capitolo (su capitoli lunghi perdeva la gara)
    go(a.chapter, { ann: a.id });
  }
  async function esportaAnn() {
    if (!work) return;
    try {
      await saveFile(fileName(work.title) + "-annotazioni.md", new Blob([annotationsMarkdown(work, visibleAnn(anns))], { type: "text/markdown" }));
      setNote(t("Annotazioni esportate."));
    } catch { setNote(t("Non riesco a salvare il file.")); }
  }
  // offset di un punto della selezione dentro il suo paragrafo
  function offsetIn(p: HTMLElement, node: Node, off: number): number {
    const pre = document.createRange();
    pre.selectNodeContents(p);
    try { pre.setEnd(node, off); } catch { return 0; }
    return pre.toString().length;
  }
  // fine della selezione (mouse o tocco): se cade nel capitolo, mostra la barra dei colori
  function selEnd() {
    const s = window.getSelection();
    const art = articleRef.current;
    if (!s || s.isCollapsed || s.rangeCount === 0 || !chapter || !art || !art.contains(s.anchorNode)) { setSel(null); return; }
    const r = s.getRangeAt(0);
    const pOf = (nd: Node | null): HTMLElement | null => { let el: any = nd; while (el && el !== art) { if (el.tagName === "P") return el as HTMLElement; el = el.parentNode; } return null; };
    const pA = pOf(r.startContainer), pZ = pOf(r.endContainer);
    const cont = pA?.parentElement;
    if (!pA || !pZ || pA.parentElement !== pZ.parentElement || !cont) { setSel(null); return; }
    const parts = chapter.text.split(/\n+/);
    const offs: number[] = [];
    let pos = 0;
    for (const p of parts) { const at = chapter.text.indexOf(p, pos); offs.push(at); pos = at + p.length; }
    const idx = Array.prototype.indexOf.call(cont.children, pA);
    const idxZ = Array.prototype.indexOf.call(cont.children, pZ);
    if (idx < 0 || idxZ < 0 || idx >= offs.length || idxZ >= offs.length) { setSel(null); return; }
    const start = offs[idx] + offsetIn(pA, r.startContainer, r.startOffset);
    const end = offs[idxZ] + offsetIn(pZ, r.endContainer, r.endOffset);
    if (end - start < 2 || start < 0) { setSel(null); return; }
    const rect = r.getBoundingClientRect();
    const w = 232;
    const coarse = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
    const touchY = Math.min(rect.bottom + 12, Math.max(8, window.innerHeight - 60));
    setSel({ start, end, quote: r.toString().replace(/\s+/g, " ").trim().slice(0, 300), x: Math.min(Math.max(8, rect.left + rect.width / 2 - w / 2), Math.max(8, window.innerWidth - 8 - w)), y: coarse ? touchY : rect.top > 64 ? rect.top - 52 : rect.bottom + 10 });
  }
  // Esporta i segnalibri in Markdown: stesso salvataggio del backup (su Android apre il selettore di sistema)
  async function esportaBm() {
    if (!work) return;
    try {
      await saveFile(fileName(work.title) + "-segnalibri.md", new Blob([bookmarksMarkdown(work, visibleBm(bms))], { type: "text/markdown" }));
      setNote(t("Segnalibri esportati."));
    } catch { setNote(t("Non riesco a salvare il file.")); }
  }
  const toggle = (p: "aa" | "find" | "bm" | "ann") => { if (panel === "aa") saveLook(look); setPanel(panel === p ? null : p); setNote(""); };

  if (state === "loading") return <main><TopBar title={t("Lettore")} back="/libreria" backLabel={t("Libreria")} /><p className="mt-4 text-sm text-on-surface-variant">{t("Caricamento...")}</p></main>;
  if (state === "missing" || !work || !chapter) return (
    <main>
      <TopBar title={t("Lettore")} back="/libreria" backLabel={t("Libreria")} />
      <Empty icon="book" title={t("Libro non trovato")}><p>{t("Aprilo dalla libreria.")}</p><Link href="/libreria" className="btn btn-filled mt-6">{t("Vai alla libreria")}</Link></Empty>
    </main>
  );

  const total = work.chapters.length;
  // Avanzamento vero del libro: percentuale sui caratteri e stima del tempo che resta,
  // calibrata sulla velocità di lettura misurata dalle statistiche. Conta i capitoli
  // rimasti indietro per intero più la FRAZIONE di quello che stai leggendo: così la
  // percentuale cammina di pari passo con le pagine e non scatta a inizio capitolo.
  let charsBefore = 0, charsTotal = 0;
  for (const c of work.chapters) { charsTotal += (c.text || "").length; if (c.n < n) charsBefore += (c.text || "").length; }
  const charsRead = charsBefore + Math.min(1, Math.max(0, chapFrac)) * (chapter ? chapter.text.length : 0);
  const pct = Math.min(100, Math.round((charsRead / Math.max(1, charsTotal)) * 100));
  const rem = bookSecs >= 60 && charsRead > 0 ? Math.round(((charsTotal - charsRead) * bookSecs) / charsRead) : 0;
  const fmtDur = (s: number) => { const h = Math.floor(s / 3600); const m = Math.round((s % 3600) / 60); return h <= 0 ? m + " min" : m > 0 ? h + " h " + m + " min" : h + " h"; };
  const prog = pct + "%" + (rem > 0 ? " · " + t("ancora ≈ {dur}", { dur: fmtDur(rem) }) : "");
  const chapterNote = visibleAnn(anns).find((a) => a.kind === "note" && a.chapter === n);
  return (
    <main className={paged ? "" : open ? "pb-[28rem]" : "pb-40"}>
      {immerse ? (
        <div className="fixed right-3 top-3 z-50 flex gap-1 rounded-full bg-surface-container/90 px-1 py-1 shadow-md backdrop-blur">
          <button onClick={() => toggle("aa")} aria-label={t("Aspetto del testo")} className="icon-btn text-base font-semibold">Aa</button>
          <button onClick={toggleImmerse} aria-label={t("Esci dalla modalità a tutto schermo")} className="icon-btn"><Icon name="close" /></button>
        </div>
      ) : (
      <TopBar title={work.title} sub={t("Capitolo {n} di {total}", { n, total }) + (paged ? " · " + t("p. {x} di {y}", { x: Math.min(pg + 1, tp), y: tp }) : "") + " · " + prog} back="/libreria" backLabel={t("Libreria")}
        actions={<div className="flex basis-full flex-wrap items-center justify-center gap-1 sm:basis-auto">
          <button onClick={toggleImmerse} aria-label={t("Modalità a tutto schermo")} aria-pressed={immerse} className="icon-btn"><Icon name="eye" /></button>
          <button onClick={() => toggle("find")} aria-label={t("Cerca nel libro")} aria-expanded={panel === "find"} className="icon-btn"><Icon name="search" /></button>
          <button onClick={() => toggle("bm")} aria-label={t("Segnalibri")} aria-expanded={panel === "bm"} className="icon-btn"><Icon name="bookmark" /></button>
          <button onClick={() => toggle("ann")} aria-label={t("Annotazioni")} aria-expanded={panel === "ann"} className="icon-btn"><Icon name="list" /></button>
          <button onClick={() => toggle("aa")} aria-label={t("Aspetto del testo")} aria-expanded={panel === "aa"} className="icon-btn text-base font-semibold">Aa</button>
          <Link href={`/memoria?id=${work.id}`} aria-label={t("Memoria narrativa")} className="icon-btn"><Icon name="bulb" /></Link>
        </div>} />
      )}
      {!immerse && <div className="progress -mx-4 w-[calc(100%+2rem)] rounded-none md:-mx-8 md:w-[calc(100%+4rem)]" role="progressbar" aria-label={t("Avanzamento nel libro")} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${(charsRead / Math.max(1, charsTotal)) * 100}%` }} /></div>}

      {sel && !edit && (
        <div className="fixed z-50 flex items-center gap-1 rounded-full bg-surface-high px-2 py-1.5 shadow-[0_6px_24px_rgb(0_0_0/0.25)]" style={{ left: sel.x, top: sel.y }} role="toolbar" aria-label={t("Annotazioni")}>
          {HL_COLORS.map((c, i) => (
            <button key={i} onClick={() => addHl(i)} aria-label={t("Evidenzia") + " " + (i + 1)} className="h-8 w-8 rounded-full transition active:scale-95" style={{ background: c }} />
          ))}
          <button onClick={noteFromSel} className="ml-1 rounded-full px-3 py-1 text-sm font-semibold text-on-surface-variant hover:bg-on-surface/10">{t("Nota")}</button>
        </div>
      )}
      {edit && (
        <div className="fixed z-50 w-[260px] max-w-[92vw] rounded-3xl bg-surface-high p-4 shadow-[0_6px_28px_rgb(0_0_0/0.25)]" style={{ left: editBox?.x ?? 16, top: editBox?.y ?? 16 }} role="dialog" aria-label={t("Annotazioni")}>
          {edit.kind === "hl" && <p className="text-sm italic text-on-surface-variant">{edit.quote}</p>}
          <textarea value={draftNote} onChange={(e) => setDraftNote(e.target.value)} placeholder={t("Scrivi una nota...")} rows={edit.kind === "note" ? 5 : 3} aria-label={t("La tua nota")}
            className="mt-2 w-full rounded-2xl border-2 border-transparent bg-surface-lowest p-3 text-base text-on-surface placeholder:text-on-surface-variant/70 focus:border-primary focus:outline-none" />
          {edit.kind === "hl" && (
            <div className="mt-2 flex items-center gap-1.5" aria-label={t("Cambia colore")}>
              {HL_COLORS.map((c, i) => (
                <button key={i} onClick={() => setEdit({ ...edit, color: i })} aria-label={t("Cambia colore") + " " + (i + 1)} className={"h-7 w-7 rounded-full border-2 transition active:scale-95 " + (edit.color === i ? "border-on-surface" : "border-transparent")} style={{ background: c }} />
              ))}
            </div>
          )}
          <div className="mt-2 flex items-center justify-between gap-1">
            <button onClick={confirmEdit} className="btn btn-filled btn-sm">{t("Salva nota")}</button>
            <button onClick={() => removeAnn(edit.id)} aria-label={t("Elimina annotazione")} className="icon-btn h-10 w-10 text-error"><Icon name="trash" /></button>
            <button onClick={() => setEdit(null)} aria-label={t("Chiudi")} className="icon-btn h-10 w-10"><Icon name="close" /></button>
          </div>
        </div>
      )}
      {panel && (
        <>
          <div className="fixed inset-0 z-30 bg-black/30" onClick={() => { if (panel) toggle(panel); }} aria-hidden="true" />
          <section className="card fixed left-1/2 top-1/2 z-40 max-h-[76vh] w-[min(68ch,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 space-y-3 overflow-y-auto overscroll-contain shadow-[0_12px_48px_rgb(0_0_0/0.35)]" aria-label={panel === "aa" ? t("Aspetto del testo") : panel === "find" ? t("Cerca nel libro") : panel === "bm" ? t("Segnalibri") : t("Annotazioni")}>
          {panel === "aa" && (<>
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span className="text-sm font-bold">{t("Solo per questo libro")}</span>
              <input type="checkbox" checked={own} onChange={(e) => toggleOwn(e.target.checked)} className="h-5 w-5 shrink-0 accent-[rgb(var(--c-primary))]" />
            </label>
            {own && <p className="text-xs text-on-surface-variant">{t("Questo libro ricorda il suo aspetto; gli altri libri usano quello generale.")}</p>}
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span className="text-sm font-bold">{t("Schermo sempre attivo")}</span>
              <input type="checkbox" checked={awake} onChange={(e) => { setAwake(e.target.checked); try { localStorage.setItem("rc_awake", e.target.checked ? "1" : "0"); } catch { /* ignora */ } }} className="h-5 w-5 shrink-0 accent-[rgb(var(--c-primary))]" />
            </label>
            <div><p className="mb-2 text-sm font-bold">{t("Modalità di lettura")}</p><div className="flex flex-wrap gap-2">
              {([[false, "Scorri"], [true, "Pagine"]] as const).map(([k, l]) => <button key={String(k)} onClick={() => togglePaged(k)} aria-pressed={paged === k} className={chip(paged === k)}>{t(l)}</button>)}</div>
              <p className="mt-1 text-xs text-on-surface-variant">{t("Con Pagine giri la pagina con un tap ai bordi o con uno swipe.")}</p></div>
            <div className="flex items-center justify-between gap-2"><span className="text-sm font-bold">{t("Dimensione")}</span>
              <span className="flex items-center gap-1"><button onClick={() => resize(-2)} disabled={size <= 14} aria-label={t("Testo più piccolo")} className="icon-btn text-sm font-semibold">A−</button><span className="w-8 text-center text-sm">{size}</span><button onClick={() => resize(2)} disabled={size >= 30} aria-label={t("Testo più grande")} className="icon-btn text-lg font-semibold">A+</button></span></div>
            <div><p className="mb-2 text-sm font-bold">{t("Tema")}</p><div className="flex flex-wrap gap-2">
              {([["auto", "Come l'app"], ["light", "Chiaro"], ["sepia", "Seppia"], ["sage", "Salvia"], ["dark", "Scuro"], ["oled", "Nero OLED"]] as const).map(([k, l]) => <button key={k} onClick={() => changeLook({ theme: k })} aria-pressed={look.theme === k} className={chip(look.theme === k)}>{t(l)}</button>)}</div></div>
            <div><p className="mb-2 text-sm font-bold">{t("Carattere")}</p><div className="flex flex-wrap gap-2">
              {(["serif", "sans", "literata", "atkinson", "dyslexic"] as const).map((k) => <button key={k} onClick={() => changeLook({ font: k })} aria-pressed={look.font === k} className={chip(look.font === k)}>{t(FONTS[k].label)}</button>)}</div></div>
            <div><div className="mb-1 flex items-center justify-between"><p className="text-sm font-bold">{t("Interlinea")}</p><span className="text-sm text-on-surface-variant">{look.lh.toFixed(2)}</span></div>
              <input type="range" min={1.3} max={2.3} step={0.05} value={look.lh} onChange={(e) => setLook((cur) => ({ ...cur, lh: Number(e.target.value) }))} onPointerUp={() => saveLook(look)} onKeyUp={() => saveLook(look)} onBlur={() => saveLook(look)} aria-label={t("Interlinea")} className="w-full accent-[rgb(var(--c-primary))]" /></div>
            <div><p className="mb-2 text-sm font-bold">{t("Larghezza")}</p><div className="flex flex-wrap gap-2">
              {([["narrow", "Stretta"], ["normal", "Normale"], ["wide", "Ampia"]] as const).map(([k, l]) => <button key={k} onClick={() => changeLook({ width: k })} aria-pressed={look.width === k} className={chip(look.width === k)}>{t(l)}</button>)}</div></div>
            <div><p className="mb-2 text-sm font-bold">{t("Allineamento")}</p><div className="flex flex-wrap gap-2">
              {([[false, "Normale"], [true, "Giustificato"]] as const).map(([k, l]) => <button key={String(k)} onClick={() => changeLook({ justify: k })} aria-pressed={look.justify === k} className={chip(look.justify === k)}>{t(l)}</button>)}</div></div>
            <div><p className="mb-2 text-sm font-bold">{t("Spaziatura paragrafi")}</p><div className="flex flex-wrap gap-2">
              {([["compact", "Compatta"], ["normal", "Normale"], ["airy", "Ampia"]] as const).map(([k, l]) => <button key={k} onClick={() => changeLook({ para: k })} aria-pressed={look.para === k} className={chip(look.para === k)}>{t(l)}</button>)}</div></div>
            <div className="flex justify-end">
              <button onClick={resetLook} className="btn btn-text btn-sm">{t("Ripristina aspetto predefinito")}</button>
            </div>
            {ksyncOn() && (
              <div className="border-t border-outline-variant pt-3">
                <p className="text-sm font-bold">{t("KOReader Sync")}</p>
                {work.pmd5 ? (<>
                  <p className="mt-1 text-xs text-on-surface-variant">{t("Libro collegato: KOReader lo riconosce come lo stesso file.")}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button onClick={ksPushNow} className="btn btn-tonal btn-sm">{t("Manda posizione")}</button>
                    <button onClick={ksPullNow} className="btn btn-tonal btn-sm">{t("Prendi posizione")}</button>
                    <button onClick={() => linkInput.current?.click()} className="btn btn-text btn-sm">{t("Rigenera impronta e mappa")}</button>
                  </div>
                </>) : (<>
                  <p className="mt-1 text-xs text-on-surface-variant">{t("Questo libro è stato aggiunto prima del sync: collega una volta sola il suo file EPUB, così KOReader lo riconosce.")}</p>
                  <button onClick={() => linkInput.current?.click()} className="btn btn-tonal btn-sm mt-2">{t("Collega il file EPUB")}</button>
                </>)}
                {note && <p role="status" className="mt-2 text-sm text-on-surface-variant">{note}</p>}
                <input ref={linkInput} type="file" accept=".epub,.mobi,.azw3" className="hidden" onChange={(e) => { collegaEpub(e.target.files?.[0]); e.target.value = ""; }} />
              </div>
            )}
          </>)}
          {panel === "find" && (<>
            <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { pushSearch(query.trim()); setHist(getSearches()); } }} placeholder={t("Cerca nei capitoli letti (fino al {n})", { n: maxRead })} aria-label={t("Cerca nel libro")} className="field" autoFocus />
            {query.trim().length < 2 && hist.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2" aria-label={t("Ricerche recenti")}>
                {hist.map((h) => <button key={h} type="button" onClick={() => setQuery(h)} className="chip">{h}</button>)}
              </div>
            )}
            {query.trim().length >= 2 && results.length === 0 && <p className="text-sm text-on-surface-variant">{t("Nessun risultato nei capitoli letti.")}</p>}
            {results.length > 0 && <ul className="max-h-64 space-y-1 overflow-auto">
              {results.map((r) => (
                <li key={r.n}><button onClick={() => { setHl(query.trim()); go(r.n, { find: true }); setPanel(null); }} className="w-full rounded-2xl p-2 text-left hover:bg-on-surface/5">
                  <span className="block text-xs font-bold text-primary">{t("Cap. {n}", { n: r.n })} · {r.title.slice(0, 40)}</span>
                  <span className="block text-sm text-on-surface-variant">{r.snip}</span></button></li>))}
            </ul>}
            {hl && <button onClick={() => setHl("")} className="btn btn-text btn-sm">{t("Cancella evidenziazione")}</button>}
          </>)}
          {panel === "bm" && (<>
            <button onClick={addBookmark} className="btn btn-tonal w-full"><Icon name="bookmark" className="h-5 w-5" />{t("Aggiungi segnalibro qui")}</button>
            {visibleBm(bms).length > 0 && (
              <button onClick={esportaBm} className="btn btn-outlined btn-sm w-full"><Icon name="download" className="h-4 w-4" />{t("Esporta segnalibri")}</button>
            )}
            {note && <p role="status" className="text-sm text-on-surface-variant">{note}</p>}
            {visibleBm(bms).length === 0 ? <p className="text-sm text-on-surface-variant">{t("Nessun segnalibro. Scorri fino al punto che ti interessa e tocca “Aggiungi segnalibro qui”.")}</p> :
              <ul className="max-h-64 space-y-1 overflow-auto">
                {visibleBm(bms).map((b) => (
                  <li key={b.id} className="flex items-center gap-1">
                    <button onClick={() => { go(b.chapter, { y: b.y }); setPanel(null); }} className="min-w-0 flex-1 rounded-2xl p-2 text-left hover:bg-on-surface/5">
                      <span className="block text-xs font-bold text-primary">{t("Cap. {n}", { n: b.chapter })}</span>
                      <span className="block truncate text-sm text-on-surface-variant">{b.label}</span></button>
                    <button onClick={() => removeBookmark(b.id)} aria-label={t("Elimina segnalibro")} className="icon-btn shrink-0"><Icon name="trash" /></button>
                  </li>))}
              </ul>}
          </>)}
          {panel === "ann" && (<>
            <button onClick={openChapterNote} className="btn btn-tonal w-full"><Icon name="bulb" className="h-5 w-5" />{t("Nota su questo capitolo")}</button>
            {visibleAnn(anns).length > 0 && (
              <button onClick={esportaAnn} className="btn btn-outlined btn-sm w-full"><Icon name="download" className="h-4 w-4" />{t("Esporta annotazioni")}</button>
            )}
            {note && <p role="status" className="text-sm text-on-surface-variant">{note}</p>}
            {visibleAnn(anns).length === 0 ? <p className="text-sm text-on-surface-variant">{t("Nessuna annotazione. Seleziona una frase nel testo per evidenziarla o aggiungere una nota.")}</p> :
              <ul className="max-h-64 space-y-1 overflow-auto">
                {visibleAnn(anns).map((a) => (
                  <li key={a.id} className="flex items-center gap-1">
                    <button onClick={() => goToAnn(a)} className="min-w-0 flex-1 rounded-2xl p-2 text-left hover:bg-on-surface/5">
                      <span className="block text-xs font-bold text-primary">{t("Cap. {n}", { n: a.chapter })}</span>
                      <span className="block truncate text-sm text-on-surface-variant">{a.kind === "note" ? t("Nota del capitolo") + " \u00b7 " + a.note : a.quote + (a.note ? " \u00b7 " + a.note : "")}</span></button>
                    <button onClick={() => removeAnn(a.id)} aria-label={t("Elimina annotazione")} className="icon-btn shrink-0"><Icon name="trash" /></button>
                  </li>))}
              </ul>}
          </>)}
          </section>
        </>
      )}

      {((autoMem.running && autoMem.chapter > 0) || autoMem.error || memDone !== null) && (pillTop !== null || pillBottom !== null) && (
        <div role="status" onClick={() => { if (autoMem.error) dismissAutoMemError(); }} style={pillTop !== null ? { top: pillTop } : { bottom: pillBottom ?? 86 }} className={`fixed left-1/2 z-40 flex max-w-[min(68ch,calc(100vw-1.5rem))] -translate-x-1/2 items-center gap-2 rounded-full bg-surface-container/95 px-3 py-1 text-xs text-on-surface-variant shadow-[0_6px_28px_rgb(0_0_0/0.25)] backdrop-blur${autoMem.error ? " cursor-pointer" : ""}`}>
          {autoMem.error ? (
            <><Icon name="shield" className="h-4 w-4 shrink-0" /><span className="min-w-0 truncate">{t("Analisi automatica sospesa: {e}", { e: autoMem.error })}</span></>
          ) : autoMem.running ? (
            rateWait > 0 ? <span className="min-w-0 truncate">{t("Limite API: riprendo tra {s} s.", { s: rateWait })}</span> : <><Icon name="shield" className="h-4 w-4 shrink-0 animate-pulse" /><span className="min-w-0 truncate">{t("Analisi del capitolo {n} in corso...", { n: autoMem.chapter })}</span></>
          ) : (
            <><Icon name="shield" className="h-4 w-4 shrink-0" /><span className="min-w-0 truncate">{t("Memoria aggiornata fino al capitolo {n}.", { n: memDone ?? 0 })}</span></>
          )}
        </div>
      )}
      {n < maxRead && (
        <div className="banner mx-auto mt-4 flex max-w-[68ch] items-center justify-between gap-3 text-sm">
          <span className="flex items-center gap-2"><Icon name="shield" className="h-4 w-4 shrink-0" />{t("Stai rileggendo: l'AI conosce il libro fino al capitolo {n}.", { n: maxRead })}</span>
          <button onClick={() => go(maxRead)} className="btn btn-text btn-sm shrink-0">{t("Vai al {n}", { n: maxRead })}</button>
        </div>
      )}
      <article ref={articleRef} onMouseUp={() => setTimeout(selEnd, 50)} onTouchEnd={() => setTimeout(selEnd, 400)} onPointerDown={pgDown} onPointerUp={pgUp} onPointerCancel={() => { downRef.current = null; }} className={`mx-auto mt-8 ${THEMES[look.theme] ? "rounded-[28px] p-5" : ""} ${paged ? "overflow-hidden rc-paged-host" : ""}`} style={{ maxWidth: WIDTHS[look.width], ...(THEMES[look.theme] ? { background: THEMES[look.theme]!.bg, color: THEMES[look.theme]!.fg } : null) }}>
        {/* in modalità a pagine questo contenitore scorre in colonne (una per pagina) */}
        <div className={paged ? "rc-paged" : ""}>
        <h2 className="text-[1.9rem] font-bold leading-tight" style={{ fontFamily: FONTS[look.font].stack }}>{chapter.title}</h2>
        {chapterNote && (
          <blockquote onClick={openChapterNote} className="mt-3 cursor-pointer rounded-2xl bg-primary-container/60 p-3 text-sm italic">
            <span className="mb-1 flex items-center gap-1.5 text-xs font-bold not-italic"><Icon name="bulb" className="h-4 w-4" />{t("Nota del capitolo")}</span>
            {chapterNote.note}
          </blockquote>
        )}
        <div className={`mt-5 rc-text rc-para-${look.para} ${look.justify ? "rc-justify" : ""}`} style={{ fontFamily: FONTS[look.font].stack, fontSize: size, lineHeight: look.lh }}>
          {parags}
        </div>
        <div className="mt-10 flex flex-wrap justify-between gap-3 rc-chapnav">
          <button onClick={() => go(n - 1)} disabled={n <= 1} className="btn btn-outlined"><Icon name="prev" className="h-5 w-5" />{t("Precedente")}</button>
          <button onClick={() => go(n + 1)} disabled={n >= total} className="btn btn-filled">{t("Capitolo successivo")}<Icon name="next" className="h-5 w-5" /></button>
        </div>
        </div>
      </article>

      {!immerse && <div ref={botRef} className="fixed inset-x-0 bottom-0 z-40">
        {open && (
          <section aria-label={t("Chiedi all'AI")} className="mx-3 mb-2 max-w-3xl rounded-[32px] bg-surface-container px-4 pb-3 pt-3 shadow-[0_6px_28px_rgb(0_0_0/0.25)] md:mx-auto md:px-6">
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-outline-variant" aria-hidden />
            <div className="flex items-center justify-between">
              <h3 className="font-sans text-lg font-bold">{t("Chiedi all'AI")}</h3>
              <button onClick={() => setOpen(false)} aria-label={t("Chiudi")} className="icon-btn"><Icon name="close" /></button>
            </div>
            <Conversazione work={work} current={maxRead} chunks={chunks} maxHeight="34dvh" />
          </section>
        )}
        <div className="px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="float-bar mx-auto flex max-w-3xl items-center gap-1 px-2 py-2">
            <button onClick={() => go(n - 1)} disabled={n <= 1} aria-label={t("Capitolo precedente")} className="icon-btn"><Icon name="prev" /></button>
            <select value={n} onChange={(e) => go(Number(e.target.value))} aria-label={t("Vai al capitolo")} className="select min-w-0 flex-1 rounded-full border-transparent bg-surface-lowest/60 text-sm font-medium">
              {work.chapters.map((c) => <option key={c.n} value={c.n}>{c.n}. {c.title.slice(0, 32)}</option>)}
            </select>
            <button onClick={() => go(n + 1)} disabled={n >= total} aria-label={t("Capitolo successivo")} className="icon-btn"><Icon name="next" /></button>
            <button onClick={() => setOpen(!open)} aria-expanded={open} className="btn btn-filled ml-1 min-h-[52px] px-5"><Icon name="chat" className="h-5 w-5" /><span className="hidden sm:inline">{open ? t("Chiudi") : t("Chiedi all'AI")}</span></button>
          </div>
        </div>
      </div>}
    </main>
  );
}

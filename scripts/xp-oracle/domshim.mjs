// DOMParser per Node (jsdom): il pezzo che porta lib/kox.ts fuori dal browser.
// parseXhtml deve trovare, anche in Node, la stessa via XML-first che usa nell'app.
// L'import HA EFFETTO: installa globalThis.DOMParser appena caricato, così i runner
// (run.mjs, diagnosync.mjs) importano questo modulo PRIMA di lib/kox.ts e il
// convertitore gira col codice VERO dell'app, non con una copia.
import { JSDOM } from "jsdom";

const win = new JSDOM("<!DOCTYPE html><title>.</title>").window;
const JDP = win.DOMParser;

// Il MIME XML che questo jsdom accetta per la via XHTML varia tra versioni: si prova
// e si tiene il primo che parsa davvero (jsdom espone application/xhtml+xml o
// application/xml a seconda della versione; per XML ben formato sono equivalenti).
let xmlMime = null;
for (const mt of ["application/xhtml+xml", "application/xml", "text/xml"]) {
  try {
    const d = new JDP().parseFromString("<r/>", mt);
    if (d && d.documentElement) { xmlMime = mt; break; }
  } catch { /* si prova la prossima */ }
}
if (!xmlMime) {
  console.error("xp-oracle: nessun parser XML in questo jsdom (provati application/xhtml+xml, application/xml, text/xml).");
  process.exit(86);
}

class NodeDOMParser {
  parseFromString(src, type) {
    if (type === "text/html") return new JDP().parseFromString(src, "text/html");
    return new JDP().parseFromString(src, xmlMime); // la via XML, qualunque etichetta chieda kox
  }
}
globalThis.DOMParser = NodeDOMParser;

export const xmlMimeUsed = xmlMime;

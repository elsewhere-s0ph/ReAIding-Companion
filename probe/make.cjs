// Genera varianti di app/memoria/page.tsx, ognuna con UNA modifica,
// per isolare quale costrutto rompe il parse SWC.
const fs = require("fs");
const path = require("path");

const B = String.fromCharCode(92); // backslash
const DOT = String.fromCharCode(183); // middle dot
const AACC = String.fromCharCode(224); // a grave
const UACC = String.fromCharCode(249); // u grave
const G1 = String.fromCharCode(171); // «
const G2 = String.fromCharCode(187); // »

const src = fs.readFileSync("app/memoria/page.tsx", "utf8");
const outDir = path.join("probe", "variants");
fs.mkdirSync(outDir, { recursive: true });

function save(name, text) {
  fs.writeFileSync(path.join(outDir, name + ".tsx"), text);
}

function sub(text, anchor, repl) {
  const n = text.split(anchor).length - 1;
  if (n !== 1) {
    throw new Error("anchor count " + n + " for: " + JSON.stringify(anchor.slice(0, 60)));
  }
  return text.split(anchor).join(repl);
}

function subAll(text, anchor, repl) {
  const n = text.split(anchor).length - 1;
  if (n < 1) throw new Error("anchor count " + n + " for: " + JSON.stringify(anchor.slice(0, 60)));
  return text.split(anchor).join(repl);
}

// v00: originale (controllo: deve fallire come la CI)
save("v00-orig", src);

// v01: props con tipo funzione
save("v01-props-fntype", sub(src, "setFocus: (s: string | null) => void }) {", "setFocus: Function }) {"));

// v02: senza as const
save("v02-as-const", sub(src, "[nrm(p.nome), p] as const", "[nrm(p.nome), p]"));

// v03: senza ?. e ??
save("v03-nullish",
  sub(sub(src,
    "(byKey.get(y)?.note.length ?? 0) - (byKey.get(x)?.note.length ?? 0)", "0"),
    "byKey.get(k)?.note.length ?? 1", "1"));

// v04: senza asserzioni non-null
save("v04-non-null",
  sub(sub(src,
    "pos.get(e.a)!, B = pos.get(e.b)!;", "pos.get(e.a), B = pos.get(e.b);"),
    "pos.get(k)!;", "pos.get(k);"));

// v05: \u00b7 letterale nel testo JSX
save("v05-jsx-text-backslash",
  sub(src, " " + B + "u00b7 <span className=\"font-medium\">", " " + DOT + " <span className=\"font-medium\">"));

// v06: escape \u nelle stringhe e nei commenti
save("v06-str-escapes",
  subAll(
    subAll(
      subAll(src, "\"Ostilit" + B + "u00e0\"", "\"Ostilit" + AACC + "\""),
      "join(\" " + B + "u00b7 \")", "join(\" " + DOT + " \")"),
    "pi" + B + "u00f9", "pi" + UACC));

// v07: virgolette escaped nelle stringhe t()
save("v07-escaped-quotes",
  subAll(src, B + "\"Aggiorna memoria" + B + "\"", G1 + "Aggiorna memoria" + G2));

// v08: ternario con minore
save("v08-lt-ternary",
  sub(src, "const k = a < b ? a + \"|\" + b : b + \"|\" + a;", "const k = a + \"|\" + b;"));

// v09: attributo viewBox come espressione
save("v09-viewbox-expr",
  sub(src, "viewBox={\"0 0 \" + W + \" \" + H}", "viewBox=\"0 0 640 470\""));

// v10: regex delle categorie
save("v10-cats-regex",
  sub(sub(sub(sub(src,
    "re: /amor|innamor|fidanz|mogli|marit|coppia|baci|passio|frequent|sposa/i", "re: /amor/i"),
    "re: /fratel|sorell|madre|padre|figli|nonn|zi[oa]|cugin|famig|genitor|matrig|patrig/i", "re: /fam/i"),
    "re: /amic|alleat|compagn|conoscent|sosten|consigli|collegh/i", "re: /amic/i"),
    "re: /nemic|rival|inimic|antagon|sospett|tradiment|guerra|odi[oa]/i", "re: /nemici/i"));

// v11: riga nrm con le sue regex
save("v11-nrm-regex",
  sub(src,
    "const nrm = (s: string) => s.toLowerCase().normalize(\"NFD\").replace(/[" + B + "u0300-" + B + "u036f]/g, \"\").replace(/[^a-z0-9 ]/g, \"\").trim();",
    "const nrm = (s: string) => s.toLowerCase();"));

// v12: return del componente ridotto al minimo (il problema e' nel return?)
const startMark = "  return (\n    <div className=\"mt-2\">\n      <svg";
const endMark = "\n}\n\nfunction Libro(";
const s12 = src.indexOf(startMark);
if (s12 < 0) throw new Error("v12 start not found");
const e12 = src.indexOf(endMark, s12);
if (e12 < 0) throw new Error("v12 end not found");
save("v12-min-return",
  src.slice(0, s12) +
  "  return (\n    <div className=\"mt-2\">\n      <svg viewBox=\"0 0 640 470\" className=\"mx-auto mt-2 w-full\" role=\"img\" aria-label={t(\"Grafo dei personaggi\")}>\n        <text x=\"10\" y=\"20\" fontSize={12}>{edges.length}</text>\n      </svg>\n    </div>\n  );" +
  src.slice(e12));

// v13: componente Storia ridotto al minimo (il problema e' nel componente?)
const s13 = src.indexOf("function Storia(");
if (s13 < 0) throw new Error("v13 start not found");
const e13 = src.indexOf(endMark, s13);
if (e13 < 0) throw new Error("v13 end not found");
save("v13-min-component",
  src.slice(0, s13) +
  "function Storia(p) {\n  return (\n    <div className=\"mt-2\">\n      <svg viewBox=\"0 0 640 470\" className=\"mx-auto mt-2 w-full\" role=\"img\" aria-label={t(\"Grafo dei personaggi\")}>\n        <text x=\"10\" y=\"20\" fontSize={12}>{p.card.relazioni.length}</text>\n      </svg>\n    </div>\n  );" +
  src.slice(e13));

console.log("varianti generate in probe/variants");

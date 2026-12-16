// Round 2: bisect DENTRO il return di Storia (v12 ha dimostrato che il minimo
// returnparsa; il colpevole e' tra le righe 116-165).
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync("app/memoria/page.tsx", "utf8");
const outDir = path.join("probe", "variants");
fs.mkdirSync(outDir, { recursive: true });

function save(name, text) {
  fs.writeFileSync(path.join(outDir, name + ".tsx"), text);
}

function sub(text, anchor, repl) {
  const n = text.split(anchor).length - 1;
  if (n !== 1) throw new Error("anchor count " + n + " for: " + JSON.stringify(anchor.slice(0, 60)));
  return text.split(anchor).join(repl);
}

function cutBlock(text, startMark, endMarkAfter, includeEnd) {
  const s = text.indexOf(startMark);
  if (s < 0) throw new Error("start non trovato: " + JSON.stringify(startMark.slice(0, 50)));
  const e = text.indexOf(endMarkAfter, s);
  if (e < 0) throw new Error("end non trovato: " + JSON.stringify(endMarkAfter.slice(0, 50)));
  return { s, e: includeEnd ? e + endMarkAfter.length : e };
}

// w00: originale (controllo, deve fallire)
save("w00-orig", src);

// w01: togli SOLO il ternario con JSX dentro container (riga 147)
save("w01-no-jsx-ternary",
  sub(src,
    "{it ? <span className=\"ml-1 text-xs font-normal text-on-surface-variant\">{t(\"dal cap. {n}\", { n: it.first })}</span> : null}",
    ""));

// w02: come w01 ma con parentesi attorno allo span
save("w02-jsx-ternary-parens",
  sub(src,
    "{it ? <span className=\"ml-1 text-xs font-normal text-on-surface-variant\">{t(\"dal cap. {n}\", { n: it.first })}</span> : null}",
    "{it ? (<span className=\"ml-1 text-xs font-normal text-on-surface-variant\">{t(\"dal cap. {n}\", { n: it.first })}</span>) : null}"));

// w03: togli il blocco edges.map (righe 118-128)
{
  const { s, e } = cutBlock(src, "        {edges.map((e, i) => {", "        })}\n", true);
  save("w03-no-edges-map", src.slice(0, s) + src.slice(e));
}

// w04: togli il blocco nodes.map (righe 129-139)
{
  const { s, e } = cutBlock(src, "        {nodes.map((k) => {", "        })}\n", true);
  save("w04-no-nodes-map", src.slice(0, s) + src.slice(e));
}

// w05: togli la riga legend.map (riga 142)
save("w05-no-legend",
  sub(src,
    "        {legend.map((l) => (<span key={l.label} className=\"flex items-center gap-1\"><span className=\"inline-block h-2.5 w-2.5 rounded-full\" style={{ background: l.color }} />{t(l.label)}</span>))}\n",
    ""));

// w06: togli tutta la card del focus (righe 144-164), tengo svg e legenda
{
  const { s, e } = cutBlock(src, "      {focus && (\n", "    </div>\n  );");
  save("w06-no-focus-card", src.slice(0, s) + src.slice(e));
}

// w07: togli SOLO il container con parentesi iniziale (riga 136, testo dei nodi)
save("w07-no-paren-container",
  sub(src, "{(raws.get(k) || k).slice(0, 16)}", "{raws.get(k) || k}"));

// w08: togli il blocco rels con fragment (righe 155-162)
{
  const { s, e } = cutBlock(src, "          {rels.length > 0 && (\n", "        </div>\n      )}");
  save("w08-no-rels-fragment", src.slice(0, s) + src.slice(e));
}

console.log("varianti round 2 generate in probe/variants");

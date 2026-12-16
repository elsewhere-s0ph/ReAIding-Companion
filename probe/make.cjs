// Round 4: valida i DUE fix prima di toccare main
const fs = require("fs");
const path = require("path");
const B = String.fromCharCode(92);
const outDir = path.join("probe", "variants");
fs.mkdirSync(outDir, { recursive: true });
function save(n, t) { fs.writeFileSync(path.join(outDir, n + ".tsx"), t); }
function sub(text, a, r) {
  const n = text.split(a).length - 1;
  if (n !== 1) throw new Error("anchor " + n + " per " + JSON.stringify(a.slice(0, 60)));
  return text.split(a).join(r);
}

const mem = fs.readFileSync("app/memoria/page.tsx", "utf8");
save("y01-memoria-fixed",
  sub(mem,
    "<span className=\"font-medium\">{r.tipo}</span></li>}",
    "<span className=\"font-medium\">{r.tipo}</span></li>)}"));

const ien = fs.readFileSync("lib/i18n-en.ts", "utf8");
save("y02-i18n-current", ien);
save("y03-i18n-fixed",
  sub(ien, "tap \"Save and test\".", "tap " + B + "\"Save and test" + B + "\"."));

console.log("round 4 generata");

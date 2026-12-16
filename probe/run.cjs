// Fa il parse di ogni variante con lo SWC che Next usa davvero
// (next/dist/build/swc, lo stesso binario di next build) e scrive probe-results.json.
const fs = require("fs");
const path = require("path");

let swc = null;
let swcFrom = "none";
try {
  swc = require("next/dist/build/swc");
  swcFrom = "next/dist/build/swc";
} catch (e) {
  try {
    swc = require("@swc/core");
    swcFrom = "@swc/core";
  } catch (e2) {
    swc = null;
  }
}

const opts = {
  filename: "page.tsx",
  jsc: { parser: { syntax: "typescript", tsx: true }, target: "esnext" },
  swcrc: false,
  isModule: true,
  sourceMaps: false,
};

function parseOne(name) {
  const code = fs.readFileSync(path.join("probe", "variants", name), "utf8");
  return swc
    .transform(code, opts)
    .then(() => "OK")
    .catch((e) => String((e && e.message) || e).slice(0, 400));
}

async function main() {
  const dir = path.join("probe", "variants");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".tsx")).sort();
  const results = {};
  if (!swc) {
    fs.writeFileSync("probe-results.json", JSON.stringify({ swcFrom, results: { error: "nessun swc disponibile" } }, null, 2));
    console.log("nessun swc disponibile");
    return;
  }
  for (const f of files) {
    results[f] = await parseOne(f);
    console.log(f + " -> " + (results[f] === "OK" ? "OK" : "FAIL"));
  }
  fs.writeFileSync("probe-results.json", JSON.stringify({ swcFrom, results }, null, 2));
  console.log("scritto probe-results.json");
}

main().catch((e) => {
  fs.writeFileSync("probe-results.json", JSON.stringify({ swcFrom, fatal: String((e && e.message) || e) }, null, 2));
  console.error(e);
});

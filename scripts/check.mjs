#!/usr/bin/env node
// Controlli strutturali di reAIding companion (Next.js static export), da eseguire
// DOPO npm run build (verifica anche out/). Zero dipendenze. Exit 1 se c'è almeno un FAIL.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const SITE = "https://reaiding-companion.pages.dev";
let okCount = 0, failCount = 0;
function ok(m) { okCount++; console.log("OK   " + m); }
function fail(m) { failCount++; console.log("FAIL " + m); }
function check(cond, m) { cond ? ok(m) : fail(m); }
const read = p => (existsSync(p) ? readFileSync(p, "utf8") : "");

// 1. File sorgente
for (const f of ["package.json", "next.config.mjs", "public/manifest.webmanifest", "public/sw.js", "public/_headers", "app/layout.tsx"])
  check(existsSync(f), "sorgente presente: " + f);

// 2. package.json
let pkg = {};
try { pkg = JSON.parse(read("package.json")); check(true, "package.json parseabile"); }
catch { check(false, "package.json non parseabile"); }
check(/^\d+\.\d+\.\d+$/.test(pkg.version || ""), "versione semver: " + (pkg.version || "?"));
check(pkg.type === "module", 'package.json: type "module"');
check(typeof pkg.scripts?.build === "string", "package.json: scripts.build presente");
check(!!pkg.dependencies?.["@capacitor/core"] && !!pkg.dependencies?.["@capacitor/android"], "dipendenze Capacitor presenti");
check(!!pkg.devDependencies?.["@capacitor/cli"], "@capacitor/cli in devDependencies");

// 3. manifest
let man = {};
try { man = JSON.parse(read("public/manifest.webmanifest")); check(true, "manifest parseabile"); }
catch { check(false, "manifest non parseabile"); }
check(!!man.name && !!man.short_name, "manifest: name e short_name");
check((man.id || "") === "./", "manifest: id permanente (./)");
check(man.display === "standalone", "manifest: display standalone");
check(!!man.start_url, "manifest: start_url presente");
for (const i of man.icons || []) check(existsSync(join("public", i.src)), "icona manifest esiste: " + i.src);
for (const s of man.screenshots || []) check(existsSync(join("public", s.src)), "screenshot esiste: " + s.src);
for (const sc of man.shortcuts || []) check(existsSync(join("public", sc.icons?.[0]?.src || "icon-192.png")), "icona shortcut esiste: " + (sc.short_name || sc.name));

// 4. Service worker
const sw = read("public/sw.js");
check(/const CACHE = "rc-v\d+"/.test(sw), "sw: cache versionata");
check(sw.includes("SKIP_WAITING"), "sw: SKIP_WAITING (aggiornamento manuale)");
check(sw.includes('startsWith("rc-")'), "sw: pulizia cache vecchie in activate");
check(sw.includes("manifest.webmanifest") && sw.includes("icon-192.png"), "sw: shell di base pre-salvata");

// 5. Header di sicurezza
const h = read("public/_headers");
for (const d of ["Strict-Transport-Security", "X-Content-Type-Options", "Referrer-Policy", "Content-Security-Policy"])
  check(h.includes(d), "_headers: " + d);
check(h.includes("/_next/static/*") && h.includes("immutable"), "_headers: cache immutable per _next/static");

// 6. Build (out/)
check(existsSync("out/index.html"), "build out/: index.html");
check(existsSync("out/sw.js"), "build out/: sw.js");
check(existsSync("out/manifest.webmanifest"), "build out/: manifest.webmanifest");
check(existsSync("out/icon-512.png") && existsSync("out/icon-maskable-512.png"), "build out/: icone presenti");
const outHtml = read("out/index.html");
check(outHtml.includes("manifest.webmanifest"), "home buildata: link al manifest");
check(/<html lang="it"/.test(outHtml), "home buildata: lang it");
check(/noindex/i.test(outHtml), "home buildata: noindex (l'app non va indicizzata)");
const refs = [...new Set([...outHtml.matchAll(/\/_next\/static\/[A-Za-z0-9_\-.\/]+\.(?:js|css)/g)].map(m => m[0]))];
let missing = 0;
for (const rf of refs) if (!existsSync(join("out", rf))) missing++;
check(refs.length > 0 && missing === 0, "asset _next referenziati dalla home tutti presenti (" + refs.length + ")");

console.log("\n" + SITE);
console.log(okCount + " OK, " + failCount + " FAIL");
process.exit(failCount ? 1 : 0);

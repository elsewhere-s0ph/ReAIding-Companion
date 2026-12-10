// Icone launcher adaptive per ReAIding Companion (richiede sharp, in devDependencies).
// Sorgenti nella root della PWA (ReAIding Companion non usa public/):
//   icon-maskable-512.png  — icona chiara (giorno, safe-area maskable)
//   icon-512.png           — icona scura (notte, usata per il colore night)
//
// Schema IDENTICO al template Capacitor / @capacitorassets (provato su ogni
// dispositivo):
//   background = @color/ic_launcher_background (values + values-night)
//   foreground = @mipmap/ic_launcher_foreground (PNG per densità, opera all 82%)
//   legacy     = mipmap-*/ic_launcher.png + ic_launcher_round.png (opera intera)
// La versione precedente (layer bitmap in drawable-* e drawable-night-* +
// <monochrome>) ha prodotto icona BIANCA su Pixel 9 Pro XL nella v2.1.0:
// quei layer non sono più generati e i file vecchi vengono rimossi.
import sharp from "sharp";
import { mkdirSync, existsSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const LIGHT_SRC = "public/icon-maskable-512.png";
const DARK_SRC = "public/icon-512.png";
const RES = "android/app/src/main/res";
const FG_SCALE = 0.82; // come il ritaglio maskable della PWA (~80% dell opera nel launcher)
const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };

let light = existsSync(LIGHT_SRC) ? LIGHT_SRC : DARK_SRC;
let dark = existsSync(DARK_SRC) ? DARK_SRC : light;
if (!existsSync(light)) {
  console.error("::error::nessuna sorgente icona trovata (icon-maskable-512.png / icon-512.png)");
  process.exit(1);
}

const LEGACY = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
const DENSITIES = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };

// Pulizia dei layer bitmap delle generazioni precedenti: se restano in res/,
// aapt2 li compila ma nessun XML li usa.
for (const [d] of Object.entries(DENSITIES)) {
  for (const dir of ["drawable-" + d, "drawable-night-" + d]) {
    for (const f of ["ic_launcher_background.png", "ic_launcher_foreground.png", "ic_launcher_monochrome.png"]) {
      rmSync(join(RES, dir, f), { force: true });
    }
  }
  rmSync(join(RES, "drawable-night-" + d), { force: true, recursive: true });
}

function circleMask(s) {
  return Buffer.from(
    `<svg width="${s}" height="${s}" xmlns="http://www.w3.org/2000/svg">` +
    `<circle cx="${s / 2}" cy="${s / 2}" r="${s / 2}" fill="#ffffff"/></svg>`
  );
}

// Colore del bordo dell opera (striscia a metà del lato sinistro): diventa il
// colore di background del layer adaptive, così l opera rimpicciolita non mostra cornice.
async function edgeColor(src) {
  try {
    const meta = await sharp(src).metadata();
    const W = meta.width || 512, H = meta.height || 512;
    const w = Math.max(4, Math.round(W * 0.06));
    const h = Math.max(4, Math.round(H * 0.06));
    const st = await sharp(src)
      .extract({ left: 0, top: Math.round((H - h) / 2), width: w, height: h })
      .stats();
    return { r: st.dominant.r, g: st.dominant.g, b: st.dominant.b };
  } catch {
    return { r: 245, g: 242, b: 235 };
  }
}

const hex = (c) => "#" + [c.r, c.g, c.b]
  .map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0"))
  .join("");

// Opera ridotta e centrata sul layer, con bordo trasparente.
// Self-check: un foreground tutto trasparente produce l icona bianca del bug v2.1.0,
// quindi la build deve fallire invece di spedire un icona rotta.
async function foregroundPng(src, s, file) {
  const fg = Math.round(s * FG_SCALE);
  const pad = Math.max(0, Math.floor((s - fg) / 2));
  const rest = s - fg - pad;
  await sharp(src).resize(fg, fg, { fit: "contain", background: TRANSPARENT })
    .extend({ top: pad, bottom: rest, left: pad, right: rest, background: TRANSPARENT })
    .png().toFile(file);
  const st = await sharp(file).stats();
  const alpha = st.channels[3];
  if (!alpha || alpha.mean <= 0.5) {
    throw new Error("::error::foreground vuoto/trasparente: " + file);
  }
}

// Legacy: launcher Android < 8 (opera intera, full-bleed: qui il mask non taglia)
for (const [d, s] of Object.entries(LEGACY)) {
  const dir = join(RES, "mipmap-" + d);
  mkdirSync(dir, { recursive: true });
  await sharp(light).resize(s, s, { fit: "cover" }).png().toFile(join(dir, "ic_launcher.png"));
  await sharp(light).resize(s, s, { fit: "cover" })
    .composite([{ input: circleMask(s), blend: "dest-in" }]).png()
    .toFile(join(dir, "ic_launcher_round.png"));
}

// Adaptive: colore di background (giorno/notte) + foreground in mipmap
const LIGHT_BG = await edgeColor(light);
const DARK_BG = await edgeColor(dark);
mkdirSync(join(RES, "values"), { recursive: true });
writeFileSync(join(RES, "values", "ic_launcher_background.xml"),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${hex(LIGHT_BG)}</color>\n</resources>\n`);
mkdirSync(join(RES, "values-night"), { recursive: true });
writeFileSync(join(RES, "values-night", "ic_launcher_background.xml"),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${hex(DARK_BG)}</color>\n</resources>\n`);
for (const [d, s] of Object.entries(DENSITIES)) {
  const dir = join(RES, "mipmap-" + d);
  mkdirSync(dir, { recursive: true });
  await foregroundPng(light, s, join(dir, "ic_launcher_foreground.png"));
}

// XML adaptive-icon: struttura identica a quella del template Capacitor.
// Niente <monochrome>: era l elemento non standard e con esso l icona
// risultava bianca su Pixel; si potrà riaggiungere in seguito con un vector.
const ADAPTIVE_XML =
  `<?xml version="1.0" encoding="utf-8"?>\n` +
  `<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n` +
  `    <background android:drawable="@color/ic_launcher_background"/>\n` +
  `    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n` +
  `</adaptive-icon>\n`;

const anydpi = join(RES, "mipmap-anydpi-v26");
mkdirSync(anydpi, { recursive: true });
writeFileSync(join(anydpi, "ic_launcher.xml"), ADAPTIVE_XML);
writeFileSync(join(anydpi, "ic_launcher_round.xml"), ADAPTIVE_XML);

console.log("Icone launcher generate in " + RES + " (bg " + hex(LIGHT_BG) + " / " + hex(DARK_BG) + ", foreground " + FG_SCALE + ")");

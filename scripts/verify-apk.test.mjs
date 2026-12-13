// Test di regressione del gate verify-apk.mjs (node --test).
// Costruisce APK-fixture in memoria: ZIP writer minimale (entry stored, CRC a
// zero: il gate non lo verifica, ma i campi devono rispettare il layout
// standard a offset fissi) con AndroidManifest.xml come testo piano (il gate
// lo legge via rawStrings quando non è AXML binario).
// Il gate risolve il percorso con join(cwd, argv[2]): si lancia con cwd = cartella
// fixture e nome file RELATIVO.
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const GATE = join(process.cwd(), "scripts", "verify-apk.mjs");

function u16(v) { const b = Buffer.alloc(2); b.writeUInt16LE(v); return b; }
function u32(v) { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; }

function zipStore(files) {
  const locals = [], centrals = [];
  let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name);
    const local = Buffer.concat([
      u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0),
      u32(0), // CRC32 a zero: campo obbligatorio nel layout standard (offset 14)
      u32(f.data.length), u32(f.data.length), u16(name.length), u16(0),
      name, f.data
    ]);
    locals.push(local);
    const central = Buffer.concat([
      u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0),
      u32(0), // CRC32 a zero: campo obbligatorio nel layout standard (offset 16)
      u32(f.data.length), u32(f.data.length), u16(name.length),
      u16(0), u16(0), u16(0), u16(0), u32(0), u32(off),
      name
    ]);
    centrals.push(central);
    off += local.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.concat([
    u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length),
    u32(cd.length), u32(off), u16(0)
  ]);
  return Buffer.concat([...locals, cd, eocd]);
}

const MANIFEST_OK = Buffer.from(`<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="studio.littleelsewhere.reaidingcompanion">
  <application android:label="ReAIding Companion">
    <activity android:name="MainActivity" android:exported="true">
      <intent-filter>
        <action android:name="android.intent.action.MAIN"/>
        <category android:name="android.intent.category.LAUNCHER"/>
      </intent-filter>
      <intent-filter>
        <action android:name="android.intent.action.VIEW"/>
        <category android:name="android.intent.category.DEFAULT"/>
        <data android:mimeType="application/epub+zip"/>
      </intent-filter>
      <intent-filter>
        <action android:name="android.intent.action.SEND"/>
        <action android:name="android.intent.action.SEND_MULTIPLE"/>
        <category android:name="android.intent.category.DEFAULT"/>
        <data android:mimeType="application/epub+zip"/>
      </intent-filter>
    </activity>
  </application>
</manifest>`);

const MANIFEST_NO_INTENT = Buffer.from(`<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="studio.littleelsewhere.reaidingcompanion">
  <application android:label="ReAIding Companion">
    <activity android:name="MainActivity" android:exported="true">
      <intent-filter>
        <action android:name="android.intent.action.MAIN"/>
        <category android:name="android.intent.category.LAUNCHER"/>
      </intent-filter>
    </activity>
  </application>
</manifest>`);

const MANIFEST_BAD_MIME = Buffer.from(MANIFEST_OK.toString().replaceAll("application/epub+zip", ".epub"));

const MANIFEST_TWA = Buffer.from(MANIFEST_OK.toString().replace(
  "</application>",
  '  <meta-data android:name="METADATA_SHARE_TARGET" android:resource="@xml/share_target"/>\n  </application>'
));

const BRIDGE = Buffer.from("// native bridge");
const INDEX = Buffer.from("<html></html>");
const KEY = Buffer.from("keystore fake");

function runGate(files) {
  const dir = mkdtempSync(join(tmpdir(), "apkgate-"));
  writeFileSync(join(dir, "test.apk"), zipStore(files));
  const r = spawnSync(process.execPath, [GATE, "test.apk"], { cwd: dir, encoding: "utf8" });
  rmSync(dir, { recursive: true, force: true });
  return r;
}

const capacitorApk = [
  { name: "AndroidManifest.xml", data: MANIFEST_OK },
  { name: "assets/native-bridge.js", data: BRIDGE },
  { name: "assets/public/index.html", data: INDEX }
];

test("APK Capacitor valido: il gate accetta", () => {
  const r = runGate(capacitorApk);
  if (r.status !== 0) console.error(r.stdout + r.stderr);
  if (r.status !== 0) throw new Error("gate doveva accettare l'APK Capacitor");
});

test("APK TWA valido: il gate accetta", () => {
  const r = runGate([
    { name: "AndroidManifest.xml", data: MANIFEST_TWA },
    { name: "classes.dex", data: Buffer.from("dex") }
  ]);
  if (r.status !== 0) console.error(r.stdout + r.stderr);
  if (r.status !== 0) throw new Error("gate doveva accettare l'APK TWA");
});

test("APK senza intent di consegna: il gate blocca", () => {
  const r = runGate([
    { name: "AndroidManifest.xml", data: MANIFEST_NO_INTENT },
    { name: "assets/native-bridge.js", data: BRIDGE }
  ]);
  if (r.status === 0) throw new Error("gate doveva bloccare un APK senza intent VIEW/SEND");
});

test("MIME con estensione (.epub): il gate blocca", () => {
  const r = runGate([
    { name: "AndroidManifest.xml", data: MANIFEST_BAD_MIME },
    { name: "assets/native-bridge.js", data: BRIDGE }
  ]);
  if (r.status === 0) throw new Error("gate doveva bloccare un MIME malformato");
});

test("chiave privata dentro l'APK: il gate blocca", () => {
  const r = runGate([...capacitorApk, { name: "META-INF/release.keystore", data: KEY }]);
  if (r.status === 0) throw new Error("gate doveva bloccare un APK con chiavi private");
});

test("AAB travestito da APK: il gate blocca", () => {
  const r = runGate([...capacitorApk, { name: "BundleConfig.pb", data: Buffer.from("pb") }]);
  if (r.status === 0) throw new Error("gate doveva bloccare un AAB travestito");
});

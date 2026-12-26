<div align="center">

<img src="public/icon-512.png" alt="reAIding companion" width="120" />

# reAIding companion

**An AI reading companion that never spoils.**
It only sees the text you have already read.

[Live app](https://reaiding-companion.pages.dev) · [Landing page](https://reaiding-home.pages.dev/) · [Releases](../../releases) · [Issues](../../issues)

[English](#english) · [Italiano](#italiano)

</div>

---

# English

## Overview

reAIding companion is a mobile-first, installable web app (PWA) for readers. Import your own DRM-free books (EPUB, MOBI), read them in the built-in reader and ask questions about the story. The **Spoiler Shield** guarantees the AI never receives text beyond the chapter you have reached.

There is no backend: the app is a static site, your library lives in your browser, and AI runs either with your own API key or fully on your device.

## Features

- **Spoiler Shield**: retrieval is filtered by chapter *before* anything reaches the model.
- **Local-first library**: EPUB and MOBI import, covers, reading position and bookmarks, stored in IndexedDB.
- **KOReader Sync** *(new in 2.0)*: keep your place across devices: sync with KOReader, CrossInk, CrossPoint or any kosync-compatible client through any kosync server (the suggested one or your own). Positions are exchanged with character-level precision, and a sync never lands you beyond what you have read.
- **Built-in reader**: themes and font settings, search within the chapters you have read, bookmarks.
- **Bring your own AI (BYOK)**: Anthropic, OpenAI, Google Gemini, Groq, or any OpenAI-compatible endpoint (custom base URL). Keys stay on your device.
- **Backup providers** (optional): put several providers in order; the app moves to the next one **only** when the previous one has used up its daily quota. Paid providers need an explicit confirmation.
- **On-device AI**: run a small model in the browser with WebGPU (WebLLM), no key and no network after download.
- **Chat with history** and a **story memory** (characters, places, objects, mysteries, events) with a **short summary for every chapter**, so the AI can answer questions about the whole story read so far.
- **Automatic memory** (optional, off by default): updates the memory in the background as you finish chapters.
- **Italian and English** UI (or *Auto*, following your phone); the AI answers in the language of your question.
- **Light, dark or automatic theme**, a **settings backup** file (it never contains API keys) and an **update check** for the installed app.
- **Offline and installable**: service worker with precache and a user-controlled update prompt.
- **File backup and restore** (JSON). Google Drive sync is implemented but currently disabled (*coming soon*).
- Free, no ads, no account.

## How the Spoiler Shield works

1. On import, each book is split into chapters and then into overlapping passages.
2. Passages are indexed locally: BM25 plus multilingual embeddings (`multilingual-e5-small`), merged with Reciprocal Rank Fusion.
3. The reader's position (`maxRead`) is stored per book, separately from the chapter currently open.
4. A single filter, `applyShield`, drops every passage after `maxRead` before prompt construction. `buildAsk` throws if it ever receives content beyond the current chapter.
5. Only the filtered passages, your question, your own notes and the summaries of chapters up to `maxRead` are sent to the model. `buildAsk` throws if a summary belongs to a chapter you have not reached.

## How KOReader Sync works

1. The book identity is KOReader's own partial MD5: the same EPUB opened in reAIding and in KOReader (or any compatible client) is recognized as one book, wherever the file comes from.
2. Positions are exchanged as crengine XPointers, resolved on the same XML tree: landing is exact to the first visible character, in both directions.
3. The progress percentage is the character fraction of the whole book, the same model the other clients use, so positions and percentages sort the same way across apps.
4. The sync server stores only user, book hash, progress, device name and timestamp. The repo ships an optional kosync server (Cloudflare Worker in `worker/`) if you want your own.

## Supported AI

| Mode | Providers / models | Notes |
|---|---|---|
| Cloud (BYOK) | Anthropic, OpenAI, Google Gemini, Groq, OpenAI-compatible | You enter your own key; browser CORS support depends on the provider |
| On-device | Llama 3.2 1B, Qwen3 1.7B, Llama 3.2 3B, Qwen3 4B (via WebLLM) | Needs WebGPU and enough memory; one-time download |

Free provider plans have per-minute and per-day request limits. When the per-minute limit is hit, the app shows a countdown and resumes by itself; if the daily quota is used up it moves to your next backup provider, or stops with a clear message, and everything already analysed stays saved.

## Privacy

- Books, chats, notes and settings are stored locally (IndexedDB / localStorage).
- There is no analytics and no server of ours. Requests go straight from your browser to the AI provider you choose.
- Your API key is never uploaded, never synced and never included in backups (including the settings backup file).
- If you set up backup providers, the passages sent with your questions can reach them too, but only after the previous provider has used up its daily quota.
- The optional Google script is loaded only if you use Drive sync.
- See the in-app Privacy and Terms pages. Use it only with books you have the right to read and use; DRM is not removed.

## Install

- **Browser**: open https://reaiding-companion.pages.dev and use "Install" / "Add to Home screen".
- **Android APK**: download the latest `.apk` from [Releases](../../releases). Android may show a Play Protect warning because the app is not on the Play Store.

## Tech stack

Next.js 14 (static export) · React 18 · TypeScript · Tailwind CSS · Material 3 Expressive design · `idb-keyval` · `jszip` · `@lingo-reader/mobi-parser` · `@mlc-ai/web-llm` · `@xenova/transformers` · hand-written service worker.

## Development

Requirements: Node.js 20+.

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # static site in ./out
```

To serve under a sub-path (for example GitHub Pages), set the base path at build time:

```bash
NEXT_PUBLIC_BASE_PATH=/ReAIding-Companion npm run build
```

### Project structure

```
app/        Pages and UI (Next.js App Router, one folder per screen)
lib/        Logic: parsing, RAG and Spoiler Shield, AI providers, local models,
            sync/backup, i18n (lib/i18n.ts, lib/i18n-en.ts), legal info (lib/legal.ts)
public/     Manifest, icons, screenshots, service worker (sw.js), _headers
worker/     Optional kosync server (Cloudflare Worker): register, auth, get/set progress
```

Notes:
- UI strings are written in Italian and translated through `lib/i18n-en.ts` (keyed by the Italian text).
- `lib/legal.ts` holds publisher, contact, public links, the `DRIVE_SYNC_ENABLED` switch and the `APP_VERSION` shown in the app (read from `package.json`, updated by every release).
- Google Drive sync uses the `drive.appdata` scope only (a hidden app folder); it needs an OAuth client ID set in `lib/googleConfig.ts`.

## Deployment

The site is a plain static export (`out/`). It is deployed on **Cloudflare Pages** (build command `npm run build`, output directory `out`). `public/_headers` sets security and cache headers. A GitHub Pages workflow is also included in `.github/workflows/`.

The optional kosync server (Cloudflare Worker) lives in `worker/`: deploy it with `wrangler deploy` to run your own sync server instead of the suggested one.

## Roadmap

- Google Drive sync (waiting for Google app verification and a custom domain).
- More interface languages.
- Further quality work on answers and on-device models.

## Contributing

Bug reports and ideas are welcome in [Issues](../../issues). Please include your device, browser and the AI mode you were using. The in-app "Report a problem" button opens a pre-filled issue.

## License

[MIT](LICENSE) © 2026 s0ph

A project by [Little Elsewhere](https://littlelsewhere.pages.dev/) · [Support on Ko-fi](https://ko-fi.com/littlelsewhere)

---

# Italiano

## Panoramica

reAIding companion è una web app (PWA) installabile, pensata prima di tutto per il telefono. Importa i tuoi libri senza DRM (EPUB, MOBI), leggili nel lettore integrato e fai domande sulla storia. Lo **Spoiler Shield** garantisce che l'AI non riceva mai testo oltre il capitolo a cui sei arrivato.

Non c'è un backend: l'app è un sito statico, la libreria resta nel tuo browser e l'AI funziona con la tua chiave API oppure interamente sul tuo dispositivo.

## Funzioni

- **Spoiler Shield**: il recupero dei passaggi è filtrato per capitolo *prima* che qualcosa arrivi al modello.
- **Libreria locale**: importazione EPUB e MOBI, copertine, punto di lettura e segnalibri, salvati in IndexedDB.
- **Sync KOReader** *(novità della 2.0)*: il tuo punto di lettura ti segue tra i device: sincronizzati con KOReader, CrossInk, CrossPoint o qualsiasi client compatibile kosync tramite un server kosync qualsiasi (quello consigliato o il tuo). Le posizioni si scambiano con precisione al carattere, e un sync non ti porta mai oltre ciò che hai letto.
- **Lettore integrato**: temi e impostazioni del testo, ricerca nei capitoli letti, segnalibri.
- **Porta la tua AI (BYOK)**: Anthropic, OpenAI, Google Gemini, Groq o qualsiasi endpoint compatibile OpenAI (base URL personalizzato). Le chiavi restano sul tuo dispositivo.
- **Provider di riserva** (facoltativi): metti più provider in ordine; l'app passa al successivo **solo** quando il precedente ha finito la quota del giorno. I provider a pagamento richiedono una conferma esplicita.
- **AI sul dispositivo**: un modello piccolo nel browser con WebGPU (WebLLM), senza chiave e senza rete dopo il download.
- **Chat con cronologia** e **memoria della storia** (personaggi, luoghi, oggetti, misteri, eventi) con un **breve riassunto per ogni capitolo**, così l'AI può rispondere a domande sull'intera storia letta finora.
- **Memoria automatica** (opzionale, spenta di default): aggiorna la memoria in background mentre finisci i capitoli.
- Interfaccia in **italiano e inglese** (o *Auto*, come il telefono); l'AI risponde nella lingua della tua domanda.
- **Tema chiaro, scuro o automatico**, un file di **backup delle impostazioni** (non contiene mai le chiavi API) e il **controllo degli aggiornamenti** per l'app installata.
- **Offline e installabile**: service worker con precache e aggiornamento deciso dall'utente.
- **Backup e ripristino su file** (JSON). La sincronizzazione con Google Drive è implementata ma al momento disattivata (*in arrivo*).
- Gratuita, senza pubblicità e senza account.

## Come funziona lo Spoiler Shield

1. All'importazione ogni libro viene diviso in capitoli e poi in passaggi sovrapposti.
2. I passaggi sono indicizzati in locale: BM25 più embedding multilingua (`multilingual-e5-small`), uniti con Reciprocal Rank Fusion.
3. La posizione di lettura (`maxRead`) è salvata per ogni libro, separata dal capitolo aperto in quel momento.
4. Un unico filtro, `applyShield`, scarta ogni passaggio oltre `maxRead` prima di costruire il prompt. `buildAsk` genera un errore se riceve contenuto oltre il capitolo corrente.
5. Al modello arrivano solo i passaggi filtrati, la tua domanda, le tue note e i riassunti dei capitoli fino a `maxRead`. `buildAsk` genera un errore se un riassunto appartiene a un capitolo non ancora raggiunto.

## Come funziona il Sync KOReader

1. L'identità del libro è il partial MD5 di KOReader stesso: lo stesso EPUB aperto in reAIding e in KOReader (o un client compatibile) viene riconosciuto come un libro solo, da qualunque fonte arrivi il file.
2. Le posizioni si scambiano come XPointer crengine, risolti sullo stesso albero XML: l'atterraggio è esatto al primo carattere visibile, in entrambe le direzioni.
3. La percentuale di avanzamento è la frazione a caratteri di tutto il libro, lo stesso modello degli altri client: posizioni e percentuali si ordinano allo stesso modo tra app.
4. Il server di sync memorizza solo utente, hash del libro, avanzamento, nome del dispositivo e timestamp. La repo include un server kosync opzionale (Worker Cloudflare in `worker/`) per chi vuole il proprio.

## AI supportate

| Modalità | Provider / modelli | Note |
|---|---|---|
| Cloud (BYOK) | Anthropic, OpenAI, Google Gemini, Groq, compatibile OpenAI | Inserisci la tua chiave; il CORS dal browser dipende dal provider |
| Sul dispositivo | Llama 3.2 1B, Qwen3 1.7B, Llama 3.2 3B, Qwen3 4B (tramite WebLLM) | Servono WebGPU e memoria sufficiente; download una tantum |

I piani gratuiti dei provider hanno limiti di richieste al minuto e al giorno. Se si raggiunge il limite al minuto, l'app mostra un conto alla rovescia e riprende da sola; se la quota del giorno è finita passa al provider di riserva successivo, oppure si ferma con un messaggio chiaro, e quanto già analizzato resta salvato.

## Privacy

- Libri, chat, note e impostazioni sono salvati in locale (IndexedDB / localStorage).
- Nessuna analitica e nessun nostro server. Le richieste vanno direttamente dal tuo browser al provider AI che scegli.
- La tua chiave API non viene mai caricata, sincronizzata o inclusa nei backup (compreso il file di backup delle impostazioni).
- Se configuri dei provider di riserva, i passaggi inviati con le tue domande possono arrivare anche a loro, ma solo dopo che il provider precedente ha finito la quota del giorno.
- Lo script Google opzionale viene caricato solo se usi la sincronizzazione con Drive.
- Vedi le pagine Privacy e Condizioni nell'app. Usala solo con libri che hai il diritto di leggere e usare; il DRM non viene rimosso.

## Installazione

- **Browser**: apri https://reaiding-companion.pages.dev e usa "Installa" / "Aggiungi a schermata Home".
- **APK Android**: scarica l'ultimo `.apk` da [Releases](../../releases). Android può mostrare un avviso di Play Protect perché l'app non è sul Play Store.

## Stack tecnico

Next.js 14 (export statico) · React 18 · TypeScript · Tailwind CSS · design Material 3 Expressive · `idb-keyval` · `jszip` · `@lingo-reader/mobi-parser` · `@mlc-ai/web-llm` · `@xenova/transformers` · service worker scritto a mano.

## Sviluppo

Requisiti: Node.js 20+.

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # sito statico in ./out
```

Per servire il sito sotto un sotto-percorso (per esempio GitHub Pages), imposta il base path in fase di build:

```bash
NEXT_PUBLIC_BASE_PATH=/ReAIding-Companion npm run build
```

### Struttura del progetto

```
app/        Pagine e interfaccia (Next.js App Router, una cartella per schermata)
lib/        Logica: parsing, RAG e Spoiler Shield, provider AI, modelli locali,
            sync/backup, i18n (lib/i18n.ts, lib/i18n-en.ts), info legali (lib/legal.ts)
public/     Manifest, icone, screenshot, service worker (sw.js), _headers
worker/     Server kosync opzionale (Worker Cloudflare): register, auth, get/set progress
```

Note:
- Le stringhe dell'interfaccia sono scritte in italiano e tradotte tramite `lib/i18n-en.ts` (chiave = testo italiano).
- `lib/legal.ts` contiene editore, contatto, link pubblici, l'interruttore `DRIVE_SYNC_ENABLED` e la `APP_VERSION` mostrata nell'app (letta da `package.json`, aggiornata a ogni release).
- La sincronizzazione con Drive usa solo lo scope `drive.appdata` (cartella nascosta dell'app) e richiede un ID client OAuth in `lib/googleConfig.ts`.

## Pubblicazione

Il sito è un export statico (`out/`). È pubblicato su **Cloudflare Pages** (comando di build `npm run build`, cartella di output `out`). `public/_headers` imposta gli header di sicurezza e di cache. In `.github/workflows/` è incluso anche un workflow per GitHub Pages.

Il server kosync opzionale (Worker Cloudflare) sta in `worker/`: si pubblica con `wrangler deploy` per avere il proprio server di sync al posto di quello consigliato.

## Roadmap

- Sincronizzazione con Google Drive (in attesa della verifica dell'app da parte di Google e di un dominio proprio).
- Altre lingue per l'interfaccia.
- Ulteriore lavoro sulla qualità delle risposte e sui modelli sul dispositivo.

## Contribuire

Segnalazioni di bug e idee sono benvenute in [Issues](../../issues). Indica dispositivo, browser e modalità AI usata. Il pulsante "Segnala un problema" nell'app apre una segnalazione già compilata.

## Licenza

[MIT](LICENSE) © 2026 s0ph

Un progetto di [Little Elsewhere](https://littlelsewhere.pages.dev/) · [Sostienici su Ko-fi](https://ko-fi.com/littlelsewhere)

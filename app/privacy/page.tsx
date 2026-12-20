"use client";
import { TopBar } from "../ui";
import { getLang } from "@/lib/i18n";
import { CONTACT_EMAIL, ISSUES_URL, LEGAL_UPDATED, LEGAL_UPDATED_EN, PUBLISHER, PUBLISHER_ADDRESS, PUBLISHER_NAME } from "@/lib/legal";

const who = PUBLISHER || "lo sviluppatore dell'app";

function PrivacyIt() {
  return (
    <main>
      <TopBar title="Privacy" sub={`Aggiornata il ${LEGAL_UPDATED}`} back="/impostazioni" backLabel="Torna alle Opzioni" />
      <div className="mt-4 space-y-4 text-[15px] leading-relaxed">
        <section className="card">
          <h2 className="text-lg font-bold">In breve</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>I tuoi libri, le chat e la memoria restano sul tuo dispositivo.</li>
            <li>{PUBLISHER ? who : who[0].toUpperCase() + who.slice(1)} non ha un server: non riceve né conserva nessun tuo dato.</li>
            <li>L'AI funziona con la chiave che inserisci tu: i passaggi del libro vanno direttamente dal tuo dispositivo al provider che hai scelto. In alternativa puoi usare un piccolo modello scaricato sul telefono: in quel caso il testo non esce dal dispositivo.</li>
            <li>La sincronizzazione con Google Drive è facoltativa e usa solo una cartella nascosta del tuo Drive.</li>
            <li>Nessuna pubblicità, nessun tracciamento, nessuna statistica d'uso.</li>
          </ul>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">Chi è il titolare</h2>
          <p className="mt-2">reAIding companion è pubblicata da {who}, studio indie di una persona sola. Il titolare del trattamento dei dati è <strong>{PUBLISHER_NAME}</strong> — {PUBLISHER_ADDRESS}. L'app è gratuita e funziona nel tuo browser. Per domande sulla privacy: {CONTACT_EMAIL ? <a className="font-semibold text-primary underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> : <>apri una segnalazione su <a className="font-semibold text-primary underline" href={ISSUES_URL} target="_blank" rel="noreferrer">GitHub</a></>}.</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">Cosa resta sul tuo dispositivo</h2>
          <p className="mt-2">Nel browser (archivio locale) l'app salva: i libri che aggiungi (testo e copertina), il capitolo a cui sei arrivato, le conversazioni, la memoria narrativa, l'indice di ricerca e le impostazioni. La chiave API del tuo provider AI è salvata solo qui, mai nei backup e mai su Drive. Se cancelli i dati del sito dal browser, tutto questo sparisce da quel dispositivo.</p>
          <p className="mt-2">Il modello di ricerca per significato viene scaricato una volta da Hugging Face e poi gira sul tuo dispositivo: il testo dei libri non gli viene inviato.</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">Cosa va al provider AI</h2>
          <p className="mt-2">Quando fai una domanda, crei la memoria o chiedi un riassunto, l'app invia al provider che hai scelto (Anthropic, OpenAI, Google Gemini, Groq o un servizio compatibile) la tua domanda, brevi passaggi del libro fino al capitolo che hai letto e le ultime battute della chat. L'invio parte dal tuo dispositivo con la tua chiave, senza passare da noi. Da quel momento valgono le regole e l'informativa del provider: leggile sul suo sito, perché possono prevedere conservazione dei dati o uso per migliorare i servizi. I costi, se ci sono, sono tra te e il provider. Se nelle Opzioni configuri dei provider di riserva, le stesse informazioni possono arrivare anche a loro, ma solo quando il provider precedente ha finito la quota del giorno: aggiungi solo quelli di cui ti fidi. La base giuridica di questi invii è la tua richiesta (art. 6.1.b GDPR).</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">AI sul dispositivo (facoltativa)</h2>
          <p className="mt-2">Se scegli "Sul dispositivo" nelle Opzioni, l'app scarica un piccolo modello di linguaggio (da huggingface.co, più un file di funzionamento da raw.githubusercontent.com) e lo salva nella memoria del browser. Dopo il download le domande vengono elaborate sul tuo telefono: il testo del libro e le tue domande non vengono inviati a nessuno. Puoi eliminare il modello in qualsiasi momento dalle Opzioni. Hugging Face e GitHub possono registrare dati tecnici di connessione (come l'indirizzo IP) al momento del download, secondo le proprie informative.</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">Google Drive (facoltativo)</h2>
          <p className="mt-2">Se premi "Sincronizza ora", l'app ti fa accedere con Google e chiede un solo permesso: usare la cartella nascosta dell'app nel tuo Drive. Non può leggere né modificare gli altri tuoi file, e gli altri file non vedono quella cartella. Vi vengono salvati libri, capitolo, chat e memoria, mai la chiave API. I dati restano nel tuo Google Drive e sono sotto il tuo controllo.</p>
          <p className="mt-2">Per interrompere: "Scollega Google" in Backup, oppure revoca il permesso da myaccount.google.com, sezione Sicurezza, "Accesso di terze parti". Per cancellare i dati già salvati, vai su Drive, Impostazioni, "Gestisci app", scegli reAIding companion e "Elimina dati nascosti dell'app".</p>
          <p className="mt-2">L'uso dei dati ricevuti da Google rispetta la Google API Services User Data Policy, compresi i requisiti di Uso Limitato: i dati servono solo a offrirti la sincronizzazione, non vengono venduti né usati per pubblicità.</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">Sito e servizi tecnici</h2>
          <p className="mt-2">Il sito è ospitato su GitHub Pages: come ogni sito, GitHub può registrare dati tecnici di connessione (come l'indirizzo IP) secondo la propria informativa, per erogare il servizio e prevenirne gli abusi (base giuridica: legittimo interesse, art. 6.1.f GDPR). L'app non usa cookie di tracciamento. Lo script di accesso di Google viene caricato solo quando usi la sincronizzazione. Se usi "Segnala un problema", si apre GitHub con un testo (a volte precompilato con dati tecnici come modello e browser) che puoi leggere e modificare prima di inviarlo: l'app non invia nulla da sola.</p>
          <p className="mt-2">Nella home ci sono link esterni facoltativi (pagina Ko-fi per le donazioni volontarie, sito Little Elsewhere e pagina di presentazione dell'app). Si aprono in una nuova scheda solo se li tocchi: l'app non invia loro nulla e da quel momento valgono le informative di quei siti.</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">Cookie</h2>
          <p className="mt-2">L'app non usa cookie: nessun cookie di analytics, di profilazione o di terze parti, e per questo non trovi nessun banner di consenso. Le preferenze (tema e lingua) sono salvate nell'archivio locale del browser: per la normativa sui cookie non sono cookie e non richiedono consenso. I pochi strumenti esterni (il download del modello, l'accesso a Google) sono esclusivamente tecnici e necessari al servizio che chiedi tu, esenti dal consenso secondo il Provvedimento del Garante n. 231/2014 e le Linee guida cookie del 2021.</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">Conservazione e trasferimenti</h2>
          <p className="mt-2">I dati sul dispositivo restano finché non li cancelli tu; quelli su Google Drive finché non li elimini tu. I log tecnici di GitHub, Hugging Face e Google seguono le politiche di conservazione dei rispettivi provider. Questi servizi hanno sede anche fuori dall'Unione europea: i trasferimenti avvengono con le garanzie adeguate previste dal capitolo V del GDPR, incluse le clausole contrattuali standard adottate dai provider.</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">Minori</h2>
          <p className="mt-2">L'app non è rivolta a minori di 14 anni e non raccoglie consapevolmente i loro dati personali (art. 8 GDPR).</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">I tuoi diritti</h2>
          <p className="mt-2">Poiché i dati sono tuoi e restano sui tuoi dispositivi o nel tuo Drive, puoi vederli, esportarli (Backup), correggerli ed eliminarli quando vuoi: elimina i libri dalla Libreria, usa "Rimuovi chiave" in Opzioni o cancella i dati del sito dal browser. Hai inoltre i diritti previsti dagli artt. 15-21 GDPR: accesso, rettifica, cancellazione, limitazione, portabilità, opposizione e revoca del consenso, e puoi presentare reclamo al Garante per la protezione dei dati personali (garanteprivacy.it). Per esercitarli scrivi all'email indicata sopra: rispondo entro 30 giorni. Il volume di dati trattato è minimo, per questo non è designato un responsabile della protezione dei dati né è stata condotta una valutazione d'impatto.</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">Modifiche</h2>
          <p className="mt-2">Se questa informativa cambia, aggiorno la data in alto. Le modifiche importanti verranno segnalate nell'app.</p>
        </section>
      </div>
    </main>
  );
}

const whoEn = PUBLISHER || "the app developer";
const link = "font-semibold text-primary underline";

function PrivacyEn() {
  return (
    <main>
      <TopBar title="Privacy" sub={`Updated on ${LEGAL_UPDATED_EN}`} back="/impostazioni" backLabel="Back to Options" />
      <div className="mt-4 space-y-4 text-[15px] leading-relaxed">
        <section className="card">
          <h2 className="text-lg font-bold">In short</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Your books, chats and memory stay on your device.</li>
            <li>{PUBLISHER ? whoEn : whoEn[0].toUpperCase() + whoEn.slice(1)} has no server: it neither receives nor keeps any of your data.</li>
            <li>The AI works with the key you enter: passages of the book go straight from your device to the provider you chose. Alternatively you can use a small model downloaded to your phone: in that case the text never leaves the device.</li>
            <li>Syncing with Google Drive is optional and only uses a hidden folder of your Drive.</li>
            <li>No ads, no tracking, no usage statistics.</li>
          </ul>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">Who is responsible</h2>
          <p className="mt-2">reAIding companion is published by {whoEn}, a one-person indie studio. The data controller is <strong>{PUBLISHER_NAME}</strong> — {PUBLISHER_ADDRESS}. The app is free and runs in your browser. For privacy questions: {CONTACT_EMAIL ? <a className={link} href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> : <>open an issue on <a className={link} href={ISSUES_URL} target="_blank" rel="noreferrer">GitHub</a></>}.</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">What stays on your device</h2>
          <p className="mt-2">In the browser (local storage) the app saves: the books you add (text and cover), the chapter you have reached, conversations, the narrative memory, the search index and settings. The API key of your AI provider is saved only here, never in backups and never on Drive. If you clear the site data from the browser, all of this disappears from that device.</p>
          <p className="mt-2">The meaning-based search model is downloaded once from Hugging Face and then runs on your device: the text of your books is not sent to it.</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">What goes to the AI provider</h2>
          <p className="mt-2">When you ask a question, build the memory or ask for a summary, the app sends the provider you chose (Anthropic, OpenAI, Google Gemini, Groq or a compatible service) your question, short passages of the book up to the chapter you have read, and the latest messages of the chat. The request leaves your device with your key, without going through us. From then on the provider's rules and privacy notice apply: read them on its website, because they may provide for data retention or use to improve services. Costs, if any, are between you and the provider. If you set up backup providers in Options, the same information may also reach them, but only when the previous provider has used up its daily quota: add only the ones you trust. The legal basis for these requests is your own request to the provider (Art. 6(1)(b) GDPR).</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">On-device AI (optional)</h2>
          <p className="mt-2">If you choose "On device" in Options, the app downloads a small language model (from huggingface.co, plus a runtime file from raw.githubusercontent.com) and saves it in the browser's storage. After the download, questions are processed on your phone: the text of the book and your questions are not sent to anyone. You can delete the model at any time from Options. Hugging Face and GitHub may record technical connection data (such as the IP address) at download time, according to their own notices.</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">Google Drive (optional)</h2>
          <p className="mt-2">If you press "Sync now", the app has you sign in with Google and asks for a single permission: to use the app's hidden folder in your Drive. It cannot read or edit your other files, and your other files do not see that folder. Books, chapter, chats and memory are saved there, never the API key. The data stays in your Google Drive and under your control.</p>
          <p className="mt-2">To stop: "Disconnect Google" in Backup, or revoke the permission at myaccount.google.com, Security section, "Third-party access". To delete the data already saved, go to Drive, Settings, "Manage apps", choose reAIding companion and "Delete hidden app data".</p>
          <p className="mt-2">The use of data received from Google complies with the Google API Services User Data Policy, including the Limited Use requirements: the data is used only to offer you syncing, and is not sold or used for advertising.</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">Site and technical services</h2>
          <p className="mt-2">The site is hosted on GitHub Pages: like any site, GitHub may record technical connection data (such as the IP address) according to its own notice, to deliver the service and prevent abuse (legal basis: legitimate interest, Art. 6(1)(f) GDPR). The app does not use tracking cookies. Google's sign-in script is loaded only when you use syncing. If you use "Report a problem", GitHub opens with a text (sometimes prefilled with technical data such as model and browser) that you can read and edit before sending: the app sends nothing by itself.</p>
          <p className="mt-2">The home page has optional external links (the Ko-fi page for voluntary donations, the Little Elsewhere site and the app's presentation page). They open in a new tab only if you tap them: the app sends them nothing, and from then on their own notices apply.</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">Cookies</h2>
          <p className="mt-2">The app uses no cookies: no analytics, profiling or third-party cookies, which is why you see no consent banner. Your preferences (theme and language) are stored in the browser's local storage: under cookie law they are not cookies and require no consent. The few external tools (the model download, Google sign-in) are strictly technical and necessary for the service you ask for, exempt from consent under the Italian Data Protection Authority's measure no. 231/2014 and the 2021 cookie guidelines.</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">Retention and transfers</h2>
          <p className="mt-2">Data on your device stays until you delete it; data on Google Drive until you remove it. Technical logs at GitHub, Hugging Face and Google follow each provider's retention policies. These services are also based outside the European Union: transfers take place with the appropriate safeguards of Chapter V of the GDPR, including the standard contractual clauses adopted by each provider.</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">Minors</h2>
          <p className="mt-2">The app is not directed at minors under 14 and does not knowingly collect their personal data (Art. 8 GDPR).</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">Your rights</h2>
          <p className="mt-2">Since the data is yours and stays on your devices or in your Drive, you can view, export (Backup), correct and delete it whenever you want: delete books from the Library, use "Remove key" in Options, or clear the site data from the browser. You also have the rights provided by Articles 15-21 GDPR: access, rectification, erasure, restriction, portability, objection and withdrawal of consent, and you may lodge a complaint with a data protection supervisory authority (in Italy, the Garante per la protezione dei dati personali). To exercise them, write to the email indicated above: I reply within 30 days. The amount of data processed is minimal, which is why no data protection officer has been appointed and no impact assessment has been conducted.</p>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold">Changes</h2>
          <p className="mt-2">If this notice changes, the date at the top is updated. Important changes will be announced in the app.</p>
        </section>
      </div>
    </main>
  );
}

export default function Privacy() { return getLang() === "en" ? <PrivacyEn /> : <PrivacyIt />; }

import type { Work } from "./library";
import { search, searchHybrid, type Chunk } from "./rag";
import { embedQuery, getIndex } from "./embed";
import { askAI, sampleSpread } from "./ask";
import type { Msg } from "./chat";
import { loadMem, notesFor, summariesFor } from "./memory";
import { loadAnn, annForAI, annAIOn } from "./annotations";
import { loadPos, posShieldOn } from "./position";
import { aiTitle } from "./privacy";
import { activeProfile } from "./aiconfig";
import { t } from "@/lib/i18n";

// Recupera i passaggi (sempre filtrati dallo Spoiler Shield) e chiede la risposta all'AI.
// "history" deve essere già filtrata con historyFor().
// Domande sull'insieme della storia letta fin qui (non su un punto preciso): meglio i riassunti dei capitoli
const GLOBAL_Q = /riassum|riepilog|ricapitol|\bfin qui\b|\bfinora\b|\bsinora\b|\bfino ad ora\b|\bfino a ora\b|\btrama\b|tutta la storia|di cosa parla|come (è|e|si è|si e) (cambiat|evolut)|evoluzion|\btemi?\b|in sintesi|summar|recap|so far|plot|overall|how has .* (changed|evolved)|\bthemes?\b/i;
export const isGlobalQuestion = (q: string) => GLOBAL_Q.test(q.slice(0, 300));

export async function answer(
  work: Work, chunks: Chunk[], current: number, question: string, spread = false, history: Msg[] = [],
): Promise<string> {
  const items = history.map((m) => ({ role: m.role, content: m.text, chapter: m.chapter }));
  let hits: { chapter: number; text: string }[];
  // Shield per posizione (opzione, default attiva): il capitolo corrente e' visibile solo fino a dove sei arrivato
  let maxChars: number | undefined;
  try { if (posShieldOn()) { const pos = await loadPos(work.id); if (pos[current] !== undefined) maxChars = pos[current]; } } catch { maxChars = undefined; }
  let query = question;
  if (spread) {
    hits = sampleSpread(chunks, current, 12, maxChars);
  } else {
    // Domande brevi tipo "e lui che ruolo ha?": aggiungo alla ricerca la domanda precedente per capire il soggetto
    const prev = [...history].reverse().find((m) => m.role === "user");
    const short = question.trim().split(/\s+/).length <= 8;
    query = prev && short ? `${prev.text} ${question}` : question;
    const idx = await getIndex(work.id);
    let r = null as ReturnType<typeof search> | null;
    if (idx && idx.ids.length > 0) {
      try { r = searchHybrid(chunks, query, current, await embedQuery(query), idx, 8, maxChars); } catch { r = null; }
    }
    hits = (r || search(chunks, query, current, 8, maxChars)).hits;
  }
  // Appunti della memoria narrativa (se l'hai costruita): solo capitoli <= corrente
  let notes: { chapter: number; text: string }[] = [];
  let sums: { chapter: number; text: string }[] = [];
  let mem = {} as Awaited<ReturnType<typeof loadMem>>;
  try { mem = await loadMem(work.id); notes = notesFor(mem, current, query, spread); } catch { notes = []; }
  // Annotazioni del lettore (solo se lo permette nelle Opzioni): mai oltre il capitolo corrente
  let reader: { chapter: number; text: string }[] = [];
  try { if (annAIOn()) reader = annForAI(await loadAnn(work.id), current); } catch { reader = []; }
  // Domanda globale + riassunti disponibili (solo con AI esterna): riassunti + pochi passaggi distribuiti, invece dei soli passaggi trovati
  if ((spread || isGlobalQuestion(question)) && activeProfile().provider !== "local") {
    try { sums = await summariesFor(mem, work.id, current); } catch { sums = []; }
    if (sums.length > 0) hits = sampleSpread(chunks, current, 4, maxChars);
  }
  if (hits.length === 0 && notes.length === 0 && sums.length === 0 && reader.length === 0) return t("Fino al punto in cui sei arrivato non ho trovato nulla su questo: potrebbe non essere ancora stato spiegato.");
  return askAI(aiTitle(work.title), current, question, hits, spread ? [] : items, notes, sums, reader);
}


// Privacy del titolo: di default il titolo del libro NON viene mai inviato all'AI.
// Chat e memoria funzionano uguale sui soli passaggi: senza titolo il modello non può
// riconoscere il libro e attivare conoscenza esterna (con possibili spoiler) dal solo nome.
export function titleAIOn(): boolean { try { return localStorage.getItem("rc_title_ai") === "1"; } catch { return false; } }
export function setTitleAI(on: boolean) { try { localStorage.setItem("rc_title_ai", on ? "1" : "0"); } catch { /* ignora */ } }
export const aiTitle = (title: string) => (titleAIOn() ? String(title || "").slice(0, 120) : "");

// Cronologia delle ricerche, condivisa tra il lettore e la ricerca nella libreria.
const KEY = "rc_searches";
const MAX = 12;

export function getSearches(): string[] {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(a) ? a.filter((x) => typeof x === "string").slice(0, MAX) : [];
  } catch { return []; }
}
export function pushSearch(q: string) {
  const s = q.trim().slice(0, 80);
  if (s.length < 2) return;
  try {
    const next = [s, ...getSearches().filter((x) => x.toLowerCase() !== s.toLowerCase())].slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch { /* ignora */ }
}
export function clearSearches() { try { localStorage.removeItem(KEY); } catch { /* ignora */ } }

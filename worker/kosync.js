// Worker Cloudflare "kosync": server di sincronizzazione posizione di KOReader,
// conforme al protocollo kosync v1 (stessi route, header e corpi del server
// ufficiale koreader-sync-server: app/controllers/1/syncs_controller.lua).
//
// Da distribuire a mano (dashboard Cloudflare o wrangler): vedi README.md qui a fianco.
// Serve un namespace KV collegato con binding KOSYNC.
//
//   GET    /healthcheck              -> 200 {state:"OK"}                     (nessuna auth)
//   POST   /users/create             -> 201 {username} | 402 se esiste       (nessuna auth)
//   GET    /users/auth               -> 200 {authorized:"OK"} | 401
//   PUT    /syncs/progress           -> 200 {document, timestamp}
//   GET    /syncs/progress/:document -> 200 record | 200 {} se mai sincronizzato
//
// Auth: header x-auth-user (nome utente, senza ":") e x-auth-key (MD5 esadecimale
// della password, calcolato dal client: la password in chiaro non arriva mai qui).
// Il timestamp lo genera il SERVER (secondi): l'orologio di un dispositivo rotto
// non può "pinnarsi" come il più recente.
// CORS aperto: il client ufficiale (KOReader) non è un browser e ignora queste
// intestazioni; la PWA di reAIding companion invece le richiede.

const JSONHEADERS = {
  "content-type": "application/json",
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
  "access-control-allow-headers": "content-type, accept, x-auth-user, x-auth-key",
  "access-control-max-age": "86400",
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: JSONHEADERS });
const err = (status, message, code) => json(status, { message, code });

// Come il reference: non vuoto e senza ":" (il nome utente finisce dentro la chiave KV)
function validKeyField(f) {
  return typeof f === "string" && f.length > 0 && !f.includes(":");
}
// Un document con altri caratteri non potrebbe mai essere riletto dalla route GET
function servableDocument(d) {
  return typeof d === "string" && /^[A-Za-z0-9_]+$/.test(d);
}
const userKey = (u) => "u:" + u;
const docKey = (u, d) => "d:" + u + ":" + d;

async function authorized(env, user, key) {
  if (!validKeyField(user) || typeof key !== "string" || !key) return false;
  const stored = await env.KOSYNC.get(userKey(user));
  return stored === key; // confronto opaco, come il reference
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method.toUpperCase();

    if (method === "OPTIONS") return new Response(null, { status: 204, headers: JSONHEADERS });

    if (path === "/healthcheck" && method === "GET") return json(200, { state: "OK" });

    if (path === "/users/create" && method === "POST") {
      let body = {};
      try { body = await request.json(); } catch { return err(400, "Invalid fields.", 2003); }
      const { username, password } = body || {};
      if (!validKeyField(username) || typeof password !== "string" || !password) return err(400, "Invalid fields.", 2003);
      const exists = await env.KOSYNC.get(userKey(username));
      if (exists !== null) return err(402, "User exists.", 2002);
      await env.KOSYNC.put(userKey(username), password);
      return json(201, { username });
    }

    if (path === "/users/auth" && method === "GET") {
      if (await authorized(env, request.headers.get("x-auth-user"), request.headers.get("x-auth-key")))
        return json(200, { authorized: "OK" });
      return err(401, "Unauthorized user.", 2001);
    }

    if (path === "/syncs/progress" && method === "PUT") {
      if (!(await authorized(env, request.headers.get("x-auth-user"), request.headers.get("x-auth-key"))))
        return err(401, "Unauthorized user.", 2001);
      let body = {};
      try { body = await request.json(); } catch { return err(400, "Invalid fields.", 2003); }
      const user = request.headers.get("x-auth-user");
      const doc = body && body.document;
      const percentage = body ? Number(body.percentage) : NaN;
      const progress = body ? body.progress : undefined;
      const device = body ? body.device : undefined;
      if (!validKeyField(doc) || !servableDocument(doc)) return err(400, "Invalid fields.", 2004);
      if (!Number.isFinite(percentage) || typeof progress !== "string" || !progress || typeof device !== "string" || !device)
        return err(400, "Invalid fields.", 2003);
      const timestamp = Math.floor(Date.now() / 1000);
      const rec = { percentage, progress, device };
      if (body.device_id !== undefined && body.device_id !== null) rec.device_id = body.device_id;
      rec.timestamp = timestamp;
      await env.KOSYNC.put(docKey(user, doc), JSON.stringify(rec));
      return json(200, { document: doc, timestamp });
    }

    const m = path.match(/^\/syncs\/progress\/([A-Za-z0-9_]+)$/);
    if (m && method === "GET") {
      if (!(await authorized(env, request.headers.get("x-auth-user"), request.headers.get("x-auth-key"))))
        return err(401, "Unauthorized user.", 2001);
      const user = request.headers.get("x-auth-user");
      const doc = decodeURIComponent(m[1]);
      if (!validKeyField(doc) || !servableDocument(doc)) return err(400, "Invalid fields.", 2004);
      const raw = await env.KOSYNC.get(docKey(user, doc));
      if (raw === null) return json(200, {}); // mai sincronizzato: corpo vuoto, come il reference
      let rec = {};
      try { rec = JSON.parse(raw); } catch { return json(200, {}); }
      return json(200, { ...rec, document: doc });
    }

    return err(404, "Not found.", 1004);
  },
};

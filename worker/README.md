# Worker kosync per reAIding companion

Un server kosync v1 (il protocollo di sync della posizione di lettura di KOReader) che
gira su Cloudflare Workers con un namespace KV. È conforme al server ufficiale
`koreader/koreader-sync-server`: stesse route, stessi header, stessi corpi di risposta,
con in più le intestazioni CORS (serve alla PWA, che gira nel browser; KOReader le ignora).

## Distribuzione

1. Dashboard Cloudflare → **Storage & Databases → KV → Create namespace** (nome a piacere,
   per esempio `reaiding-kosync`). Copia l'**id** del namespace.
2. Apri `wrangler.toml` e incolla l'id al posto di `INCOLLA_QUI_L_ID_DEL_NAMESPACE_KV`.
3. Scegli come pubblicare:
   - **Wrangler**: `npx wrangler deploy` da questa cartella (ti chiede il login);
   - **Dashboard**: Workers & Pages → Create → Hello World, poi apri l'editor e incolla
     il contenuto di `kosync.js`, e nelle impostazioni aggiungi il binding KV con
     **nome variabile `KOSYNC`** (il nome conta: il codice lo usa così).
4. Il Worker risponde su `https://<nome>.<account>.workers.dev`. Verifica:
   `curl https://.../healthcheck` → `{"state":"OK"}`.

## Collegare i client

- **reAIding companion**: Impostazioni → *KOReader Sync* → indirizzo del Worker,
  nome utente e password → *Registrati*.
- **KOReader**: plugin *Progress Sync* → Custom sync server → stesso indirizzo →
  registra lo stesso nome utente e la stessa password (o accedi, se già creati).

Le due app parlano dello stesso libro se il file EPUB è identico: l'impronta è il
partial MD5 del file, calcolato con gli stessi parametri di KOReader.

## Prove rapide

```bash
BASE=https://<nome>.<account>.workers.dev
curl -X POST "$BASE/users/create" -H "content-type: application/json" \
     -d '{"username":"prova","password":"<md5 della password>"}'      # -> 201
curl "$BASE/users/auth" -H "x-auth-user: prova" -H "x-auth-key: <md5>" # -> 200
curl -X PUT "$BASE/syncs/progress" -H "content-type: application/json" \
     -H "x-auth-user: prova" -H "x-auth-key: <md5>" \
     -d '{"document":"41cce710f34e5ec21315e19c99821415","progress":"{\"ch\":3,\"chars\":120}",
          "percentage":0.42,"device":"curl","device_id":"test"}'      # -> 200
curl "$BASE/syncs/progress/41cce710f34e5ec21315e19c99821415" \
     -H "x-auth-user: prova" -H "x-auth-key: <md5>"                   # -> 200 + record
```

## Note

- La password in chiaro non arriva mai al Worker: i client inviano solo il suo MD5
  esadecimale (header `x-auth-key`), esattamente come KOReader.
- Ogni posizione è isolata per utente: due utenti con lo stesso libro non si vedono.
- Il `timestamp` lo genera il Worker (secondi): serve ai client a capire chi è più avanti.
- Il piano gratuito di Workers è più che sufficiente (poche richieste al giorno).

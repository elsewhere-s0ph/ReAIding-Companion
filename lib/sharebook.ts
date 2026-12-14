"use client";
// Il libro ricevuto dall'app Android ("Apri con" o condivisione): il componente ShareReceiver
// (app/pwa.tsx) lo mette qui; la pagina di aggiunta lo ritira quando si monta o all'evento rc-shared.
let pending: File | null = null;
export const putSharedFile = (f: File) => { pending = f; };
export const takeSharedFile = (): File | null => { const f = pending; pending = null; return f; };

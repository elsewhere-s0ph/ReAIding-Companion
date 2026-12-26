// I FIXTURE dell'oracolo XPointer: XHTML sintetici autocontenuti (nessun libro vero in
// repo) che pinnano la semantica crengine del convertitore così come è stata verificata
// (regole portate dal firmware CrossInk, sorgenti KOReader letti, ground truth Armada:
// DocFragment 7/8/9 su un libro vero). Ogni fixture dichiara il clean ESATTO che il walk
// deve produrre e gli XPointer attesi in punti scelti a mano. Il runner ci aggiunge sopra
// il round-trip completo (offset → XPointer → offset, con lo scatto documentato nei gap
// strutturali e la doppia unità UTF-16 dei caratteri astrali).
//
// Gli expected sono derivati dall'implementazione VERIFICATA di lib/kox.ts: questo file
// protegge da regressioni, non scopre verità nuove. La verità nuova arriva dai record
// kosync e dagli highlight di KOReader veri, catturati con diagnosync.mjs (--capture).

export const FIXTURES = [
  {
    name: "essenziale",
    frag: 1,
    xhtml: '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>T</title></head><body><div class="c"><p>Uno</p><p>Due <em>x</em> tre</p></div></body></html>\n',
    clean: "Uno\nDue x tre",
    expect: [
      { off: 0, xp: "/body[1]/DocFragment[1]/body[1]/div[1]/p[1]/text()[1].0" },
      { off: 4, xp: "/body[1]/DocFragment[1]/body[1]/div[1]/p[2]/text()[1].0" },
      { off: 8, xp: "/body[1]/DocFragment[1]/body[1]/div[1]/p[2]/em[1]/text()[1].0" },
      { off: 10, xp: "/body[1]/DocFragment[1]/body[1]/div[1]/p[2]/text()[2].1" },
    ],
  },
  {
    name: "anchor-autochiusi (la causa di 70a4a1d)",
    frag: 7,
    xhtml: '<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><body><div><p>Prima</p><a id="x"/><p>Seconda</p><span/>fine</div></body></html>',
    clean: "Prima\nSeconda\nfine",
    expect: [
      { off: 0, xp: "/body[1]/DocFragment[7]/body[1]/div[1]/p[1]/text()[1].0" },
      { off: 6, xp: "/body[1]/DocFragment[7]/body[1]/div[1]/p[2]/text()[1].0" },
      // IL PIN: «fine» è testo DIRETTO del div, NON annidato dentro <span> come
      // farebbe il parser HTML con l'auto-chiuso ignorato
      { off: 14, xp: "/body[1]/DocFragment[7]/body[1]/div[1]/text()[1].0" },
    ],
  },
  {
    name: "entita-emoji",
    frag: 2,
    xhtml: '<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><body><div><p>Caff&eacute; &#8212; ok</p><p>Emoji 🎈 altro</p></div></body></html>',
    clean: "Caffé — ok\nEmoji 🎈 altro",
    expect: [
      { off: 0, xp: "/body[1]/DocFragment[2]/body[1]/div[1]/p[1]/text()[1].0" },
      { off: 6, xp: "/body[1]/DocFragment[2]/body[1]/div[1]/p[1]/text()[1].6" },
      { off: 11, xp: "/body[1]/DocFragment[2]/body[1]/div[1]/p[2]/text()[1].0" },
      // il carattere astrale è UN codepoint per crengine: le sue due unità UTF-16
      // producono lo STESSO XPointer
      { off: 17, xp: "/body[1]/DocFragment[2]/body[1]/div[1]/p[2]/text()[1].6" },
      { off: 18, xp: "/body[1]/DocFragment[2]/body[1]/div[1]/p[2]/text()[1].6" },
    ],
  },
  {
    name: "commenti-cdata-spazi",
    frag: 3,
    xhtml: '<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><body><div><p>AB<!-- nota -->CD<![CDATA[E F]]>G</p><p>  <b>x</b>  </p></div></body></html>',
    clean: "ABCDE FG\nx",
    expect: [
      { off: 0, xp: "/body[1]/DocFragment[3]/body[1]/div[1]/p[1]/text()[1].0" },
      // il commento SPEZZA il nodo di testo: «C» è il text()[2] di p, come crengine
      { off: 2, xp: "/body[1]/DocFragment[3]/body[1]/div[1]/p[1]/text()[2].0" },
      { off: 9, xp: "/body[1]/DocFragment[3]/body[1]/div[1]/p[2]/b[1]/text()[1].0" },
    ],
  },
  {
    name: "tag-soup (fallback text/html)",
    frag: 1,
    ciOnly: true, // il fallback non è riproducibile col mini-DOM locale: lo prova il CI con jsdom
    xhtml: "<html><body><div><p>uno<br>due</p></div></body></html>",
    clean: "uno\ndue",
    expect: [],
  },
  {
    name: "scheletro-reale",
    frag: 12,
    xhtml: '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="it"><head><title>Capitolo</title></head><body><h1>Titolo</h1><p>Testo</p></body></html>\n',
    clean: "Titolo\nTesto",
    expect: [
      { off: 0, xp: "/body[1]/DocFragment[12]/body[1]/h1[1]/text()[1].0" },
      { off: 7, xp: "/body[1]/DocFragment[12]/body[1]/p[1]/text()[1].0" },
    ],
  },
];

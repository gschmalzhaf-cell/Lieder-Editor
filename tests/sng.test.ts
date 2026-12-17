import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildPreviewLines,
  cleanSectionName,
  createEmptySong,
  decodeBytes,
  deduplicateNamedPartsToPool,
  deletePartWithPromotion,
  deriveVerseOrderFromParts,
  encodeSong,
  expandVerseOrderToParts,
  findExactDuplicateNamedParts,
  formatSectionNameForFile,
  getHeaderValue,
  getPartLines,
  getUniqueSnippets,
  isNativeSongBeamerMarker,
  isReferencePart,
  isSongBilingual,
  mergePartLanguages,
  nameForNewPart,
  nextPartId,
  parseSectionName,
  parseSongBytes,
  partDisplayName,
  repeatPartAsReference,
  resolvePart,
  resolvePartContext,
  serializeSong,
  sngFilename,
  splitPartLanguages,
  syncPartsWithVerseOrder,
  validateSong,
  validateSongDetailed,
} from '../src/sng';
import type { Part, Song } from '../src/sng';

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');

function fixtureBytes(name: string): Uint8Array {
  return new Uint8Array(readFileSync(join(fixturesDir, name)));
}

function fixtureText(name: string): string {
  return readFileSync(join(fixturesDir, name), 'utf8');
}

// Prüfdateien, die als UTF-8 (mit/ohne BOM) vorliegen und byte-genau
// wieder ausgegeben werden müssen.
const UTF8_FIXTURES = [
  'beispiel-einfach.sng',
  'beispiel-bom.sng',
  'beispiel-crlf.sng',
  'beispiel-strophennamen.sng',
  'beispiel-unbekannte-kopfzeilen.sng',
  'beispiel-mehrsprachig.sng',
  'beispiel-html-tags.sng',
  'beispiel-leerzeilen.sng',
  'beispiel-custom-marker.sng',
];

describe('Rundlauf unverändert (Lesen und wieder Schreiben)', () => {
  for (const name of UTF8_FIXTURES) {
    it(`byte-identisch: ${name}`, () => {
      const bytes = fixtureBytes(name);
      const { song } = parseSongBytes(bytes);
      const out = encodeSong(song);
      expect(Buffer.from(out).equals(Buffer.from(bytes))).toBe(true);
    });
  }
});

describe('Zeichensätze', () => {
  it('Windows-1252 mit Umlauten wird richtig gelesen', () => {
    const bytes = fixtureBytes('beispiel-umlaute-cp1252.sng');
    const decoded = decodeBytes(bytes);
    expect(decoded.encoding).toBe('windows-1252');
    expect(decoded.text).toContain('Grüße aus Köln');
    expect(decoded.text).toContain('ä ö ü ß');
    expect(decoded.text).toContain('Köln liegt am Rhein');

    // Nach dem Schreiben (UTF-8) lesen wir dieselben Zeichen wieder ein.
    const { song } = parseSongBytes(bytes);
    const again = decodeBytes(encodeSong(song));
    expect(again.text).toBe(decoded.text);
    expect(again.encoding).toBe('utf-8-bom'); // BOM der neuen Datei
  });

  it('UTF-16 LE mit BOM wird richtig gelesen', () => {
    const bytes = fixtureBytes('beispiel-utf16le.sng');
    const decoded = decodeBytes(bytes);
    expect(decoded.encoding).toBe('utf-16le');
    expect(decoded.text).toContain('#Title=Umlaute in UTF-16');
    expect(decoded.text).toContain('ä ö ü ß in UTF-16');
    const { song } = parseSongBytes(bytes);
    expect(song.parts).toHaveLength(2);
    expect(song.parts[0].name).toBe('Vers 1');
    const again = decodeBytes(encodeSong(song));
    expect(again.text).toBe(decoded.text);
  });

  it('UTF-8 ohne BOM wird als UTF-8 erkannt, nicht als ANSI', () => {
    const decoded = decodeBytes(new TextEncoder().encode('ä ö ü – „Anführungszeichen“'));
    expect(decoded.encoding).toBe('utf-8');
    expect(decoded.text).toContain('ä ö ü – „Anführungszeichen“');
  });
});

describe('Rundlauf mit Änderung', () => {
  it('Teil verschieben und Text ergänzen ergibt eine erneut fehlerfrei lesbare Datei', () => {
    const { song } = parseSongBytes(fixtureBytes('beispiel-einfach.sng'));
    expect(song.parts.map((p) => p.name)).toEqual(['Vers 1', 'Refrain', 'Vers 2', 'Bridge']);

    const parts = [...song.parts];
    const [first, ...rest] = parts;
    const geaendert: Song = {
      ...song,
      parts: [...rest, first].map((p, i) =>
        i === 1 ? { ...p, lines: [...p.lines, 'Neue Zeile'] } : p,
      ),
    };

    const text = serializeSong(geaendert);
    const { song: again } = parseSongBytes(new TextEncoder().encode(text));
    expect(again.parts.map((p) => p.name)).toEqual(['Refrain', 'Vers 2', 'Bridge', 'Vers 1']);
    expect(again.parts[1].lines).toContain('Neue Zeile');
    // Schreiben ist stabil: nochmal lesen und schreiben ändert nichts mehr
    expect(serializeSong(again)).toBe(text);
  });
});

describe('Teilnamen erkennen (deutsch und englisch) & eigene Marker ($$M=)', () => {
  it('reservierte Namen werden derselben Art zugeordnet', () => {
    expect(parseSectionName('Vers 1')?.type).toBe('strophe');
    expect(parseSectionName('Vers 1a')?.type).toBe('strophe');
    expect(parseSectionName('Verse 2')?.type).toBe('strophe');
    expect(parseSectionName('Strophe 3')?.type).toBe('strophe');
    expect(parseSectionName('Refrain')?.type).toBe('refrain');
    expect(parseSectionName('Chorus 2')?.type).toBe('refrain');
    expect(parseSectionName('Bridge')?.type).toBe('bridge');
    expect(parseSectionName('Pre-Bridge')?.type).toBe('weiterer');
    expect(parseSectionName('Pre-Coda')?.type).toBe('weiterer');
    expect(parseSectionName('Intro')?.type).toBe('intro');
    expect(parseSectionName('Outro')?.type).toBe('schluss');
    expect(parseSectionName('Schluss')?.type).toBe('schluss');
    expect(parseSectionName('Zwischenspiel')?.type).toBe('zwischenspiel');
    expect(parseSectionName('Interlude')?.type).toBe('zwischenspiel');
    expect(parseSectionName('Instrumental')?.type).toBe('zwischenspiel');
    expect(parseSectionName('Unbenannt')?.type).toBe('weiterer');
    expect(parseSectionName('Teil A')?.type).toBe('weiterer');
    expect(parseSectionName('$$M=Solo Gitarre')?.type).toBe('weiterer');
    expect(parseSectionName('Eine ganz normale Textzeile')).toBeNull();
  });

  it('eigene Namen bekommen beim Schreiben automatisch $$M= und erscheinen in der UI ohne $$M=', () => {
    expect(isNativeSongBeamerMarker('Vers 1')).toBe(true);
    expect(isNativeSongBeamerMarker('Pre-Bridge')).toBe(true);
    expect(isNativeSongBeamerMarker('Instrumental')).toBe(true);
    expect(isNativeSongBeamerMarker('Gesprochener Text')).toBe(false);
    expect(isNativeSongBeamerMarker('Kinderchor')).toBe(false);

    expect(formatSectionNameForFile('Vers 1')).toBe('Vers 1');
    expect(formatSectionNameForFile('Kinderchor')).toBe('$$M=Kinderchor');
    expect(formatSectionNameForFile('$$M=Solo Gitarre')).toBe('$$M=Solo Gitarre');
    expect(cleanSectionName('$$M=Solo Gitarre')).toBe('Solo Gitarre');

    const song = createEmptySong();
    song.header.title = 'Test';
    song.parts.push({
      id: 'p1',
      type: 'weiterer',
      name: 'Kinderchor',
      lines: ['Singt dem Herrn ein neues Lied'],
      origin: 'neu',
    });
    const text = serializeSong(song);
    expect(text).toContain('---\r\n$$M=Kinderchor\r\nSingt dem Herrn');

    // Rundlauf: beim erneuten Lesen bleibt Kinderchor der Teilname (nicht Liedtext!)
    const { song: again } = parseSongBytes(encodeSong(song));
    expect(again.parts).toHaveLength(1);
    expect(again.parts[0].name).toBe('$$M=Kinderchor');
    expect(again.parts[0].lines[0]).toBe('Singt dem Herrn ein neues Lied');
    expect(partDisplayName(again.parts[0], 0)).toBe('Kinderchor');
  });

  it('Namen bleiben beim Schreiben erhalten (z. B. „Strophe 1“, „Chorus“)', () => {
    const { song } = parseSongBytes(fixtureBytes('beispiel-strophennamen.sng'));
    expect(song.parts.map((p) => p.type)).toEqual(['strophe', 'refrain', 'strophe']);
    expect(serializeSong(song)).toBe(fixtureText('beispiel-strophennamen.sng'));

    const englisch = parseSongBytes(fixtureBytes('beispiel-unbekannte-kopfzeilen.sng'));
    expect(englisch.song.parts.map((p) => p.type)).toEqual([
      'strophe',
      'refrain',
      'strophe',
      'bridge',
      'weiterer',
    ]);
    // Der unbenannte Teil hat keinen Namen, sein Text bleibt vollständig
    const unbenannt = englisch.song.parts[4];
    expect(unbenannt.name).toBeNull();
    expect(unbenannt.lines).toEqual([
      'Direkter Text ohne eigenen Namen',
      'Erste Zeile des unbenannten Teils',
      '',
      'Zweite Zeile des unbenannten Teils',
      '',
      '',
    ]);
  });
});

describe('Kopfzeilen', () => {
  it('unbekannte Angaben bleiben erhalten und werden unverändert ausgegeben', () => {
    const { song } = parseSongBytes(fixtureBytes('beispiel-unbekannte-kopfzeilen.sng'));
    expect(song.header.title).toBe('Englische Namen und Zusatzangaben');
    expect(song.header.songNumber).toBe('858299');
    const text = serializeSong(song);
    expect(text).toContain('#Editor=SongBeamer 4.04c');
    expect(text).toContain('#Key=F#m');
    expect(text).toContain('#VerseOrder=Verse 1,Chorus,Verse 2,Chorus,Bridge');
  });

  it('bearbeitete Kopfdaten: #Title zuerst, dann Bekannte (inkl. #Key, #VerseOrder), dann Unbekannte', () => {
    const { song } = parseSongBytes(fixtureBytes('beispiel-unbekannte-kopfzeilen.sng'));
    expect(song.header.key).toBe('F#m');
    expect(song.verseOrder).toEqual(['Verse 1', 'Chorus', 'Verse 2', 'Chorus', 'Bridge']);
    const geaendert: Song = {
      ...song,
      header: { ...song.header, title: 'Neuer Titel', author: 'Neuer Autor' },
      headerDirty: true,
    };
    const lines = serializeSong(geaendert).split('\n');
    expect(lines[0]).toBe('#Title=Neuer Titel');
    expect(lines[1]).toBe('#Author=Neuer Autor');
    expect(lines[2]).toBe('#CCLI=858299');
    expect(lines[3]).toBe('#Key=F#m');
    expect(lines[4]).toBe('#VerseOrder=Verse 1,Chorus,Verse 2,Chorus,Bridge');
    const editorIdx = lines.findIndex((l) => l.startsWith('#Editor='));
    expect(editorIdx).toBeGreaterThan(4);
  });

  it('#Songbook hat eigenes Feld und #Time / #Key / #Tempo / #VerseOrder bleiben vollständig bearbeitbar', () => {
    const { song } = parseSongBytes(fixtureBytes('beispiel-custom-marker.sng'));
    expect(song.header.songbook).toBe('EG 331');
    const edited: Song = {
      ...song,
      header: { ...song.header, key: 'Bbm', timeSignature: '4/4', tempo: '92' },
      verseOrder: ['Vers 1', 'Pre-Bridge', 'Solo Gitarre'],
      headerDirty: true,
    };
    const out = serializeSong(edited);
    expect(out).toContain('#Songbook=EG 331');
    expect(out).toContain('#Key=Bbm');
    expect(out).toContain('#Time=4/4');
    expect(out).toContain('#Tempo=92');
    expect(out).toContain('#VerseOrder=Vers 1,Pre-Bridge,Solo Gitarre');
  });

  it('Chor wird als eigener Teilname erkannt', () => {
    expect(parseSectionName('Chor')?.type).toBe('weiterer');
    expect(isNativeSongBeamerMarker('Chor')).toBe(true);
  });

  it('LangCount wird erkannt (Mehrsprachigkeit)', () => {
    const { song } = parseSongBytes(fixtureBytes('beispiel-mehrsprachig.sng'));
    expect(song.langCount).toBe(2);
    expect(getHeaderValue(song, 'langcount')).toBe('2');
    // #H-Zeilen im Text bleiben Textzeilen
    expect(song.parts[2].lines[0]).toBe('#H Hinweis: Zweite Strophe ruhig begleiten');
  });
});

describe('Zweisprachige Lieder (Aufteilen & Zusammenführen)', () => {
  it('erkennt und bearbeitet sowohl abwechselnde Zeilen (#LangCount=2) als auch ##2-Stil', () => {
    const { song } = parseSongBytes(fixtureBytes('beispiel-mehrsprachig.sng'));
    expect(isSongBilingual(song)).toBe(true);
    const splitAlt = splitPartLanguages(song.parts[0], song.langCount);
    expect(splitAlt.style).toBe('alternating');
    expect(splitAlt.lang1[0]).toBe('Nearer, my God, to Thee');
    expect(splitAlt.lang2[0]).toBe('Näher, mein Gott, zu dir');

    const mergedAlt = mergePartLanguages(
      ['Zeile 1 DE', 'Zeile 2 DE'],
      ['Line 1 EN', 'Line 2 EN'],
      'alternating',
    );
    expect(mergedAlt).toEqual(['Zeile 1 DE', 'Line 1 EN', 'Zeile 2 DE', 'Line 2 EN']);

    // ChurchTools-Stil mit ##2 (wie bei zweisprachigen Exporten mit #LangCount=1)
    const partPrefixed: Part = {
      id: 'b1',
      type: 'strophe',
      name: 'Verse 1',
      lines: ['Amazing grace', '##2 Es klingt zu gut', '', 'That saved a wretch', '##2 die Gnade fand'],
      origin: 'datei',
    };
    const splitPref = splitPartLanguages(partPrefixed, 1);
    expect(splitPref.style).toBe('prefixed');
    expect(splitPref.lang1).toEqual(['Amazing grace', '', 'That saved a wretch']);
    expect(splitPref.lang2).toEqual(['Es klingt zu gut', '', 'die Gnade fand']);

    const mergedPref = mergePartLanguages(splitPref.lang1, splitPref.lang2, 'prefixed');
    expect(mergedPref).toEqual([
      'Amazing grace',
      '##2 Es klingt zu gut',
      '',
      'That saved a wretch',
      '##2 die Gnade fand',
    ]);

    // Einsprachige Folie (ohne ##2) in einem ##2-Lied darf NICHT abwechselnd zerrissen werden
    const monoPart: Part = {
      id: 'b2',
      type: 'refrain',
      name: 'Chorus 2',
      lines: ['Zeile A', 'Zeile B', 'Zeile C'],
      origin: 'datei',
    };
    const splitMono = splitPartLanguages(monoPart, 2, true);
    expect(splitMono.lang1).toEqual(['Zeile A', 'Zeile B', 'Zeile C']);
    expect(splitMono.lang2).toEqual([]);
    expect(splitMono.style).toBe('prefixed');
  });

  it('Fortsetzungsfolien ohne eigenen Namen erben Sektion und Farbe (z. B. Strophe 1 · Folie 2)', () => {
    const parts: Part[] = [
      { id: '1', type: 'strophe', name: 'Verse 1', lines: ['A'], origin: 'datei' },
      { id: '2', type: 'weiterer', name: null, lines: ['B'], origin: 'datei' },
      { id: '3', type: 'weiterer', name: null, lines: ['C'], origin: 'datei' },
      { id: '4', type: 'refrain', name: 'Chorus 1', lines: ['D'], origin: 'datei' },
      { id: '5', type: 'weiterer', name: null, lines: ['E'], origin: 'datei' },
    ];
    expect(resolvePartContext(parts, 0)).toEqual({
      displayName: 'Strophe 1',
      effectiveType: 'strophe',
      isContinuation: false,
    });
    expect(resolvePartContext(parts, 1)).toEqual({
      displayName: 'Strophe 1 · Folie 2',
      effectiveType: 'strophe',
      isContinuation: true,
    });
    expect(resolvePartContext(parts, 2)).toEqual({
      displayName: 'Strophe 1 · Folie 3',
      effectiveType: 'strophe',
      isContinuation: true,
    });
    expect(resolvePartContext(parts, 4)).toEqual({
      displayName: 'Refrain 1 · Folie 2',
      effectiveType: 'refrain',
      isContinuation: true,
    });
  });
});

describe('Neu erzeugtes Lied (Schreiben)', () => {
  function neuesLied(): Song {
    const song = createEmptySong();
    song.header.title = 'Näher, mein Gott, zu Dir';
    song.header.author = 'Sarah Flower Adams';
    const mk = (type: Part['type'], lines: string[]): Part => ({
      id: nextPartId(),
      type,
      name: nameForNewPart(type, song.parts),
      lines,
      origin: 'neu',
    });
    song.parts.push(mk('strophe', ['Erste Zeile', 'Zweite Zeile', '']));
    song.parts.push(mk('refrain', ['Refrainzeile']));
    song.parts.push(mk('bridge', ['Mittelteil']));
    return song;
  }

  it('erzeugt eine gültige Datei: #Title zuerst, --- je Teil, Leerzeile am Ende, UTF-8 mit BOM', () => {
    const song = neuesLied();
    expect(song.parts.map((p) => p.name)).toEqual(['Vers 1', 'Refrain', 'Bridge']);
    const text = serializeSong(song);
    const eol = '\r\n';
    expect(text.startsWith(`#Title=Näher, mein Gott, zu Dir${eol}`)).toBe(true);
    expect(text).toContain(`${eol}---${eol}Vers 1${eol}Erste Zeile${eol}`);
    expect(text).toContain(`---${eol}Refrain${eol}`);
    expect(text).toContain(`---${eol}Bridge${eol}`);
    expect(text.endsWith(`${eol}${eol}`)).toBe(true); // Leerzeile am Dateiende
    expect(text).toContain('#LangCount=1');
    expect(text).toContain('#Version=3');

    const bytes = encodeSong(song);
    expect([bytes[0], bytes[1], bytes[2]]).toEqual([0xef, 0xbb, 0xbf]); // UTF-8-BOM
    const { song: again } = parseSongBytes(bytes);
    expect(again.parts.map((p) => [p.type, p.name])).toEqual([
      ['strophe', 'Vers 1'],
      ['refrain', 'Refrain'],
      ['bridge', 'Bridge'],
    ]);
    expect(again.header.title).toBe('Näher, mein Gott, zu Dir');
    expect(validateSong(again)).toEqual([]);
  });

  it('Dateiname entsteht aus dem Titel ohne Sonderzeichen', () => {
    expect(sngFilename('Näher, mein Gott, zu Dir')).toBe('Näher_mein_Gott_zu_Dir.sng');
    expect(sngFilename('  ')).toBe('lied.sng');
    expect(sngFilename('Jesus! (EG 316)')).toBe('Jesus_EG_316.sng');
  });

  it('automatische Nummerierung bei Strophe und Refrain', () => {
    const song = createEmptySong();
    expect(nameForNewPart('strophe', song.parts)).toBe('Vers 1');
    song.parts.push({ id: 'a', type: 'strophe', name: 'Vers 1', lines: ['x'], origin: 'neu' });
    expect(nameForNewPart('strophe', song.parts)).toBe('Vers 2');
    expect(nameForNewPart('refrain', song.parts)).toBe('Refrain');
    song.parts.push({ id: 'b', type: 'refrain', name: 'Refrain', lines: ['x'], origin: 'neu' });
    expect(nameForNewPart('refrain', song.parts)).toBe('Refrain 2');
  });
});

describe('Prüfung vor dem Speichern (Klartext-Meldungen)', () => {
  it('fehlender Titel und fehlende Teile', () => {
    const song = createEmptySong();
    expect(validateSong(song)).toEqual([
      'Bitte gib dem Lied noch einen Titel.',
      'Das Lied hat noch keine Teile. Füge eine Strophe hinzu.',
    ]);
    song.header.title = 'Titel';
    expect(validateSong(song)).toEqual([
      'Das Lied hat noch keine Teile. Füge eine Strophe hinzu.',
    ]);
  });

  it('leere Karte (auch mit [""]) und Karte mit nur Leerzeilen', () => {
    const song = createEmptySong();
    song.header.title = 'Titel';
    song.parts.push({ id: '1', type: 'strophe', name: 'Vers 2', lines: [''], origin: 'neu' });
    song.parts.push({ id: '2', type: 'refrain', name: 'Refrain', lines: ['', '   '], origin: 'neu' });
    const detailed = validateSongDetailed(song);
    expect(detailed.map((d) => d.message)).toEqual([
      'Die Strophe 2 ist noch leer. Fülle sie oder lösch sie.',
      'Im Refrain stehen nur leere Zeilen.',
    ]);
    expect(detailed[0]).toMatchObject({ target: 'part', partId: '1' });
    expect(detailed[1]).toMatchObject({ target: 'part', partId: '2' });
  });
});

describe('Folien-Vorschau (SongBeamer-Steuerzeichen)', () => {
  it('versteckt #H-Kommentare, trennt --, verarbeitet <b>/<i>/<u>/<br> und erkennt Sprachen', () => {
    const lines = buildPreviewLines(
      [
        '#H Regieanweisung nur für den Bediener',
        '<b>Lobe</b> den <i>Herrn</i><br>mit <u>Freude</u>',
        '--',
        '#0 Untertitel',
        '<color:$00FFFF>Farbiger Text</color>',
      ],
      1,
    );
    expect(lines).toHaveLength(5);
    expect(lines[0]).toMatchObject({
      kind: 'text',
      spans: [
        { text: 'Lobe', bold: true, italic: false, underline: false },
        { text: ' den ', bold: false, italic: false, underline: false },
        { text: 'Herrn', bold: false, italic: true, underline: false },
      ],
    });
    expect(lines[1]).toMatchObject({
      kind: 'text',
      spans: [
        { text: 'mit ', bold: false, italic: false, underline: false },
        { text: 'Freude', bold: false, italic: false, underline: true },
      ],
    });
    expect(lines[2]).toEqual({ kind: 'break' });
    expect(lines[3]).toMatchObject({ kind: 'text', subtitle: true });
    expect(lines[4]).toMatchObject({
      kind: 'text',
      spans: [{ text: 'Farbiger Text', bold: false, italic: false, underline: false }],
    });

    const multi = buildPreviewLines(['Zeile Deutsch', 'Line English'], 2);
    expect(multi[0]).toMatchObject({ kind: 'text', lang: 1 });
    expect(multi[1]).toMatchObject({ kind: 'text', lang: 2 });
  });
});

describe('Snippet-Pool & Wiederholungen', () => {
  function sampleSong(): Song {
    const song = createEmptySong();
    song.header.title = 'Loblied';
    song.parts = [
      { id: 'v1', type: 'strophe', name: 'Vers 1', lines: ['Erste Strophe'], origin: 'neu' },
      { id: 'r1', type: 'refrain', name: 'Refrain', lines: ['Halleluja', 'Lobet den Herrn'], origin: 'neu' },
      { id: 'v2', type: 'strophe', name: 'Vers 2', lines: ['Zweite Strophe'], origin: 'neu' },
    ];
    return song;
  }

  it('wiederholt Refrain als Referenz ohne Body-Duplizierung und schreibt #VerseOrder', () => {
    const base = sampleSong();
    const { song: repeated, newPartId } = repeatPartAsReference(base, 1);
    expect(newPartId).toBeTruthy();
    // Referenz hinter Vers 2 verschieben: [Vers 1, Refrain, Vers 2, Refrain(ref)]
    const [v1, r1, r1Ref, v2] = repeated.parts;
    expect(isReferencePart(r1Ref)).toBe(true);
    expect(r1Ref.refPartId).toBe('r1');
    expect(r1Ref.lines).toEqual([]);
    const arranged: Song = {
      ...repeated,
      parts: [v1, r1, v2, r1Ref],
      verseOrder: deriveVerseOrderFromParts([v1, r1, v2, r1Ref]),
    };

    // Validierung darf die leere lines-Liste der Referenz nicht bemängeln
    expect(validateSong(arranged)).toEqual([]);
    // Eindeutige Snippets enthalten nur die 3 Originale
    expect(getUniqueSnippets(arranged.parts).map((p) => p.id)).toEqual(['v1', 'r1', 'v2']);
    // Nächster neuer Refrain heißt „Refrain 2“ (nicht „Refrain 3“)
    expect(nameForNewPart('refrain', arranged.parts)).toBe('Refrain 2');

    // Serialisierung: Refrain-Text steht GENAU EINMAL im Body, #VerseOrder enthält beide Vorkommen
    const text = serializeSong(arranged);
    expect(text).toContain('#VerseOrder=Vers 1,Refrain,Vers 2,Refrain');
    expect(text.match(/Halleluja/g)).toHaveLength(1);
    expect(text.match(/^---$/gm)).toHaveLength(3);
  });

  it('Änderung am Original-Snippet aktualisiert alle Referenzen live', () => {
    const { song } = repeatPartAsReference(sampleSong(), 1);
    const refPart = song.parts[2];
    expect(getPartLines(song.parts, refPart)).toEqual(['Halleluja', 'Lobet den Herrn']);

    // Original-Text und -Name bearbeiten
    const editedParts = song.parts.map((p) =>
      p.id === 'r1' ? { ...p, name: 'Refrain 1', lines: ['Neuer Refraintext'] } : p,
    );
    expect(getPartLines(editedParts, editedParts[2])).toEqual(['Neuer Refraintext']);
    expect(resolvePart(editedParts, editedParts[2]).id).toBe('r1');
    expect(resolvePartContext(editedParts, 2).displayName).toBe('Refrain 1');
  });

  it('Löschen des Originals befördert die erste Referenz zum neuen Original und hängt übrige Referenzen um', () => {
    const step1 = repeatPartAsReference(sampleSong(), 1).song;
    const step2 = repeatPartAsReference(step1, 2).song; // 2 Referenzen auf r1 (keine Ref-auf-Ref-Kette!)
    expect(step2.parts[2].refPartId).toBe('r1');
    expect(step2.parts[3].refPartId).toBe('r1');

    // Original r1 (Index 1) löschen
    const { parts: afterDelete, verseOrder, promotedId } = deletePartWithPromotion(step2.parts, 1);
    expect(promotedId).toBe(step2.parts[2].id);
    const promoted = afterDelete.find((p) => p.id === promotedId)!;
    expect(isReferencePart(promoted)).toBe(false);
    expect(promoted.lines).toEqual(['Halleluja', 'Lobet den Herrn']);
    expect(promoted.name).toBe('Refrain');

    // Zweite Referenz zeigt nun auf das neue Original
    const remainingRef = afterDelete.find((p) => p.id === step2.parts[3].id)!;
    expect(remainingRef.refPartId).toBe(promotedId);
    expect(getPartLines(afterDelete, remainingRef)).toEqual(['Halleluja', 'Lobet den Herrn']);
    expect(verseOrder).toEqual(['Vers 1', 'Refrain', 'Refrain', 'Vers 2']);

    // Letzte Referenz löschen -> keine Referenzen mehr -> verseOrder leer
    const refIdx = afterDelete.findIndex((p) => p.id === remainingRef.id);
    const afterRefDelete = deletePartWithPromotion(afterDelete, refIdx);
    expect(afterRefDelete.parts.some(isReferencePart)).toBe(false);
    expect(afterRefDelete.verseOrder).toEqual([]);
  });

  it('Wiederholung vor das Original verschieben bleibt konsistent und serialisiert ohne Duplikat', () => {
    const { song } = repeatPartAsReference(sampleSong(), 1);
    const [v1, r1, r1Ref, v2] = song.parts;
    // Refrain-Referenz ganz an den Anfang schieben
    const reordered: Song = {
      ...song,
      parts: [r1Ref, v1, r1, v2],
      verseOrder: [], // serializeSong soll #VerseOrder automatisch ableiten
    };
    expect(getPartLines(reordered.parts, reordered.parts[0])).toEqual([
      'Halleluja',
      'Lobet den Herrn',
    ]);
    const text = serializeSong(reordered);
    expect(text).toContain('#VerseOrder=Refrain,Vers 1,Refrain,Vers 2');
    expect(text.match(/Halleluja/g)).toHaveLength(1);
    expect(text.match(/^---$/gm)).toHaveLength(3);
  });

  it('Fortsetzungsfolien (unbenanntes ---) und unbenannte Einzelteile werden sauber behandelt', () => {
    const song = createEmptySong();
    song.header.title = 'Mit Fortsetzung';
    song.parts = [
      { id: 'v1', type: 'strophe', name: 'Vers 1', lines: ['Teil A', '--', 'Teil B'], origin: 'neu' },
      { id: 'v1b', type: 'weiterer', name: null, lines: ['Fortsetzung Folie 2'], origin: 'neu' },
      { id: 'v2', type: 'strophe', name: 'Vers 2', lines: ['Zweite Strophe'], origin: 'neu' },
    ];

    // Wiederholen der Fortsetzungsfolie wiederholt die übergeordnete Sektion „Vers 1“
    // und fügt die Referenz hinter der Fortsetzungsfolie ein (zerreißt die Gruppe nicht)
    const { song: repeated } = repeatPartAsReference(song, 1);
    expect(repeated.parts.map((p) => p.id)).toEqual(['v1', 'v1b', repeated.parts[2].id, 'v2']);
    expect(repeated.parts[2].refPartId).toBe('v1');
    expect(repeated.verseOrder).toEqual(['Vers 1', 'Vers 1', 'Vers 2']);

    // Eigenständiger unbenannter Teil bekommt beim Wiederholen automatisch einen Namen
    const unnamedSong = createEmptySong();
    unnamedSong.header.title = 'Unbenannt';
    unnamedSong.parts = [
      { id: 'u1', type: 'weiterer', name: null, lines: ['Freier Text'], origin: 'datei' },
    ];
    const { song: namedRepeat } = repeatPartAsReference(unnamedSong, 0);
    expect(namedRepeat.parts[0].name).toBe('Teil');
    expect(namedRepeat.parts[1].refPartId).toBe('u1');
    expect(namedRepeat.verseOrder).toEqual(['Teil', 'Teil']);
  });

  it('expandVerseOrderToParts und syncPartsWithVerseOrder halten Karten & #VerseOrder synchron', () => {
    const { song } = parseSongBytes(fixtureBytes('beispiel-unbekannte-kopfzeilen.sng'));
    // parseSong bleibt unverändert (5 Body-Teile)
    expect(song.parts).toHaveLength(5);

    const expanded = expandVerseOrderToParts(song);
    // Verse 1, Chorus (orig), Verse 2, Chorus (ref), Bridge, + unbenannter 5. Teil am Ende
    expect(expanded).toHaveLength(6);
    expect(expanded[3].refPartId).toBe(expanded[1].id);
    expect(expanded[5].name).toBeNull();

    // Unverändertes Speichern nach expandVerseOrderToParts erhält headerRaw und Body byte-identisch
    expect(serializeSong({ ...song, parts: expanded })).toBe(
      fixtureText('beispiel-unbekannte-kopfzeilen.sng'),
    );

    // VerseOrderBar-Änderung synchronisiert Referenzen und behält unbenutzte Snippets im Pool
    const synced = syncPartsWithVerseOrder(
      { ...song, parts: expanded },
      ['Verse 1', 'Chorus', 'Bridge', 'Chorus'],
    );
    expect(synced.parts.filter(isReferencePart)).toHaveLength(1);
    // Verse 2 bleibt als Original im Pool erhalten, auch wenn aus #VerseOrder entfernt
    expect(synced.parts.some((p) => p.name === 'Verse 2' && !isReferencePart(p))).toBe(true);

    // Leeren der Reihenfolge entfernt alle Referenzen, behält alle Originale
    const cleared = syncPartsWithVerseOrder(synced, []);
    expect(cleared.parts.some(isReferencePart)).toBe(false);
    expect(cleared.parts).toHaveLength(5);
    expect(cleared.verseOrder).toEqual([]);
  });

  it('erkennt identisch duplizierte Refrains in Altdateien und wandelt sie per Klick in Pool-Referenzen um', () => {
    const legacy = createEmptySong();
    legacy.header.title = 'Altdatei';
    legacy.parts = [
      { id: 'p1', type: 'strophe', name: 'Vers 1', lines: ['Strophe 1'], origin: 'datei' },
      { id: 'p2', type: 'refrain', name: 'Refrain', lines: ['Gleicher Refrain', ''], origin: 'datei' },
      { id: 'p3', type: 'strophe', name: 'Vers 2', lines: ['Strophe 2'], origin: 'datei' },
      { id: 'p4', type: 'refrain', name: 'Refrain', lines: ['Gleicher Refrain'], origin: 'datei' },
      { id: 'p5', type: 'refrain', name: 'Refrain', lines: ['Abgewandelter Schluss-Refrain'], origin: 'datei' },
    ];

    const dups = findExactDuplicateNamedParts(legacy.parts);
    expect(dups).toEqual([{ originalId: 'p2', duplicateIds: ['p4'], name: 'Refrain' }]);

    const converted = deduplicateNamedPartsToPool(legacy);
    expect(converted.parts[3].refPartId).toBe('p2');
    expect(converted.parts[3].lines).toEqual([]);
    // Der abweichende Schluss-Refrain bleibt ein eigenständiges Original!
    expect(isReferencePart(converted.parts[4])).toBe(false);
    expect(converted.verseOrder).toEqual(['Vers 1', 'Refrain', 'Vers 2', 'Refrain', 'Refrain']);

    const out = serializeSong(converted);
    expect(out.match(/Gleicher Refrain/g)).toHaveLength(1);
    expect(out).toContain('Abgewandelter Schluss-Refrain');
  });
});

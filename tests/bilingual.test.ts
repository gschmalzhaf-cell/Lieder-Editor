import { describe, expect, it } from 'vitest';
import {
  detectSongBilingualStyle,
  isControlLine,
  isSongBilingual,
  mergePartLanguages,
  songUsesPrefixedStyle,
  splitPartLanguages,
} from '../src/sng/bilingual';
import { createEmptySong } from '../src/sng/types';
import type { Part } from '../src/sng/types';

function makePart(lines: string[], id = 'p1'): Part {
  return {
    id,
    type: 'strophe',
    name: 'Vers 1',
    lines,
    origin: 'neu',
  };
}

describe('Zweisprachige Engine (bilingual.ts) – Cursor- & Rundlauf-Stabilität', () => {
  describe('Nachfolgende Leerzeilen (Enter am Textende)', () => {
    it('erhält ein Enter am Ende von Sprache 1 im prefixed-Stil', () => {
      const merged = mergePartLanguages(['Amazing grace', ''], ['Es klingt zu gut'], 'prefixed');
      expect(merged).toEqual(['Amazing grace', '##2 Es klingt zu gut', '']);

      const split = splitPartLanguages(makePart(merged), 2, true, 'prefixed');
      expect(split.lang1).toEqual(['Amazing grace', '']);
      expect(split.lang2).toEqual(['Es klingt zu gut', '']);
    });

    it('erhält ein Enter am Ende von Sprache 2 im prefixed-Stil', () => {
      const merged = mergePartLanguages(['Amazing grace'], ['Es klingt zu gut', ''], 'prefixed');
      expect(merged).toEqual(['Amazing grace', '##2 Es klingt zu gut', '']);

      const split = splitPartLanguages(makePart(merged), 2, true, 'prefixed');
      expect(split.lang1).toEqual(['Amazing grace', '']);
      expect(split.lang2).toEqual(['Es klingt zu gut', '']);
    });

    it('erhält ein Enter am Ende im alternating-Stil', () => {
      const merged = mergePartLanguages(['Nearer, my God', ''], ['Näher, mein Gott'], 'alternating');
      expect(merged).toEqual(['Nearer, my God', 'Näher, mein Gott', '']);

      const split = splitPartLanguages(makePart(merged), 2, false, 'alternating');
      expect(split.lang1).toEqual(['Nearer, my God', '']);
      expect(split.lang2).toEqual(['Näher, mein Gott', '']);
    });
  });

  describe('Führende und mehrfache aufeinanderfolgende Leerzeilen', () => {
    it('erhält führende Leerzeilen in beiden Stilen', () => {
      for (const style of ['prefixed', 'alternating'] as const) {
        const merged = mergePartLanguages(['', 'Zeile 1'], ['', 'Line 1'], style);
        const split = splitPartLanguages(makePart(merged), 2, style === 'prefixed', style);
        expect(split.lang1).toEqual(['', 'Zeile 1']);
        expect(split.lang2).toEqual(['', 'Line 1']);
      }
    });

    it('erhält mehrere aufeinanderfolgende Leerzeilen (kein Kollabieren auf eine Leerzeile)', () => {
      for (const style of ['prefixed', 'alternating'] as const) {
        const l1 = ['Absatz 1', '', '', 'Absatz 2', '', ''];
        const l2 = ['Para 1', '', '', 'Para 2', '', ''];
        const merged = mergePartLanguages(l1, l2, style);
        const split = splitPartLanguages(makePart(merged), 2, style === 'prefixed', style);
        expect(split.lang1).toEqual(l1);
        expect(split.lang2).toEqual(l2);
      }
    });
  });

  describe('Leerzeichen-Zeilen (Whitespace-only lines)', () => {
    it('entfernt keine Leerzeichen während des Tippens im prefixed-Stil', () => {
      const merged = mergePartLanguages(['Hello', '   '], ['Hallo', ''], 'prefixed');
      const split = splitPartLanguages(makePart(merged), 2, true, 'prefixed');
      expect(split.lang1).toEqual(['Hello', '   ']);
    });

    it('entfernt keine Leerzeichen während des Tippens im alternating-Stil', () => {
      const merged = mergePartLanguages(['Hello', '   '], ['Hallo', ''], 'alternating');
      const split = splitPartLanguages(makePart(merged), 2, false, 'alternating');
      expect(split.lang1).toEqual(['Hello', '   ']);
      expect(split.lang2).toEqual(['Hallo']);
    });

    it('erhält Leerzeichen in Sprache 2 bei leerer Sprache 1', () => {
      for (const style of ['prefixed', 'alternating'] as const) {
        const merged = mergePartLanguages(['Hello', ''], ['Hallo', '  '], style);
        const split = splitPartLanguages(makePart(merged), 2, style === 'prefixed', style);
        expect(split.lang1).toEqual(['Hello', '']);
        expect(split.lang2).toEqual(['Hallo', '  ']);
      }
    });
  });

  describe('Ungleiche Spalten & kein Zeilen-Springen (Row Shifting)', () => {
    it('Zeile 2 in Sprache 2 springt nicht nach Zeile 1, wenn Zeile 1 von Sprache 2 leer ist (prefixed)', () => {
      const l1 = ['Hello', 'World'];
      const l2 = ['', 'Welt'];
      const merged = mergePartLanguages(l1, l2, 'prefixed');
      expect(merged).toEqual(['Hello', 'World', '##2 Welt']);

      const split = splitPartLanguages(makePart(merged), 2, true, 'prefixed');
      expect(split.lang1).toEqual(['Hello', 'World']);
      expect(split.lang2).toEqual(['', 'Welt']);
    });

    it('Zeile 2 in Sprache 2 springt nicht nach Zeile 1, wenn Zeile 1 von Sprache 2 leer ist (alternating)', () => {
      const l1 = ['Hello', 'World'];
      const l2 = ['', 'Welt'];
      const merged = mergePartLanguages(l1, l2, 'alternating');
      expect(merged).toEqual(['##1 Hello', 'World', 'Welt']);

      const split = splitPartLanguages(makePart(merged), 2, false, 'alternating');
      expect(split.lang1).toEqual(['Hello', 'World']);
      expect(split.lang2).toEqual(['', 'Welt']);
    });

    it('mittlere leere Zeile in Sprache 2 bleibt an exakt derselben Position (prefixed & alternating)', () => {
      const l1 = ['A', 'B', 'C'];
      const l2 = ['1', '', '3'];
      for (const style of ['prefixed', 'alternating'] as const) {
        const merged = mergePartLanguages(l1, l2, style);
        const split = splitPartLanguages(makePart(merged), 2, style === 'prefixed', style);
        expect(split.lang1).toEqual(['A', 'B', 'C']);
        expect(split.lang2).toEqual(['1', '', '3']);
      }
    });

    it('mittlere leere Zeile in Sprache 1 bleibt an exakt derselben Position (prefixed & alternating)', () => {
      const l1 = ['A', '', 'C'];
      const l2 = ['1', '2', '3'];
      for (const style of ['prefixed', 'alternating'] as const) {
        const merged = mergePartLanguages(l1, l2, style);
        const split = splitPartLanguages(makePart(merged), 2, style === 'prefixed', style);
        expect(split.lang1).toEqual(['A', '', 'C']);
        expect(split.lang2).toEqual(['1', '2', '3']);
      }
    });
  });

  describe('Schutz vor Stil-Wechsel während der Bearbeitung (alternating <-> prefixed)', () => {
    it('bleibt im alternating-Stil, selbst wenn eine unpaare ##2-Zeile entsteht', () => {
      const merged = mergePartLanguages(['Hello', ''], ['Hallo', 'Welt'], 'alternating');
      expect(merged).toEqual(['Hello', 'Hallo', '##2 Welt']);

      // Mit explizitem forcedStyle='alternating' wird Hallo NICHT nach lang1 verschoben!
      const split = splitPartLanguages(makePart(merged), 2, false, 'alternating');
      expect(split.style).toBe('alternating');
      expect(split.lang1).toEqual(['Hello', '']);
      expect(split.lang2).toEqual(['Hallo', 'Welt']);
    });

    it('bleibt im prefixed-Stil, selbst wenn Sprache 2 vorübergehend komplett geleert wird', () => {
      const merged = mergePartLanguages(['Zeile 1', 'Zeile 2'], [''], 'prefixed');
      expect(merged).toEqual(['Zeile 1', 'Zeile 2']);

      const split = splitPartLanguages(makePart(merged), 2, true, 'prefixed');
      expect(split.style).toBe('prefixed');
      expect(split.lang1).toEqual(['Zeile 1', 'Zeile 2']);
      expect(split.lang2).toEqual([]);
    });

    it('songUsesPrefixedStyle ignoriert Referenz-Karten (refPartId)', () => {
      const song = createEmptySong();
      song.langCount = 2;
      const refPart = {
        ...makePart(['Unused', '##2 Sollte ignoriert werden'], 'p-ref'),
        refPartId: 'p1',
      } as Part;
      song.parts = [makePart(['Nearer, my God', 'Näher, mein Gott'], 'p1'), refPart];

      expect(songUsesPrefixedStyle(song)).toBe(false);
      expect(detectSongBilingualStyle(song)).toBe('alternating');
      expect(isSongBilingual(song)).toBe(true);
    });
  });

  describe('SongBeamer-Steuerzeilen & Präfixe (#H, #0, #C, --, --A, #1/#2, ##2)', () => {
    it('erkennt Steuerzeilen korrekt', () => {
      expect(isControlLine('#H Regieanweisung')).toBe(true);
      expect(isControlLine('#0 Untertitel')).toBe(true);
      expect(isControlLine('#C Links ausgerichtet')).toBe(true);
      expect(isControlLine('--')).toBe(true);
      expect(isControlLine('--A')).toBe(true);
      expect(isControlLine('--a')).toBe(true);
      expect(isControlLine('Normaler Liedtext')).toBe(false);
    });

    it('erhält #H, #0, #C, -- und --A im Rundlauf ohne ungültige ##1-Präfixe', () => {
      const lines = [
        '#H Hinweis: ruhig begleiten',
        '#0 Strophe 1',
        'Noch will das alte unsre Herzen quälen',
        'Still the old year would try to torment our hearts',
        '--',
        'Ach Herr, gib unsern aufgeschreckten Seelen',
        'Oh Lord, give to our frightened souls',
        '--A',
        '#C Zusatzzeile',
      ];
      const split = splitPartLanguages(makePart(lines), 2, false, 'alternating');
      expect(split.lang1).toEqual([
        '#H Hinweis: ruhig begleiten',
        '#0 Strophe 1',
        'Noch will das alte unsre Herzen quälen',
        '--',
        'Ach Herr, gib unsern aufgeschreckten Seelen',
        '--A',
        '#C Zusatzzeile',
      ]);
      expect(split.lang2).toEqual([
        '',
        '',
        'Still the old year would try to torment our hearts',
        '',
        'Oh Lord, give to our frightened souls',
        '',
        '',
      ]);

      const merged = mergePartLanguages(split.lang1, split.lang2, 'alternating');
      expect(merged).toEqual(lines);
    });

    it('liest explizite #1/#2-Paare korrekt in dieselbe Zeile ein', () => {
      const lines = ['#1 Amazing grace', '#2 Es klingt zu gut', '#1 How sweet the sound', '#2 Wie süß der Klang'];
      const splitAlt = splitPartLanguages(makePart(lines), 2, false, 'alternating');
      expect(splitAlt.lang1).toEqual(['Amazing grace', 'How sweet the sound']);
      expect(splitAlt.lang2).toEqual(['Es klingt zu gut', 'Wie süß der Klang']);

      const splitPref = splitPartLanguages(makePart(lines), 2, true, 'prefixed');
      expect(splitPref.lang1).toEqual(['Amazing grace', 'How sweet the sound']);
      expect(splitPref.lang2).toEqual(['Es klingt zu gut', 'Wie süß der Klang']);
    });
  });
});

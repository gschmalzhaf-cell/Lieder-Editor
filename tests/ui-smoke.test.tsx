import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { createElement } from 'react';
import App from '../src/App';
import RestoreScreen from '../src/ui/RestoreScreen';
import Preview from '../src/ui/Preview';
import Editor from '../src/ui/Editor';
import {
  createEmptySong,
  mergePartLanguages,
  repeatPartAsReference,
  serializeSong,
  splitPartLanguages,
} from '../src/sng';
import type { Song } from '../src/sng';

function mockHistory(song: Song) {
  return {
    song,
    commit: () => {},
    undo: () => {},
    redo: () => {},
    canUndo: false,
    canRedo: false,
    reset: () => {},
  };
}

describe('Oberfläche (Smoke-Tests)', () => {
  it('Startseite rendert ohne Fehler und zeigt beide großen Knöpfe', () => {
    const html = renderToString(createElement(App));
    expect(html).toContain('Neues Lied');
    expect(html).toContain('Datei öffnen');
    expect(html).toContain('Lieder-Editor');
  });

  it('Wiederherstellen-Ansicht zeigt gespeicherten Titel und Anzahl der Teile', () => {
    const html = renderToString(
      createElement(RestoreScreen, {
        title: 'Näher, mein Gott, zu Dir',
        partCount: 4,
        onContinue: () => {},
        onNewStart: () => {},
      }),
    );
    expect(html).toContain('Ungespeicherte Änderungen wiederherstellen?');
    expect(html).toContain('Näher, mein Gott, zu Dir');
    expect(html).toContain('4 Teile');
    expect(html).toContain('Weiter bearbeiten');
    expect(html).toContain('Neu beginnen');
  });

  it('Vorschau formatiert <b>/<i>, blendet #H aus und zeigt Lesbarkeitstipp ab 9 Zeilen', () => {
    const longLines = Array.from({ length: 9 }, (_, i) => `Zeile ${i + 1}`);
    const html = renderToString(
      createElement(Preview, {
        parts: [
          {
            id: 'p1',
            type: 'strophe',
            name: 'Vers 1',
            lines: ['#H Nur für Bediener', '<b>Lobe</b> den <i>Herrn</i>', ...longLines],
            origin: 'neu',
          },
        ],
        index: 0,
        onNavigate: () => {},
      }),
    );
    expect(html).toContain('vorschau-rahmen');
    expect(html).toContain('<strong>Lobe</strong>');
    expect(html).toContain('<em>Herrn</em>');
    expect(html).not.toContain('Nur für Bediener');
    expect(html).toContain('4 bis 6 Zeilen am besten lesbar');
  });

  it('Editor rendert Kopfdaten, Karten, Hinzufügen-Knöpfe und Sicherungshinweis', () => {
    const song = createEmptySong();
    song.header.title = 'Mein Testlied';
    song.parts.push({
      id: 'p1',
      type: 'weiterer',
      name: '$$M=Solo Gitarre',
      lines: ['Erste Zeile'],
      origin: 'datei',
    });
    const html = renderToString(
      createElement(Editor, {
        history: mockHistory(song),
        onExit: () => {},
      }),
    );
    expect(html).toContain('Im Browser gesichert');
    expect(html).toContain('Solo Gitarre');
    // Leitprinzip: $$M= darf niemals sichtbar in der Oberfläche auftauchen
    expect(html).not.toContain('$$M=');
    expect(html).toContain('Strophe hinzufügen');
    expect(html).toContain('Refrain hinzufügen');
    expect(html).toContain('Weiteres Teil');
  });

  it('Editor zeigt Abspielreihenfolge (VerseOrder) und zweisprachige Eingabefelder ohne Roh-Präfixe', () => {
    const song = createEmptySong();
    song.header.title = 'Zweisprachiges Lied';
    song.header.key = 'Bbm';
    song.header.timeSignature = '4/4';
    song.langCount = 2;
    song.verseOrder = ['Vers 1', 'Refrain', 'Vers 1'];
    song.parts.push(
      {
        id: 'p1',
        type: 'strophe',
        name: 'Vers 1',
        lines: ['Amazing grace', '##2 Es klingt zu gut'],
        origin: 'datei',
      },
      {
        id: 'p2',
        type: 'refrain',
        name: 'Refrain',
        lines: ['My chains are gone', '##2 Die Ketten los'],
        origin: 'datei',
      },
    );
    const html = renderToString(
      createElement(Editor, {
        history: mockHistory(song),
        onExit: () => {},
      }),
    );
    expect(html).toContain('Abspielreihenfolge');
    expect(html).toContain('Sprache 1');
    expect(html).toContain('Sprache 2 (Übersetzung)');
    expect(html).toContain('Titel (2. Sprache, freiwillig)');
    expect(html).toContain('2 ausgefüllt');
    // Leitprinzip: ##2 darf niemals sichtbar im Textfeld erscheinen
    expect(html).not.toContain('##2');
  });

  it('Editor zeigt Korrektur-Hinweis bei #LangCount=1 mit ##2 und benennt Fortsetzungsfolien klar', () => {
    const song = createEmptySong();
    song.header.title = 'Kirchenlied';
    song.langCount = 1;
    song.parts.push(
      {
        id: 'p1',
        type: 'strophe',
        name: 'Verse 1',
        lines: ['Line 1', '##2 Zeile 1'],
        origin: 'datei',
      },
      {
        id: 'p2',
        type: 'weiterer',
        name: null,
        lines: ['Line 2', '##2 Zeile 2'],
        origin: 'datei',
      },
    );
    const html = renderToString(
      createElement(Editor, {
        history: mockHistory(song),
        onExit: () => {},
      }),
    );
    expect(html).toContain('Auf 2 Sprachen korrigieren');
    expect(html).toContain('Strophe 1 · Folie 2');
    expect(html).toContain('Fortsetzung');
  });

  it('Snippet-Pool: Wiederholung ist ausgegraut, schreibgeschützt, live synchron und wird nur einmal in .sng exportiert', () => {
    const base = createEmptySong();
    base.header.title = 'Lobpreislied';
    base.parts = [
      { id: 'v1', type: 'strophe', name: 'Vers 1', lines: ['Strophe eins'], origin: 'neu' },
      { id: 'r1', type: 'refrain', name: 'Refrain', lines: ['Halleluja, lobt den Herrn'], origin: 'neu' },
    ];

    const { song: repeated } = repeatPartAsReference(base, 1);
    expect(repeated.parts).toHaveLength(3);
    expect(repeated.parts[2].refPartId).toBe('r1');

    const html = renderToString(
      createElement(Editor, {
        history: mockHistory(repeated),
        onExit: () => {},
      }),
    );
    expect(html).toContain('karte--wiederholung');
    expect(html).toContain('karten-text--nur-lesen');
    expect(html).toContain('Wiederholung aus Snippet-Pool – nur lesbar');
    expect(html).toContain('Original bearbeiten');
    expect(html).toMatch(/\breadonly\b/i);
    expect(html).toContain('aria-readonly="true"');

    // Änderung am Original-Refrain aktualisiert die Wiederholungs-Karte und Vorschau sofort live
    const updated: Song = {
      ...repeated,
      parts: repeated.parts.map((p) =>
        p.id === 'r1' ? { ...p, lines: ['Geänderter Refrain-Text'] } : p,
      ),
    };
    const updatedHtml = renderToString(
      createElement(Editor, {
        history: mockHistory(updated),
        onExit: () => {},
      }),
    );
    const occurrences = updatedHtml.split('Geänderter Refrain-Text').length - 1;
    expect(occurrences).toBeGreaterThanOrEqual(2);

    const previewHtml = renderToString(
      createElement(Preview, {
        parts: updated.parts,
        index: 2,
        onNavigate: () => {},
      }),
    );
    expect(previewHtml).toContain('Geänderter Refrain-Text');

    // Export schreibt den Refrain-Text nur EINMAL in den Body und setzt #VerseOrder
    const sng = serializeSong(updated);
    expect(sng).toContain('#VerseOrder=Vers 1,Refrain,Refrain');
    expect(sng.split('Geänderter Refrain-Text').length - 1).toBe(1);
  });

  it('Editor bietet Ein-Klick-Verknüpfung für doppelt vorhandene benannte Teile aus älteren Dateien', () => {
    const song = createEmptySong();
    song.header.title = 'Altes Lied';
    song.parts = [
      { id: 'r1', type: 'refrain', name: 'Refrain', lines: ['Gleicher Text'], origin: 'datei' },
      { id: 'v1', type: 'strophe', name: 'Vers 1', lines: ['Strophe 1'], origin: 'datei' },
      { id: 'r2', type: 'refrain', name: 'Refrain', lines: ['Gleicher Text'], origin: 'datei' },
    ];
    const html = renderToString(
      createElement(Editor, {
        history: mockHistory(song),
        onExit: () => {},
      }),
    );
    expect(html).toContain('Doppelte Teile erkannt');
    expect(html).toContain('Doppelte Teile verknüpfen');
  });

  it('Zweisprachige Karten erhalten Leerzeilen, ungleiche Spalten und rendern Wiederholungen schreibgeschützt', () => {
    const song = createEmptySong();
    song.header.title = 'Bilingual Pool';
    song.langCount = 2;
    const mergedLines = mergePartLanguages(
      ['Line 1', '', '', 'Line 4', ''],
      ['', '', '', 'Zeile 4', ''],
      'alternating',
    );
    song.parts = [
      { id: 'r1', type: 'refrain', name: 'Refrain', lines: mergedLines, origin: 'neu' },
    ];
    const { song: withRef } = repeatPartAsReference(song, 0);

    // Split behält alle Leerzeilen und die Position von Zeile 4 exakt bei
    const split = splitPartLanguages(withRef.parts[0], 2, false, 'alternating');
    expect(split.lang1).toEqual(['Line 1', '', '', 'Line 4', '']);
    expect(split.lang2).toEqual(['', '', '', 'Zeile 4', '']);

    const html = renderToString(
      createElement(Editor, {
        history: mockHistory(withRef),
        onExit: () => {},
      }),
    );
    expect(html).toContain('sprachen-gitter');
    expect(html).toContain('karte--wiederholung');
    expect(html).toContain('karten-text--nur-lesen');
    expect(html).not.toContain('##1');
    expect(html).not.toContain('##2');
  });
});

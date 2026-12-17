import type { Part, Song } from './types';

export type BilingualStyle = 'alternating' | 'prefixed';

export interface SplitLanguages {
  lang1: string[];
  lang2: string[];
  style: BilingualStyle;
}

const LANG1_PREFIX = /^(##1 |#1 )/i;
const LANG2_PREFIX = /^(##2 |#2 )/i;
const CONTROL_PREFIX = /^#(H|0|C) /i;

/** Prüft, ob eine Zeile eine SongBeamer-Steuerzeile ist (`#H `, `#0 `, `#C `, `--`, `--A`). */
export function isControlLine(line: string): boolean {
  if (CONTROL_PREFIX.test(line)) return true;
  const trimmed = line.trim();
  return trimmed === '--' || trimmed === '--A' || trimmed === '--a';
}

/** Prüft, ob eine Zeile explizit Sprache 2 markiert (`##2 ` oder `#2 `). */
export function hasExplicitLang2(lines: string[]): boolean {
  return lines.some((line) => LANG2_PREFIX.test(line));
}

/** Prüft, ob das Lied explizite `##2 `/`#2 `-Präfixe verwendet (z. B. ChurchTools-Export). */
export function songUsesPrefixedStyle(song: Song): boolean {
  return song.parts.some(
    (part) => !(part as { refPartId?: string }).refPartId && hasExplicitLang2(part.lines),
  );
}

/** Ermittelt den primären Zweisprachig-Stil eines Liedes (einmalig beim Laden/Umschalten). */
export function detectSongBilingualStyle(song: Song): BilingualStyle {
  if (song.langCount < 2) return 'prefixed';
  return songUsesPrefixedStyle(song) ? 'prefixed' : 'alternating';
}

/** Prüft, ob ein Lied zweisprachig ist (über #LangCount >= 2 oder ##2/#2-Zeilen). */
export function isSongBilingual(song: Song): boolean {
  if (song.langCount >= 2) return true;
  return songUsesPrefixedStyle(song);
}

/**
 * Zerlegt die Textzeilen einer Karte in Sprache 1 und Sprache 2,
 * ohne dass der Benutzer jemals `##2 ` oder `#1 ` sehen oder tippen muss.
 *
 * - Erhält führende, nachfolgende und mehrfache Leerzeilen sowie Leerzeichen-Zeilen exakt.
 * - Verhindert Zeilenverschiebungen zwischen Sprache 1 und Sprache 2 bei ungleichen Spalten.
 * - Akzeptiert optional `forcedStyle`, damit ein laufendes Bearbeiten niemals den Stil
 *   zwischen `alternating` und `prefixed` umschaltet.
 */
export function splitPartLanguages(
  part: Part,
  langCount: number,
  songUsesPrefixed = false,
  forcedStyle?: BilingualStyle,
): SplitLanguages {
  const lines = part.lines;
  const explicitLang2 = hasExplicitLang2(lines);
  const style: BilingualStyle =
    forcedStyle ?? (explicitLang2 || songUsesPrefixed || langCount < 2 ? 'prefixed' : 'alternating');

  if (style === 'prefixed') {
    // Einsprachige Folie (ohne ##2) in einem ##2-Lied oder bei #LangCount < 2:
    // Alle Zeilen bleiben vollständig in Sprache 1 und werden nicht abwechselnd zerrissen.
    if (!explicitLang2) {
      return {
        lang1: lines.map((l) => l.replace(LANG1_PREFIX, '')),
        lang2: [],
        style: 'prefixed',
      };
    }

    const lang1: string[] = [];
    const lang2: string[] = [];

    for (const raw of lines) {
      if (raw === '') {
        while (lang1.length < lang2.length) lang1.push('');
        while (lang2.length < lang1.length) lang2.push('');
        lang1.push('');
        lang2.push('');
        continue;
      }
      if (isControlLine(raw)) {
        while (lang1.length < lang2.length) lang1.push('');
        while (lang2.length < lang1.length) lang2.push('');
        lang1.push(raw);
        lang2.push('');
        continue;
      }
      if (LANG2_PREFIX.test(raw)) {
        while (lang1.length <= lang2.length) lang1.push('');
        lang2.push(raw.replace(LANG2_PREFIX, ''));
      } else if (LANG1_PREFIX.test(raw)) {
        while (lang2.length < lang1.length) lang2.push('');
        lang1.push(raw.replace(LANG1_PREFIX, ''));
      } else {
        while (lang2.length < lang1.length) lang2.push('');
        lang1.push(raw);
      }
    }
    return { lang1, lang2, style: 'prefixed' };
  }

  const lang1: string[] = [];
  const lang2: string[] = [];
  let nextLang: 1 | 2 = 1;

  for (const raw of lines) {
    if (raw === '') {
      while (lang1.length < lang2.length) lang1.push('');
      while (lang2.length < lang1.length) lang2.push('');
      lang1.push('');
      lang2.push('');
      nextLang = 1;
      continue;
    }
    if (isControlLine(raw)) {
      while (lang1.length < lang2.length) lang1.push('');
      while (lang2.length < lang1.length) lang2.push('');
      lang1.push(raw);
      lang2.push('');
      nextLang = 1;
      continue;
    }
    if (LANG1_PREFIX.test(raw)) {
      while (lang2.length < lang1.length) lang2.push('');
      lang1.push(raw.replace(LANG1_PREFIX, ''));
      nextLang = 1;
    } else if (LANG2_PREFIX.test(raw)) {
      while (lang1.length <= lang2.length) lang1.push('');
      lang2.push(raw.replace(LANG2_PREFIX, ''));
      nextLang = 1;
    } else if (nextLang === 1) {
      while (lang2.length < lang1.length) lang2.push('');
      lang1.push(raw);
      nextLang = 2;
    } else {
      lang2.push(raw);
      nextLang = 1;
    }
  }
  return { lang1, lang2, style: 'alternating' };
}

/**
 * Führt Sprache 1 und Sprache 2 wieder sauber ins SongBeamer-Zeilenformat zusammen.
 * - `alternating`: Standard bei `#LangCount=2` (Zeile 1, Zeile 2 im Wechsel;
 *   bei ungleicher Zeilenanzahl wird `##1 ` / `##2 ` gesetzt, damit nichts verrutscht).
 * - `prefixed`: ChurchTools-Stil mit `##2 ` vor jeder Zeile der 2. Sprache.
 * - Steuerzeilen (`#H `, `#0 `, `#C `, `--`, `--A`) bleiben unpräfigiert erhalten.
 */
export function mergePartLanguages(
  lang1: string[],
  lang2: string[],
  style: BilingualStyle = 'alternating',
): string[] {
  const len = Math.max(lang1.length, lang2.length);
  const out: string[] = [];

  for (let i = 0; i < len; i += 1) {
    const l1 = lang1[i] ?? '';
    const l2 = lang2[i] ?? '';
    const empty1 = l1 === '';
    const empty2 = l2 === '';

    if (empty1 && empty2) {
      out.push('');
      continue;
    }

    if (isControlLine(l1)) {
      out.push(l1);
      if (!empty2) {
        out.push(isControlLine(l2) ? l2 : `##2 ${l2}`);
      }
      continue;
    }

    if (empty1 && isControlLine(l2)) {
      out.push(l2);
      continue;
    }

    if (style === 'prefixed') {
      if (!empty1) out.push(l1);
      if (!empty2) out.push(`##2 ${l2}`);
    } else {
      if (!empty1 && !empty2) {
        out.push(l1);
        out.push(l2);
      } else if (!empty1) {
        out.push(`##1 ${l1}`);
      } else {
        out.push(`##2 ${l2}`);
      }
    }
  }

  return out;
}

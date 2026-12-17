import { cleanSectionName, nameForNewPart, resolvePartContext } from './names';
import { nextPartId } from './types';
import type { Part, Song } from './types';

/** Prüft, ob ein Teil eine schreibgeschützte Wiederholung (Snippet-Referenz) ist. */
export function isReferencePart(part: Part): boolean {
  return typeof part.refPartId === 'string' && part.refPartId !== '';
}

/**
 * Löst eine Snippet-Referenz auf den zugrundeliegenden Original-Teil auf.
 * Schützt gegen fehlende Ziele und zyklische Verweise.
 */
export function resolvePart(parts: Part[], part: Part): Part {
  if (!isReferencePart(part)) return part;
  const byId = new Map<string, Part>();
  for (const p of parts) byId.set(p.id, p);

  const visited = new Set<string>([part.id]);
  let current: Part = part;
  while (isReferencePart(current)) {
    const targetId = current.refPartId as string;
    if (visited.has(targetId)) break;
    const target = byId.get(targetId);
    if (!target) break;
    visited.add(targetId);
    current = target;
  }
  return current;
}

/** Liefert die effektiven Textzeilen eines Teils (bei Wiederholungen live vom Original). */
export function getPartLines(parts: Part[], part: Part): string[] {
  return resolvePart(parts, part).lines;
}

/** Liefert alle eindeutigen Original-Snippets (ohne Wiederholungs-Referenzen). */
export function getUniqueSnippets(parts: Part[]): Part[] {
  return parts.filter((p) => !isReferencePart(p));
}

function normalizedCleanName(raw: string | null): string {
  return cleanSectionName(raw).trim().toLowerCase();
}

/** Findet den Index des übergeordneten benannten Original-Teils einer Fortsetzungsfolie. */
function findNamedParentIndex(parts: Part[], index: number): number {
  for (let j = index - 1; j >= 0; j -= 1) {
    const prev = parts[j];
    if (isReferencePart(prev)) continue;
    if (prev.name !== null && prev.name.trim() !== '') {
      return j;
    }
  }
  return -1;
}

/**
 * Ermittelt den End-Index einer zusammenhängenden benannten Sektion inkl.
 * unmittelbar folgender unbenannter Fortsetzungsfolien.
 */
function findSectionGroupEnd(parts: Part[], startIndex: number): number {
  let end = startIndex;
  for (let j = startIndex + 1; j < parts.length; j += 1) {
    const next = parts[j];
    if (isReferencePart(next)) break;
    if (next.name !== null && next.name.trim() !== '') break;
    end = j;
  }
  return end;
}

/**
 * Gruppiert kanonische Snippets zusammen mit ihren unmittelbar folgenden
 * unbenannten Fortsetzungsfolien.
 */
interface CanonicalGroup {
  head: Part;
  continuations: Part[];
}

function collectCanonicalGroups(parts: Part[]): CanonicalGroup[] {
  const groups: CanonicalGroup[] = [];
  for (const part of parts) {
    if (isReferencePart(part)) continue;
    const hasName = part.name !== null && part.name.trim() !== '';
    if (!hasName && groups.length > 0 && groups[groups.length - 1].head.name !== null && groups[groups.length - 1].head.name!.trim() !== '') {
      groups[groups.length - 1].continuations.push(part);
    } else {
      groups.push({ head: part, continuations: [] });
    }
  }
  return groups;
}

/**
 * Leitet die Abspielreihenfolge (`#VerseOrder`) aus der aktuellen Teile-Liste ab.
 * Verwendet die bereinigten Abschnittsnamen (ohne `$$M=`) und überspringt
 * unbenannte Fortsetzungsfolien, da SongBeamer diese automatisch zur vorherigen
 * benannten Sektion abspielt.
 */
export function deriveVerseOrderFromParts(parts: Part[]): string[] {
  const order: string[] = [];
  for (const part of parts) {
    if (isReferencePart(part)) {
      const source = resolvePart(parts, part);
      const clean = cleanSectionName(source.name).trim();
      if (clean !== '') order.push(clean);
    } else if (part.name !== null && part.name.trim() !== '') {
      const clean = cleanSectionName(part.name).trim();
      if (clean !== '') order.push(clean);
    }
  }
  return order;
}

function createReferencePart(canonical: Part): Part {
  return {
    id: nextPartId(),
    type: canonical.type,
    name: canonical.name,
    lines: [],
    origin: 'wiederholung',
    refPartId: canonical.id,
  };
}

/**
 * Erweitert eine beim Öffnen gelesene `#VerseOrder` für die Editor-Ansicht in
 * eine Teile-Liste mit schreibgeschützten Wiederholungs-Karten (`refPartId`),
 * ohne `parseSong` oder den unveränderten Datei-Rundlauf zu verändern.
 *
 * - Gibt `song.parts` unverändert zurück, wenn keine `#VerseOrder` vorliegt,
 *   bereits Referenzen existieren oder die `#VerseOrder` exakt der einfachen
 *   Reihenfolge der Original-Teile ohne Wiederholungen entspricht.
 * - Teile aus dem Body, die nicht in `#VerseOrder` vorkommen (z. B. unbenannte
 *   Folien oder ungenutzte Teile), bleiben am Ende erhalten, damit nichts verloren geht.
 */
export function expandVerseOrderToParts(song: Song): Part[] {
  if (song.verseOrder.length === 0) return song.parts;
  if (song.parts.some(isReferencePart)) return song.parts;

  const currentOrder = deriveVerseOrderFromParts(song.parts);
  const sameOrder =
    song.verseOrder.length === currentOrder.length &&
    song.verseOrder.every(
      (entry, idx) => normalizedCleanName(entry) === normalizedCleanName(currentOrder[idx]),
    );
  if (sameOrder) return song.parts;

  const groups = collectCanonicalGroups(song.parts);
  const byName = new Map<string, CanonicalGroup>();
  for (const group of groups) {
    const key = normalizedCleanName(group.head.name);
    if (key !== '' && !byName.has(key)) {
      byName.set(key, group);
    }
  }

  const placedHeadIds = new Set<string>();
  const result: Part[] = [];

  for (const entry of song.verseOrder) {
    const key = normalizedCleanName(entry);
    const group = byName.get(key);
    if (!group) continue;
    if (!placedHeadIds.has(group.head.id)) {
      placedHeadIds.add(group.head.id);
      result.push(group.head, ...group.continuations);
    } else {
      result.push(createReferencePart(group.head));
    }
  }

  // Nicht in #VerseOrder referenzierte Original-Teile anhängen, damit kein Text verschwindet
  for (const group of groups) {
    if (!placedHeadIds.has(group.head.id)) {
      placedHeadIds.add(group.head.id);
      result.push(group.head, ...group.continuations);
    }
  }

  return result;
}

/**
 * Synchronisiert `song.parts` und `song.verseOrder`, wenn der Nutzer die
 * Abspielreihenfolge in der `VerseOrderBar` ändert.
 *
 * - Bei leerer `nextOrder` werden alle Wiederholungs-Referenzen entfernt; alle
 *   Original-Snippets bleiben vollständig erhalten.
 * - Bei gesetzter `nextOrder` wird das erste Vorkommen jedes Snippets als Original
 *   (inkl. Fortsetzungsfolien) platziert und jedes weitere Vorkommen als
 *   `refPartId`-Referenz (möglichst unter Wiederverwendung bestehender Referenz-IDs).
 * - Nicht in `nextOrder` enthaltene Snippets bleiben am Ende im Pool erhalten.
 */
export function syncPartsWithVerseOrder(song: Song, nextOrder: string[]): Song {
  const groups = collectCanonicalGroups(song.parts);

  if (nextOrder.length === 0) {
    const canonicalOnly = song.parts.filter((p) => !isReferencePart(p));
    return {
      ...song,
      parts: canonicalOnly,
      verseOrder: [],
      headerDirty: true,
    };
  }

  const byName = new Map<string, CanonicalGroup>();
  for (const group of groups) {
    const key = normalizedCleanName(group.head.name);
    if (key !== '' && !byName.has(key)) {
      byName.set(key, group);
    }
  }

  // Bestehende Referenz-IDs je Snippet-ID für stabile React-Keys wiederverwenden
  const existingRefsByTarget = new Map<string, Part[]>();
  for (const part of song.parts) {
    if (!isReferencePart(part)) continue;
    const targetId = resolvePart(song.parts, part).id;
    const list = existingRefsByTarget.get(targetId) ?? [];
    list.push(part);
    existingRefsByTarget.set(targetId, list);
  }

  const placedHeadIds = new Set<string>();
  const nextParts: Part[] = [];

  for (const entry of nextOrder) {
    const key = normalizedCleanName(entry);
    const group = byName.get(key);
    if (!group) continue;
    if (!placedHeadIds.has(group.head.id)) {
      placedHeadIds.add(group.head.id);
      nextParts.push(group.head, ...group.continuations);
    } else {
      const reusable = existingRefsByTarget.get(group.head.id)?.shift();
      if (reusable) {
        nextParts.push({
          ...reusable,
          type: group.head.type,
          name: group.head.name,
          lines: [],
          origin: 'wiederholung',
          refPartId: group.head.id,
        });
      } else {
        nextParts.push(createReferencePart(group.head));
      }
    }
  }

  for (const group of groups) {
    if (!placedHeadIds.has(group.head.id)) {
      placedHeadIds.add(group.head.id);
      nextParts.push(group.head, ...group.continuations);
    }
  }

  return {
    ...song,
    parts: nextParts,
    verseOrder: nextOrder,
    headerDirty: true,
  };
}

/**
 * Fügt eine schreibgeschützte Wiederholung (`refPartId`) für den Teil an `index` hinzu.
 *
 * - Ist der Teil bereits eine Wiederholung, verweist die neue Wiederholung direkt
 *   auf das Original-Snippet (keine Referenz-Kette).
 * - Ist der Teil eine unbenannte Fortsetzungsfolie, wird deren übergeordnete
 *   benannte Sektion wiederholt und hinter deren letzter Fortsetzungsfolie eingefügt.
 * - Ist der Teil ein eigenständiger unbenannter Teil, bekommt er automatisch einen
 *   Namen zugewiesen, damit `#VerseOrder` ihn in SongBeamer eindeutig adressieren kann.
 * - Aktualisiert `song.verseOrder` und setzt `headerDirty: true`.
 */
export function repeatPartAsReference(
  song: Song,
  index: number,
): { song: Song; newPartId: string | null } {
  if (index < 0 || index >= song.parts.length) {
    return { song, newPartId: null };
  }

  const nextParts = [...song.parts];
  const target = nextParts[index];
  let canonical: Part;
  let insertAt = index + 1;

  if (isReferencePart(target)) {
    canonical = resolvePart(nextParts, target);
  } else {
    const ctx = resolvePartContext(nextParts, index);
    if (ctx.isContinuation) {
      const parentIdx = findNamedParentIndex(nextParts, index);
      if (parentIdx < 0) return { song, newPartId: null };
      canonical = nextParts[parentIdx];
      insertAt = findSectionGroupEnd(nextParts, parentIdx) + 1;
    } else {
      if (target.name === null || target.name.trim() === '') {
        const autoName = nameForNewPart(target.type, getUniqueSnippets(nextParts));
        const namedTarget: Part = {
          ...target,
          name: autoName,
          origin: target.origin === 'datei' ? 'neu' : target.origin,
        };
        nextParts[index] = namedTarget;
        canonical = namedTarget;
      } else {
        canonical = target;
      }
      insertAt = findSectionGroupEnd(nextParts, index) + 1;
    }
  }

  const ref = createReferencePart(canonical);
  nextParts.splice(insertAt, 0, ref);

  const nextVerseOrder = deriveVerseOrderFromParts(nextParts);

  return {
    song: {
      ...song,
      parts: nextParts,
      verseOrder: nextVerseOrder,
      headerDirty: true,
    },
    newPartId: ref.id,
  };
}

/**
 * Löscht einen Teil an `index` aus `parts`:
 * - Bei einer Wiederholung (`refPartId`) wird nur diese Referenz entfernt.
 * - Bei einem Original-Snippet, auf das noch Wiederholungen verweisen, wird die
 *   erste verbleibende Wiederholung zum neuen Original-Snippet befördert (übernimmt
 *   Text, Name, Typ), und alle übrigen Wiederholungen werden auf dessen ID umgehängt.
 * - Berechnet `verseOrder` neu (leer, falls keine Wiederholungen mehr existieren).
 */
export function deletePartWithPromotion(
  parts: Part[],
  index: number,
): { parts: Part[]; verseOrder: string[]; promotedId: string | null } {
  if (index < 0 || index >= parts.length) {
    return {
      parts,
      verseOrder: parts.some(isReferencePart) ? deriveVerseOrderFromParts(parts) : [],
      promotedId: null,
    };
  }

  const target = parts[index];
  if (isReferencePart(target)) {
    const nextParts = parts.filter((_, i) => i !== index);
    return {
      parts: nextParts,
      verseOrder: nextParts.some(isReferencePart) ? deriveVerseOrderFromParts(nextParts) : [],
      promotedId: null,
    };
  }

  const remainingRefs = parts.filter((p, i) => i !== index && p.refPartId === target.id);
  if (remainingRefs.length === 0) {
    const nextParts = parts.filter((_, i) => i !== index);
    return {
      parts: nextParts,
      verseOrder: nextParts.some(isReferencePart) ? deriveVerseOrderFromParts(nextParts) : [],
      promotedId: null,
    };
  }

  const promoted = remainingRefs[0];
  const promotedId = promoted.id;

  const nextParts: Part[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    if (i === index) continue;
    const p = parts[i];
    if (p.id === promotedId) {
      nextParts.push({
        id: p.id,
        type: target.type,
        name: target.name,
        lines: [...target.lines],
        origin: target.origin === 'datei' ? 'datei' : 'neu',
      });
    } else if (p.refPartId === target.id) {
      nextParts.push({
        ...p,
        refPartId: promotedId,
      });
    } else {
      nextParts.push(p);
    }
  }

  return {
    parts: nextParts,
    verseOrder: nextParts.some(isReferencePart) ? deriveVerseOrderFromParts(nextParts) : [],
    promotedId,
  };
}

function normalizedLinesSignature(lines: string[]): string {
  const copy = [...lines];
  while (copy.length > 0 && copy[copy.length - 1].trim() === '') {
    copy.pop();
  }
  return copy.join('\n');
}

export interface DuplicateNamedPartGroup {
  originalId: string;
  duplicateIds: string[];
  name: string;
}

/**
 * Findet in älteren `.sng`-Dateien identisch duplizierte benannte Teile
 * (gleicher bereinigter Name und inhaltsgleicher Text, ohne Fortsetzungsfolien),
 * damit sie dem Nutzer per Klick als Snippet-Pool-Wiederholung verknüpft werden können.
 */
export function findExactDuplicateNamedParts(parts: Part[]): DuplicateNamedPartGroup[] {
  const groups = collectCanonicalGroups(parts);
  const firstByKey = new Map<string, { part: Part; sig: string }>();
  const duplicatesByOriginal = new Map<string, DuplicateNamedPartGroup>();

  for (const group of groups) {
    // Sektionen mit Fortsetzungsfolien nicht blind zusammenführen
    if (group.continuations.length > 0) continue;
    const part = group.head;
    const clean = cleanSectionName(part.name).trim();
    if (clean === '') continue;
    const key = clean.toLowerCase();
    const sig = normalizedLinesSignature(part.lines);

    const first = firstByKey.get(key);
    if (!first) {
      firstByKey.set(key, { part, sig });
    } else if (first.sig === sig) {
      const existing = duplicatesByOriginal.get(first.part.id);
      if (existing) {
        existing.duplicateIds.push(part.id);
      } else {
        duplicatesByOriginal.set(first.part.id, {
          originalId: first.part.id,
          duplicateIds: [part.id],
          name: clean,
        });
      }
    }
  }

  return Array.from(duplicatesByOriginal.values());
}

/**
 * Wandelt identische benannte Duplikate (z. B. mehrfach ausgeschriebene Refrains
 * aus älteren `.sng`-Dateien) in schreibgeschützte Snippet-Pool-Referenzen um
 * und erzeugt die passende `#VerseOrder`.
 */
export function deduplicateNamedPartsToPool(song: Song): Song {
  const dupGroups = findExactDuplicateNamedParts(song.parts);
  if (dupGroups.length === 0) return song;

  const dupToOriginal = new Map<string, string>();
  for (const g of dupGroups) {
    for (const dupId of g.duplicateIds) {
      dupToOriginal.set(dupId, g.originalId);
    }
  }

  const nextParts = song.parts.map((part) => {
    const originalId = dupToOriginal.get(part.id);
    if (!originalId) return part;
    return {
      id: part.id,
      type: part.type,
      name: part.name,
      lines: [],
      origin: 'wiederholung' as const,
      refPartId: originalId,
    };
  });

  return {
    ...song,
    parts: nextParts,
    verseOrder: deriveVerseOrderFromParts(nextParts),
    headerDirty: true,
  };
}

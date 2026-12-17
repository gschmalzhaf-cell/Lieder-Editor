import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import type { SongHistory } from '../state/history';
import { clearStand } from '../state/storage';
import {
  WEITERE_TEILE,
  cleanSectionName,
  deduplicateNamedPartsToPool,
  deletePartWithPromotion,
  deriveVerseOrderFromParts,
  detectSongBilingualStyle,
  encodeSong,
  findExactDuplicateNamedParts,
  getPartLines,
  getUniqueSnippets,
  isReferencePart,
  isSongBilingual,
  nameForNewPart,
  nextPartId,
  repeatPartAsReference,
  resolvePart,
  resolvePartContext,
  sngFilename,
  songUsesPrefixedStyle,
  syncPartsWithVerseOrder,
  validateSongDetailed,
} from '../sng';
import type { BilingualStyle, HeaderFields, Part, PartType, Song, ValidationIssue } from '../sng';
import HeaderForm from './HeaderForm';
import {
  IconCheck,
  IconChevronDown,
  IconLink,
  IconMusic,
  IconPlus,
  IconRedo,
  IconSave,
  IconUndo,
} from './Icons';
import PartCard from './PartCard';
import Preview from './Preview';
import VerseOrderBar from './VerseOrderBar';

interface Props {
  history: SongHistory;
  onExit: () => void;
}

export default function Editor({ history, onExit }: Props) {
  const { song, commit, undo, redo, canUndo, canRedo } = history;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ id: string; target: 'text' | 'name' } | null>(
    null,
  );
  const [saveIssues, setSaveIssues] = useState<ValidationIssue[]>([]);
  const [savedName, setSavedName] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Zweisprachig-Stil pro Lied fixieren, damit während des Tippens kein Stilwechsel passiert
  const [bilingualStyle, setBilingualStyle] = useState<BilingualStyle>(() =>
    detectSongBilingualStyle(song),
  );
  const pruefRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const addBarRef = useRef<HTMLDivElement>(null);
  const noticeTimer = useRef<number | null>(null);

  // Ziehen mit der Maus, langes Drücken am Tablet und Verschieben per Tastatur
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const selectedIndex = Math.max(
    0,
    song.parts.findIndex((p) => p.id === selectedId),
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (key === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    },
    [],
  );

  const update = (next: Song, mergeKey?: string) => {
    setSaveIssues([]);
    setSavedName(null);
    commit(next, mergeKey);
  };

  const showNotice = (text: string) => {
    setNotice(text);
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 4000);
  };

  const clearFocusRequest = useCallback(() => {
    setFocusRequest(null);
  }, []);

  const langCount = song.langCount || 1;
  const bilingual = langCount <= 2 && isSongBilingual(song);
  const duplicateGroups = useMemo(() => findExactDuplicateNamedParts(song.parts), [song.parts]);

  const toggleBilingual = (enabled: boolean) => {
    const nextLangCount = enabled ? 2 : 1;
    if (song.langCount === nextLangCount && bilingual === enabled) return;
    if (enabled) {
      setBilingualStyle(songUsesPrefixedStyle(song) ? 'prefixed' : 'alternating');
    }
    update({
      ...song,
      langCount: nextLangCount,
      headerDirty: true,
    });
  };

  const updateVerseOrder = (verseOrder: string[]) => {
    update(syncPartsWithVerseOrder(song, verseOrder));
  };

  const addPart = (type: PartType, customName?: string, askNameImmediately = false) => {
    const part: Part = {
      id: nextPartId(),
      type,
      name: nameForNewPart(type, getUniqueSnippets(song.parts), customName),
      lines: [''],
      origin: 'neu',
    };
    const nextParts = [...song.parts, part];
    const hasRefs = nextParts.some(isReferencePart);
    update({
      ...song,
      parts: nextParts,
      verseOrder: hasRefs ? deriveVerseOrderFromParts(nextParts) : song.verseOrder,
      headerDirty: song.headerDirty || hasRefs,
    });
    setSelectedId(part.id);
    setFocusRequest({ id: part.id, target: askNameImmediately ? 'name' : 'text' });
  };

  const updatePart = (id: string, patch: Partial<Part>, mergeKey?: string) => {
    update(
      {
        ...song,
        parts: song.parts.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      },
      mergeKey,
    );
  };

  const renamePart = (part: Part, nextName: string) => {
    if (isReferencePart(part)) return;
    const trimmed = nextName.trim();
    const currentClean = cleanSectionName(part.name).trim();
    if (trimmed === currentClean) return;

    const nextParts = song.parts.map((p) =>
      p.id === part.id
        ? {
            ...p,
            name: trimmed === '' ? null : trimmed,
            origin: p.origin === 'datei' ? ('neu' as const) : p.origin,
          }
        : p,
    );

    const hasRefs = nextParts.some(isReferencePart);
    let orderChanged = hasRefs;
    const nextOrder = hasRefs
      ? deriveVerseOrderFromParts(nextParts)
      : song.verseOrder.map((entry) => {
          if (
            currentClean &&
            entry.trim().toLowerCase() === currentClean.toLowerCase() &&
            trimmed
          ) {
            orderChanged = true;
            return trimmed;
          }
          return entry;
        });

    update({
      ...song,
      parts: nextParts,
      verseOrder: nextOrder,
      headerDirty: song.headerDirty || orderChanged,
    });
  };

  const movePart = (id: string, delta: number) => {
    const from = song.parts.findIndex((p) => p.id === id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= song.parts.length) return;
    const nextParts = arrayMove(song.parts, from, to);
    const hasRefs = nextParts.some(isReferencePart);
    update({
      ...song,
      parts: nextParts,
      verseOrder: hasRefs ? deriveVerseOrderFromParts(nextParts) : song.verseOrder,
      headerDirty: song.headerDirty || hasRefs,
    });
  };

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = song.parts.findIndex((p) => p.id === active.id);
    const to = song.parts.findIndex((p) => p.id === over.id);
    if (from < 0 || to < 0) return;
    const nextParts = arrayMove(song.parts, from, to);
    const hasRefs = nextParts.some(isReferencePart);
    update({
      ...song,
      parts: nextParts,
      verseOrder: hasRefs ? deriveVerseOrderFromParts(nextParts) : song.verseOrder,
      headerDirty: song.headerDirty || hasRefs,
    });
  };

  const repeatPart = (index: number) => {
    const { song: nextSong, newPartId } = repeatPartAsReference(song, index);
    if (!newPartId) return;
    update(nextSong);
    setSelectedId(newPartId);
  };

  const deletePart = (index: number) => {
    const target = song.parts[index];
    if (!target) return;
    const hadRefs = song.parts.some(isReferencePart);
    const { parts, verseOrder, promotedId } = deletePartWithPromotion(song.parts, index);
    update({
      ...song,
      parts,
      verseOrder: hadRefs ? verseOrder : song.verseOrder,
      headerDirty: song.headerDirty || hadRefs,
    });
    if (selectedId === target.id) {
      setSelectedId(promotedId);
    }
  };

  const jumpToOriginal = useCallback((sourcePartId: string) => {
    setSelectedId(sourcePartId);
    setFocusRequest({ id: sourcePartId, target: 'text' });
  }, []);

  const linkDuplicates = () => {
    const linked = deduplicateNamedPartsToPool(song);
    if (linked === song) return;
    update(linked);
    showNotice(
      'Doppelte Teile wurden im Snippet-Pool verknüpft. Änderungen am Original gelten jetzt automatisch für alle Wiederholungen.',
    );
  };

  const copyText = async (part: Part) => {
    const text = getPartLines(song.parts, part).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      showNotice(
        'Der Text wurde in die Zwischenablage übernommen. Du kannst ihn in einem anderen Teil einfügen.',
      );
    } catch {
      showNotice(
        'Kopieren ist hier nicht erlaubt. Bitte markiere den Text im Feld und kopiere ihn selbst.',
      );
    }
  };

  const updateHeader = (field: keyof HeaderFields, value: string) => {
    update(
      {
        ...song,
        header: { ...song.header, [field]: value },
        headerDirty: true,
      },
      `header:${field}`,
    );
  };

  const jumpToIssue = (issue: ValidationIssue) => {
    if (issue.target === 'title') {
      titleInputRef.current?.focus();
      titleInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (issue.target === 'part' && issue.partId) {
      setSelectedId(issue.partId);
      setFocusRequest({ id: issue.partId, target: 'text' });
    } else if (issue.target === 'parts') {
      addBarRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const save = () => {
    const issues = validateSongDetailed(song);
    if (issues.length > 0) {
      setSaveIssues(issues);
      setSavedName(null);
      pruefRef.current?.focus();
      return;
    }
    const bytes = new Uint8Array(encodeSong(song));
    const blob = new Blob([bytes], { type: 'text/plain;charset=utf-8' });
    const name = sngFilename(song.header.title);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    clearStand();
    setSaveIssues([]);
    setSavedName(name);
  };

  const navigate = (delta: number) => {
    if (song.parts.length === 0) return;
    const next = Math.min(Math.max(selectedIndex + delta, 0), song.parts.length - 1);
    setSelectedId(song.parts[next].id);
  };

  return (
    <div className="editor">
      <header className="kopf-leiste">
        <div className="kopf-links">
          <h1 className="app-name">
            <IconMusic size={20} /> Lieder-Editor
          </h1>
          <span className="gesichert-hinweis" aria-live="polite">
            <IconCheck size={15} /> Im Browser gesichert
          </span>
        </div>
        <div className="kopf-aktionen">
          <button type="button" onClick={undo} disabled={!canUndo} title="Rückgängig (Strg + Z)">
            <IconUndo size={16} /> Rückgängig
          </button>
          <button type="button" onClick={redo} disabled={!canRedo} title="Wiederholen (Strg + Y)">
            <IconRedo size={16} /> Wiederholen
          </button>
          <button type="button" className="primaer" onClick={save}>
            <IconSave size={16} /> Als Datei speichern
          </button>
          <button type="button" onClick={onExit}>
            Zur Startseite
          </button>
        </div>
      </header>

      {langCount > 2 && (
        <div className="hinweis" role="status">
          Diese Datei enthält {langCount} Sprachen. Sie wird so angezeigt und unverändert wieder
          ausgegeben.
        </div>
      )}
      {langCount === 1 && bilingual && (
        <div className="hinweis hinweis--aktion" role="status">
          <span>
            <strong>Hinweis zu den Sprachen:</strong> Diese Datei enthält zweisprachige Zeilen, ist
            aber noch als „1 Sprache“ eingetragen. In SongBeamer wird die 2. Sprache dann oft nicht
            richtig angezeigt oder lässt sich nicht umschalten.
          </span>
          <button type="button" className="primaer" onClick={() => toggleBilingual(true)}>
            Auf 2 Sprachen korrigieren
          </button>
        </div>
      )}
      {duplicateGroups.length > 0 && (
        <div className="hinweis hinweis--aktion" role="status">
          <span>
            <IconLink size={16} />{' '}
            <strong>Doppelte Teile erkannt</strong> (
            {duplicateGroups.map((g) => g.name).join(', ')}): Verknüpfe sie im Snippet-Pool, damit
            Wiederholungen nur einmal in der Datei stehen und Änderungen automatisch überall gelten.
          </span>
          <button type="button" className="primaer" onClick={linkDuplicates}>
            Doppelte Teile verknüpfen
          </button>
        </div>
      )}
      {notice && (
        <div className="hinweis" role="status">
          {notice}
        </div>
      )}
      {saveIssues.length > 0 && (
        <div className="pruefung" role="alert" tabIndex={-1} ref={pruefRef}>
          <h2>Bevor du speichern kannst, ist noch etwas offen:</h2>
          <ul>
            {saveIssues.map((issue) => (
              <li key={issue.message}>
                <button
                  type="button"
                  className="pruefung-link"
                  onClick={() => jumpToIssue(issue)}
                >
                  {issue.message}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {savedName && (
        <div className="erfolg" role="status">
          Die Datei „{savedName}“ wurde gespeichert und heruntergeladen.
        </div>
      )}

      <HeaderForm
        header={song.header}
        bilingual={bilingual}
        onToggleBilingual={toggleBilingual}
        onChange={updateHeader}
        titleInputRef={titleInputRef}
      />

      <VerseOrderBar
        parts={song.parts}
        verseOrder={song.verseOrder}
        onChange={updateVerseOrder}
        onSelectPart={(id) => setSelectedId(id)}
      />

      <main className="arbeitsflaeche">
        <section className="teile" aria-label="Liedteile">
          {song.parts.length === 0 && (
            <p className="leer-hinweis">
              Noch keine Teile. Füge unten eine Strophe oder einen Refrain hinzu – der Titel steht
              oben in den Kopfdaten.
            </p>
          )}

          <DndContext
            collisionDetection={closestCenter}
            onDragEnd={onDragEnd}
            sensors={sensors}
          >
            <SortableContext
              items={song.parts.map((p) => p.id)}
              strategy={verticalListSortingStrategy}
            >
              {song.parts.map((part, i) => {
                const ctx = resolvePartContext(song.parts, i);
                const isRef = isReferencePart(part);
                const sourcePart = isRef ? resolvePart(song.parts, part) : part;
                return (
                  <PartCard
                    key={part.id}
                    part={part}
                    sourcePart={sourcePart}
                    isReference={isRef}
                    index={i}
                    count={song.parts.length}
                    selected={part.id === selectedId}
                    displayName={ctx.displayName}
                    effectiveType={ctx.effectiveType}
                    isContinuation={ctx.isContinuation}
                    bilingual={bilingual}
                    songUsesPrefixed={bilingualStyle === 'prefixed'}
                    bilingualStyle={bilingualStyle}
                    langCount={langCount}
                    focusTarget={focusRequest?.id === part.id ? focusRequest.target : null}
                    onFocusHandled={clearFocusRequest}
                    onSelect={() => setSelectedId(part.id)}
                    onLines={(lines) => updatePart(part.id, { lines }, `part:${part.id}`)}
                    onRename={(name) => renamePart(part, name)}
                    onMove={(delta) => movePart(part.id, delta)}
                    onRepeat={() => repeatPart(i)}
                    onCopy={() => void copyText(part)}
                    onDelete={() => deletePart(i)}
                    onJumpToOriginal={jumpToOriginal}
                  />
                );
              })}
            </SortableContext>
          </DndContext>

          <div className="hinzufuegen" ref={addBarRef}>
            <button type="button" className="gross primaer" onClick={() => addPart('strophe')}>
              <IconPlus size={18} /> Strophe hinzufügen
            </button>
            <button type="button" className="gross primaer" onClick={() => addPart('refrain')}>
              <IconPlus size={18} /> Refrain hinzufügen
            </button>
            <label className="gross weiteres">
              <span>
                Weiteres Teil <IconChevronDown size={16} />
              </span>
              <select
                value=""
                aria-label="Weiteres Teil auswählen"
                onChange={(e) => {
                  const label = e.target.value;
                  if (!label) return;
                  const entry = WEITERE_TEILE.find((t) => t.label === label);
                  if (entry) {
                    const isCustom = entry.label === 'Eigenes Teil';
                    addPart(entry.type, entry.label, isCustom);
                  }
                  e.target.value = '';
                }}
              >
                <option value="" disabled>
                  Menü öffnen …
                </option>
                {WEITERE_TEILE.map((t) => (
                  <option key={t.label} value={t.label}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>

        <Preview
          parts={song.parts}
          index={selectedIndex}
          langCount={langCount}
          bilingual={bilingual}
          onNavigate={navigate}
        />
      </main>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  cleanSectionName,
  mergePartLanguages,
  partDisplayName,
  partIcon,
  splitPartLanguages,
} from '../sng';
import type { BilingualStyle, Part } from '../sng';
import {
  IconArrowDown,
  IconArrowUp,
  IconCopy,
  IconEdit,
  IconExternalJump,
  IconGrip,
  IconLink,
  IconRepeat,
  IconTrash,
} from './Icons';

interface Props {
  part: Part;
  sourcePart?: Part;
  isReference?: boolean;
  index: number;
  count: number;
  selected: boolean;
  displayName?: string;
  effectiveType?: Part['type'];
  isContinuation?: boolean;
  bilingual?: boolean;
  songUsesPrefixed?: boolean;
  bilingualStyle?: BilingualStyle;
  langCount?: number;
  focusTarget?: 'text' | 'name' | null;
  onFocusHandled?: () => void;
  onSelect: () => void;
  onLines: (lines: string[]) => void;
  onRename: (name: string) => void;
  onMove: (delta: number) => void;
  onRepeat: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onJumpToOriginal?: (sourcePartId: string) => void;
}

function linesEqual(a: string[] | null, b: string[]): boolean {
  if (a === null || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function countLines(text: string): number {
  if (text === '') return 1;
  let count = 1;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) count += 1;
  }
  return count;
}

export default function PartCard(props: Props) {
  const {
    part,
    sourcePart,
    isReference = false,
    index,
    count,
    selected,
    bilingual = false,
    songUsesPrefixed = false,
    bilingualStyle,
    langCount = 1,
    focusTarget,
    onFocusHandled,
  } = props;
  const effectivePart = sourcePart ?? part;
  const effectiveStyle: BilingualStyle =
    bilingualStyle ?? (songUsesPrefixed || langCount < 2 ? 'prefixed' : 'alternating');

  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: part.id });
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [draftName, setDraftName] = useState(() => cleanSectionName(effectivePart.name));
  const deleteTimer = useRef<number | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const textAreaRef = useRef<HTMLTextAreaElement>(null);

  const initialSplit = bilingual
    ? splitPartLanguages(
        effectivePart,
        langCount,
        effectiveStyle === 'prefixed',
        effectiveStyle,
      )
    : null;

  // Lokaler Entwurfs-Zustand für die zweisprachigen Textfelder:
  // Verhindert, dass React bei jedem Tastendruck einen umformatierten Wert zurückschreibt
  // und dadurch den Cursor ans Textende oder auf eine falsche Zeile springen lässt.
  const [lang1Draft, setLang1Draft] = useState<string>(() =>
    initialSplit ? initialSplit.lang1.join('\n') : '',
  );
  const [lang2Draft, setLang2Draft] = useState<string>(() =>
    initialSplit ? initialSplit.lang2.join('\n') : '',
  );
  const lastEmittedLinesRef = useRef<string[] | null>(null);

  useEffect(() => {
    if (!bilingual || isReference) {
      lastEmittedLinesRef.current = null;
      return;
    }
    if (linesEqual(lastEmittedLinesRef.current, effectivePart.lines)) {
      return;
    }
    const nextSplit = splitPartLanguages(
      effectivePart,
      langCount,
      effectiveStyle === 'prefixed',
      effectiveStyle,
    );
    setLang1Draft(nextSplit.lang1.join('\n'));
    setLang2Draft(nextSplit.lang2.join('\n'));
    lastEmittedLinesRef.current = null;
  }, [part.id, effectivePart, effectivePart.lines, bilingual, isReference, effectiveStyle, langCount]);

  useEffect(() => {
    if (renaming) {
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    }
  }, [renaming]);

  useEffect(() => {
    if (!focusTarget) return;
    if (focusTarget === 'name' && !isReference) {
      setDraftName(cleanSectionName(effectivePart.name));
      setRenaming(true);
    } else if (focusTarget === 'text') {
      textAreaRef.current?.focus();
      textAreaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    onFocusHandled?.();
  }, [focusTarget, onFocusHandled, effectivePart.name, isReference]);

  useEffect(
    () => () => {
      if (deleteTimer.current !== null) window.clearTimeout(deleteTimer.current);
    },
    [],
  );

  const displayName = props.displayName ?? partDisplayName(effectivePart, index);
  const effectiveType = props.effectiveType ?? effectivePart.type;
  const isContinuation = props.isContinuation ?? false;

  const lang1Value = isReference
    ? (initialSplit ? initialSplit.lang1.join('\n') : '')
    : lang1Draft;
  const lang2Value = isReference
    ? (initialSplit ? initialSplit.lang2.join('\n') : '')
    : lang2Draft;
  const bilingualRows = Math.max(4, countLines(lang1Value), countLines(lang2Value));

  const handleLang1Change = (next1: string) => {
    setLang1Draft(next1);
    const merged = mergePartLanguages(next1.split('\n'), lang2Draft.split('\n'), effectiveStyle);
    lastEmittedLinesRef.current = merged;
    props.onLines(merged);
  };

  const handleLang2Change = (next2: string) => {
    setLang2Draft(next2);
    const merged = mergePartLanguages(lang1Draft.split('\n'), next2.split('\n'), effectiveStyle);
    lastEmittedLinesRef.current = merged;
    props.onLines(merged);
  };

  const askDelete = () => {
    if (confirmDelete) {
      props.onDelete();
      return;
    }
    setConfirmDelete(true);
    if (deleteTimer.current !== null) window.clearTimeout(deleteTimer.current);
    deleteTimer.current = window.setTimeout(() => setConfirmDelete(false), 4000);
  };

  const commitName = () => {
    setRenaming(false);
    const name = draftName.trim();
    props.onRename(name === '' ? '' : name);
  };

  return (
    <article
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`karte karte--${effectiveType}${selected ? ' ausgewaehlt' : ''}${isDragging ? ' zieht' : ''}${isContinuation ? ' karte--fortsetzung' : ''}${isReference ? ' karte--wiederholung' : ''}`}
      onClick={props.onSelect}
    >
      <header className="karten-kopf">
        <button
          type="button"
          ref={setActivatorNodeRef}
          className="griff"
          aria-label={`${displayName} verschieben – am Laptop ziehen, am Tablet lange drücken`}
          title="Verschieben (ziehen oder lange drücken)"
          {...attributes}
          {...listeners}
        >
          <IconGrip size={18} />
        </button>
        <span className="symbol" aria-hidden="true">
          {partIcon(effectiveType)}
        </span>
        {!isReference && renaming ? (
          <input
            ref={nameInputRef}
            className="karten-name-input"
            value={draftName}
            aria-label={`Name von ${displayName}`}
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitName();
              if (e.key === 'Escape') {
                setDraftName(cleanSectionName(effectivePart.name));
                setRenaming(false);
              }
            }}
            onClick={(e) => e.stopPropagation()}
          />
        ) : isReference ? (
          <span className="karten-name">{displayName}</span>
        ) : (
          <button
            type="button"
            className="karten-name"
            onClick={(e) => {
              e.stopPropagation();
              setDraftName(cleanSectionName(effectivePart.name));
              setRenaming(true);
              props.onSelect();
            }}
            title="Teil umbenennen"
          >
            {displayName} <IconEdit size={15} />
          </button>
        )}
        {isContinuation && <span className="abzeichen">Fortsetzung</span>}
        {(isReference || part.origin === 'wiederholung') && (
          <span className="abzeichen">Wiederholung</span>
        )}
      </header>

      {isReference && (
        <div className="wiederholung-banner">
          <span className="wiederholung-banner-info">
            <IconLink size={15} />
            <span>Wiederholung aus Snippet-Pool – nur lesbar</span>
          </span>
          {props.onJumpToOriginal && (
            <button
              type="button"
              className="knopf--original"
              onClick={(e) => {
                e.stopPropagation();
                props.onJumpToOriginal?.(effectivePart.id);
              }}
            >
              <IconExternalJump size={14} /> Original bearbeiten
            </button>
          )}
        </div>
      )}

      {bilingual ? (
        <div className="sprachen-gitter">
          <label className="sprachen-spalte">
            <span className="sprach-titel">Sprache 1</span>
            <textarea
              ref={textAreaRef}
              className={`karten-text${isReference ? ' karten-text--nur-lesen' : ''}`}
              value={lang1Value}
              rows={bilingualRows}
              readOnly={isReference}
              aria-readonly={isReference || undefined}
              placeholder={'Zeilen in Sprache 1 …'}
              aria-label={`Text von ${displayName} (Sprache 1)`}
              onChange={isReference ? undefined : (e) => handleLang1Change(e.target.value)}
              onFocus={props.onSelect}
            />
          </label>
          <label className="sprachen-spalte">
            <span className="sprach-titel sprach-titel--2">Sprache 2 (Übersetzung)</span>
            <textarea
              className={`karten-text karten-text--lang2${isReference ? ' karten-text--nur-lesen' : ''}`}
              value={lang2Value}
              rows={bilingualRows}
              readOnly={isReference}
              aria-readonly={isReference || undefined}
              placeholder={'Passende Zeilen in Sprache 2 …'}
              aria-label={`Text von ${displayName} (Sprache 2)`}
              onChange={isReference ? undefined : (e) => handleLang2Change(e.target.value)}
              onFocus={props.onSelect}
            />
          </label>
        </div>
      ) : (
        <textarea
          ref={textAreaRef}
          className={`karten-text${isReference ? ' karten-text--nur-lesen' : ''}`}
          value={effectivePart.lines.join('\n')}
          rows={Math.max(3, effectivePart.lines.length)}
          readOnly={isReference}
          aria-readonly={isReference || undefined}
          placeholder={'Text hier eingeben …\n\nEine leere Zeile macht Abstand auf der Folie.'}
          aria-label={`Text von ${displayName}`}
          onChange={isReference ? undefined : (e) => props.onLines(e.target.value.split('\n'))}
          onFocus={props.onSelect}
        />
      )}

      <div className="karten-aktionen">
        <button type="button" onClick={() => props.onMove(-1)} disabled={index === 0}>
          <IconArrowUp size={15} /> Nach oben
        </button>
        <button type="button" onClick={() => props.onMove(1)} disabled={index === count - 1}>
          <IconArrowDown size={15} /> Nach unten
        </button>
        <button type="button" onClick={props.onRepeat}>
          <IconRepeat size={15} /> Teil wiederholen
        </button>
        <button type="button" onClick={props.onCopy}>
          <IconCopy size={15} /> Text übernehmen
        </button>
        <button
          type="button"
          className={confirmDelete ? 'loeschen-bestaetigt' : ''}
          onClick={askDelete}
        >
          <IconTrash size={15} /> {confirmDelete ? 'Wirklich löschen?' : 'Löschen'}
        </button>
      </div>
    </article>
  );
}

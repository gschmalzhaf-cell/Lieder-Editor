import { IconEdit, IconFileText, IconPlus, IconRotateCcw } from './Icons';

interface Props {
  title?: string;
  partCount?: number;
  onContinue: () => void;
  onNewStart: () => void;
}

export default function RestoreScreen({ title, partCount = 0, onContinue, onNewStart }: Props) {
  const cleanTitle = title?.trim();
  const teileText = partCount === 1 ? '1 Teil' : `${partCount} Teile`;

  return (
    <main className="start">
      <div className="start-karte start-karte--kompakt">
        <div className="start-inhalt">
          <div className="restore-icon-kreis" aria-hidden="true">
            <IconRotateCcw size={28} />
          </div>

          <h1>Ungespeicherte Änderungen wiederherstellen?</h1>
          <p className="erklaerung">
            In diesem Browser liegt noch ein Stand aus einer früheren Sitzung. Möchtest du damit
            weiterarbeiten?
          </p>

          {(cleanTitle || partCount > 0) && (
            <div className="entwurf-info" aria-label="Gespeicherter Entwurf">
              <span className="entwurf-info-icon" aria-hidden="true">
                <IconFileText size={22} />
              </span>
              <div className="entwurf-info-text">
                <strong>{cleanTitle || 'Lied ohne Titel'}</strong>
                <span>{teileText}</span>
              </div>
            </div>
          )}

          <div className="start-knoepfe">
            <button type="button" className="gross primaer" onClick={onContinue}>
              <IconEdit size={20} />
              <span>Weiter bearbeiten</span>
            </button>
            <button type="button" className="gross" onClick={onNewStart}>
              <IconPlus size={20} />
              <span>Neu beginnen</span>
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}

import { useState } from 'react';
import type { DragEvent } from 'react';
import {
  IconAlertTriangle,
  IconCheck,
  IconFileText,
  IconFolderOpen,
  IconMusic,
  IconPlus,
} from './Icons';

interface Props {
  onNewSong: () => void;
  onOpenFile: (file: File) => Promise<boolean>;
}

export default function StartScreen({ onNewSong, onOpenFile }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const pickFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setError(null);
    const ok = await onOpenFile(file);
    if (!ok) {
      setError('Die Datei konnte nicht gelesen werden. Bitte wähle eine .sng-Datei aus.');
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    void pickFile(e.dataTransfer.files);
  };

  return (
    <main
      className={`start${dragOver ? ' drag-over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={onDrop}
    >
      <div className="start-karte">
        <div className="start-hero">
          <img
            src={`${import.meta.env.BASE_URL}hero-illustration.png`}
            alt=""
            className="start-hero-bild"
            width={1280}
            height={720}
          />
        </div>

        <div className="start-inhalt">
          <div className="start-marke">
            <span className="start-marke-icon" aria-hidden="true">
              <IconMusic size={22} />
            </span>
            <span className="start-marke-badge">SongBeamer .sng</span>
          </div>

          <h1>Lieder-Editor</h1>
          <p className="erklaerung">
            Hier legst du Lieder für SongBeamer an und bearbeitest sie – direkt im Browser, am
            Laptop oder am Tablet. Du brauchst keine Technikkenntnisse und kein Konto.
          </p>

          <div className="start-knoepfe">
            <button type="button" className="gross primaer" onClick={onNewSong}>
              <IconPlus size={20} />
              <span>Neues Lied</span>
            </button>
            <label className="gross datei-knopf">
              <IconFolderOpen size={20} />
              <span>Datei öffnen</span>
              <input
                type="file"
                accept=".sng,.SNG,text/plain"
                className="versteckt"
                onChange={(e) => {
                  void pickFile(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          <div className={`dropzone${dragOver ? ' dropzone--aktiv' : ''}`} aria-hidden="true">
            <IconFileText size={20} />
            <span>
              {dragOver
                ? 'Jetzt loslassen, um die .sng-Datei zu öffnen'
                : 'Tipp: Ziehe eine .sng-Datei einfach direkt auf diese Seite.'}
            </span>
          </div>

          {error && (
            <div className="pruefung start-fehler" role="alert">
              <IconAlertTriangle size={20} />
              <span>{error}</span>
            </div>
          )}

          <p className="start-datenschutz">
            <IconCheck size={16} />
            <span>Alles bleibt lokal auf deinem Gerät – es wird nichts hochgeladen.</span>
          </p>
        </div>
      </div>
    </main>
  );
}

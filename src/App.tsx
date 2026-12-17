import { useEffect, useRef, useState } from 'react';
import { createEmptySong, expandVerseOrderToParts, parseSongBytes } from './sng';
import type { Song } from './sng';
import { useSongHistory } from './state/history';
import { clearStand, loadStandWithMeta, saveStand } from './state/storage';
import type { StoredStand } from './state/storage';
import StartScreen from './ui/StartScreen';
import RestoreScreen from './ui/RestoreScreen';
import Editor from './ui/Editor';

type Screen = 'restore' | 'start' | 'editor';

const AUTOSAVE_DEBOUNCE_MS = 300;

export default function App() {
  const [stored] = useState<StoredStand | null>(() => loadStandWithMeta());
  const [screen, setScreen] = useState<Screen>(stored ? 'restore' : 'start');
  const history = useSongHistory(stored?.song ?? createEmptySong());
  const latestSongRef = useRef<Song>(history.song);
  latestSongRef.current = history.song;
  const screenRef = useRef<Screen>(screen);
  screenRef.current = screen;

  // Entprelltes automatisches Abspeichern im Browser (blockiert Tippen nicht)
  useEffect(() => {
    if (screen !== 'editor') return;
    const timer = window.setTimeout(() => {
      saveStand(latestSongRef.current);
    }, AUTOSAVE_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [history.song, screen]);

  // Beim Verlassen der Seite offenen Entwurf zuverlässig sichern
  useEffect(() => {
    const flush = () => {
      if (screenRef.current === 'editor') {
        saveStand(latestSongRef.current);
      }
    };
    window.addEventListener('beforeunload', flush);
    return () => {
      window.removeEventListener('beforeunload', flush);
      flush();
    };
  }, []);

  const openNewSong = () => {
    history.reset(createEmptySong());
    setScreen('editor');
  };

  const openSong = (song: Song) => {
    const expandedParts = expandVerseOrderToParts(song);
    const readySong = expandedParts === song.parts ? song : { ...song, parts: expandedParts };
    history.reset(readySong);
    setScreen('editor');
  };

  const readFile = async (file: File): Promise<boolean> => {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { song } = parseSongBytes(bytes);
      openSong(song);
      return true;
    } catch {
      return false;
    }
  };

  if (screen === 'restore' && stored) {
    return (
      <RestoreScreen
        title={stored.song.header.title}
        partCount={stored.song.parts.length}
        onContinue={() => setScreen('editor')}
        onNewStart={() => {
          clearStand();
          history.reset(createEmptySong());
          setScreen('start');
        }}
      />
    );
  }

  if (screen === 'start') {
    return <StartScreen onNewSong={openNewSong} onOpenFile={readFile} />;
  }

  return <Editor history={history} onExit={() => setScreen('start')} />;
}

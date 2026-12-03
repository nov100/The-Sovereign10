import type { BoardSave } from '../components/ChessBoardCanvas';
import { BotLevel } from '../types/game';

const KEY = 'sovereign_save_v1';

export interface SavedGame {
  v: 1;
  savedAt: number;
  botMode: boolean;
  playerWhite: boolean;
  level: BotLevel;
  elapsedMs: number;
  board: BoardSave;
}

function valid(g: unknown): g is SavedGame {
  const s = g as SavedGame | null;
  return (
    !!s &&
    s.v === 1 &&
    typeof s.botMode === 'boolean' &&
    !!s.board &&
    Array.isArray(s.board.board) &&
    s.board.board.length === 8 &&
    Array.isArray(s.board.posKeys) &&
    Array.isArray(s.board.moveCoords) &&
    typeof s.board.plies === 'number'
  );
}

/** "Continue where you left off" storage (one slot, kept in localStorage). */
export const GameSave = {
  read(): SavedGame | null {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      return valid(parsed) ? parsed : null;
    } catch {
      return null;
    }
  },
  write(game: SavedGame): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(game));
    } catch {
      /* storage full or unavailable: saving is best effort */
    }
  },
  clear(): void {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  },
};

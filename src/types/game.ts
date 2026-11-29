export type PieceKind = 'K' | 'Q' | 'R' | 'B' | 'N' | 'P';

export interface Piece {
  white: boolean;
  kind: PieceKind;
}

export enum EndKind {
  KING_CAPTURED = 'KING_CAPTURED',
  RESIGN = 'RESIGN',
  NO_MOVES = 'NO_MOVES',
  INSUFFICIENT = 'INSUFFICIENT',
  AGREED = 'AGREED',
  CHECKMATE = 'CHECKMATE',
  DEAD_POSITION = 'DEAD_POSITION',
}

export class GameResult {
  constructor(
    public readonly kind: EndKind,
    public readonly side: boolean | null
  ) {}

  get isDraw(): boolean {
    return (
      this.kind === EndKind.NO_MOVES ||
      this.kind === EndKind.INSUFFICIENT ||
      this.kind === EndKind.AGREED ||
      this.kind === EndKind.DEAD_POSITION
    );
  }

  get loserWhite(): boolean | null {
    return this.isDraw ? null : this.side;
  }
}

export enum BotLevel {
  EASY = 'EASY',
  MEDIUM = 'MEDIUM',
  HARD = 'HARD',
}

export const BOT_LEVEL_THAI: Record<BotLevel, string> = {
  [BotLevel.EASY]: 'ง่าย',
  [BotLevel.MEDIUM]: 'กลาง',
  [BotLevel.HARD]: 'ยาก',
};

export interface BotMove {
  fromRow: number;
  fromCol: number;
  toRow: number;
  toCol: number;
  promotion: PieceKind;
}

export interface BotPosition {
  squares: (Piece | null)[][];
  whiteToMove: boolean;
  fide: boolean;
  castle: [boolean, boolean, boolean, boolean];
  epRow: number;
  epCol: number;
}

export interface MoveRec {
  white: boolean;
  thinkMs: number;
  auto: boolean;
  bot: boolean;
  capture: boolean;
}

export interface GameRecord {
  endedAt: number;
  durationMs: number;
  local: boolean;
  fide: boolean;
  kind: EndKind;
  side: number; // 1 = white, 0 = black, -1 = null
  p1White: boolean;
  moves: MoveRec[];
}

export type ScreenName = 'SPLASH' | 'MENU' | 'GAME' | 'SETTINGS' | 'ABOUT';

export interface MoveNotationEntry {
  ply: number;
  white: boolean;
  san: string;
  capture: boolean;
  check: boolean;
  thinkMs: number;
}

export interface BoardMatchState {
  turnWhite: boolean;
  inCheck: boolean;
  flipped: boolean;
  perspective: boolean;
  plies: number;
  capturedByWhite: PieceKind[];
  capturedByBlack: PieceKind[];
  materialDiff: number;
  history: MoveNotationEntry[];
  canUndo: boolean;
  gameOver: boolean;
}

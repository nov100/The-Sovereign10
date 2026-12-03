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
  REPETITION = 'REPETITION',
  FIFTY_MOVE = 'FIFTY_MOVE',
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
      this.kind === EndKind.DEAD_POSITION ||
      this.kind === EndKind.REPETITION ||
      this.kind === EndKind.FIFTY_MOVE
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
  EXPERT = 'EXPERT',
}

export const BOT_LEVEL_THAI: Record<BotLevel, string> = {
  [BotLevel.EASY]: 'ง่าย',
  [BotLevel.MEDIUM]: 'กลาง',
  [BotLevel.HARD]: 'ยาก',
  [BotLevel.EXPERT]: 'เซียน',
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
  /** plies since the last capture or pawn move (for the 50-move rule) */
  halfmove?: number;
  /** position keys seen so far in the game (for repetition detection) */
  history?: string[];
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
  /** PGN text of the game (added in v2.5) */
  pgn?: string;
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
  canOfferDraw: boolean;
  gameOver: boolean;
}

import { BotMove, Piece, PieceKind } from '../types/game';

/**
 * Pure chess rules engine shared by the board UI, the bot and the tests.
 * Board layout: squares[0] is rank 8 (black's back rank), squares[7] is rank 1.
 * `fide = false` is the arcade mode (no check rules, win by capturing the king).
 */

export type Board = (Piece | null)[][];

export interface Position {
  squares: Board;
  whiteToMove: boolean;
  fide: boolean;
  castle: [boolean, boolean, boolean, boolean]; // wK, wQ, bK, bQ
  epRow: number;
  epCol: number;
  halfmove: number; // plies since last capture or pawn move
  h1: number;
  h2: number;
}

export const KNIGHT_STEPS: ReadonlyArray<readonly [number, number]> = [
  [1, 2],
  [2, 1],
  [-1, 2],
  [-2, 1],
  [1, -2],
  [2, -1],
  [-1, -2],
  [-2, -1],
];
const KING_STEPS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const BISHOP_DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const ROOK_DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const KIND_INDEX: Record<PieceKind, number> = { P: 0, N: 1, B: 2, R: 3, Q: 4, K: 5 };
const PROMOTIONS: PieceKind[] = ['Q', 'R', 'B', 'N'];

// ---------------------------------------------------------------------------
// Zobrist hashing (two independent 32-bit keys => ~64-bit position identity)
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) | 0;
  };
}

const rngA = mulberry32(0x51ed270b);
const rngB = mulberry32(0x9e3779b9);
const PIECE_KEYS_1 = new Int32Array(12 * 64).map(() => rngA());
const PIECE_KEYS_2 = new Int32Array(12 * 64).map(() => rngB());
const SIDE_KEY_1 = rngA();
const SIDE_KEY_2 = rngB();
const CASTLE_KEYS_1 = new Int32Array(4).map(() => rngA());
const CASTLE_KEYS_2 = new Int32Array(4).map(() => rngB());
const EP_KEYS_1 = new Int32Array(8).map(() => rngA());
const EP_KEYS_2 = new Int32Array(8).map(() => rngB());
const FIDE_KEY_1 = rngA();
const FIDE_KEY_2 = rngB();

function pieceIdx(p: Piece): number {
  return KIND_INDEX[p.kind] * 2 + (p.white ? 0 : 1);
}

/** The en-passant file only counts for the hash when a pawn can really capture. */
function epFileActive(squares: Board, whiteToMove: boolean, epRow: number, epCol: number): number {
  if (epRow < 0) return -1;
  const pawnRow = whiteToMove ? epRow + 1 : epRow - 1;
  if (pawnRow < 0 || pawnRow > 7) return -1;
  for (const dc of [-1, 1]) {
    const c = epCol + dc;
    if (c < 0 || c > 7) continue;
    const q = squares[pawnRow][c];
    if (q !== null && q.kind === 'P' && q.white === whiteToMove) return epCol;
  }
  return -1;
}

export function computeHash(pos: Pick<Position, 'squares' | 'whiteToMove' | 'fide' | 'castle' | 'epRow' | 'epCol'>): [number, number] {
  let h1 = 0;
  let h2 = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = pos.squares[r][c];
      if (p === null) continue;
      const k = pieceIdx(p) * 64 + r * 8 + c;
      h1 ^= PIECE_KEYS_1[k];
      h2 ^= PIECE_KEYS_2[k];
    }
  }
  if (!pos.whiteToMove) {
    h1 ^= SIDE_KEY_1;
    h2 ^= SIDE_KEY_2;
  }
  if (pos.fide) {
    h1 ^= FIDE_KEY_1;
    h2 ^= FIDE_KEY_2;
    for (let i = 0; i < 4; i++) {
      if (pos.castle[i]) {
        h1 ^= CASTLE_KEYS_1[i];
        h2 ^= CASTLE_KEYS_2[i];
      }
    }
    const f = epFileActive(pos.squares, pos.whiteToMove, pos.epRow, pos.epCol);
    if (f >= 0) {
      h1 ^= EP_KEYS_1[f];
      h2 ^= EP_KEYS_2[f];
    }
  }
  return [h1, h2];
}

export function positionKey(pos: Pick<Position, 'h1' | 'h2'>): string {
  return `${pos.h1}_${pos.h2}`;
}

// ---------------------------------------------------------------------------
// Construction helpers
// ---------------------------------------------------------------------------

export function cloneBoard(b: Board): Board {
  return b.map((row) => row.map((p) => (p ? { white: p.white, kind: p.kind } : null)));
}

export interface PositionInit {
  squares: Board;
  whiteToMove: boolean;
  fide: boolean;
  castle?: [boolean, boolean, boolean, boolean];
  epRow?: number;
  epCol?: number;
  halfmove?: number;
}

/** Builds a Position (copying the board) and computes its hash. */
export function makePosition(init: PositionInit): Position {
  const squares = cloneBoard(init.squares);
  const castle: [boolean, boolean, boolean, boolean] = init.fide
    ? [...(init.castle ?? [false, false, false, false])]
    : [false, false, false, false];
  const pos: Position = {
    squares,
    whiteToMove: init.whiteToMove,
    fide: init.fide,
    castle,
    epRow: init.fide ? init.epRow ?? -1 : -1,
    epCol: init.fide ? init.epCol ?? -1 : -1,
    halfmove: init.halfmove ?? 0,
    h1: 0,
    h2: 0,
  };
  const [h1, h2] = computeHash(pos);
  pos.h1 = h1;
  pos.h2 = h2;
  return pos;
}

export function startBoard(): Board {
  const board: Board = Array.from({ length: 8 }, () => Array<Piece | null>(8).fill(null));
  const back: PieceKind[] = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
  for (let c = 0; c < 8; c++) {
    board[0][c] = { white: false, kind: back[c] };
    board[1][c] = { white: false, kind: 'P' };
    board[6][c] = { white: true, kind: 'P' };
    board[7][c] = { white: true, kind: back[c] };
  }
  return board;
}

export function startPosition(fide = true): Position {
  return makePosition({
    squares: startBoard(),
    whiteToMove: true,
    fide,
    castle: [true, true, true, true],
  });
}

// ---------------------------------------------------------------------------
// Attack & move helpers
// ---------------------------------------------------------------------------

export function pathClear(board: Board, fr: number, fc: number, tr: number, tc: number): boolean {
  const sr = Math.sign(tr - fr);
  const sc = Math.sign(tc - fc);
  let r = fr + sr;
  let c = fc + sc;
  while (r !== tr || c !== tc) {
    if (board[r][c] !== null) return false;
    r += sr;
    c += sc;
  }
  return true;
}

/** Plain piece movement (no castling / en passant / check awareness). */
export function pseudoLegal(board: Board, piece: Piece, fr: number, fc: number, tr: number, tc: number): boolean {
  const dr = tr - fr;
  const dc = tc - fc;
  if (dr === 0 && dc === 0) return false;
  const target = board[tr][tc];
  if (target !== null && target.white === piece.white) return false;
  const adr = Math.abs(dr);
  const adc = Math.abs(dc);
  switch (piece.kind) {
    case 'P': {
      const dir = piece.white ? -1 : 1;
      if (dc === 0 && target === null && dr === dir) return true;
      if (dc === 0 && target === null && dr === 2 * dir && fr === (piece.white ? 6 : 1)) {
        return board[fr + dir][fc] === null;
      }
      return adc === 1 && dr === dir && target !== null;
    }
    case 'N':
      return (adr === 2 && adc === 1) || (adr === 1 && adc === 2);
    case 'K':
      return Math.max(adr, adc) === 1;
    case 'B':
      return adr === adc && pathClear(board, fr, fc, tr, tc);
    case 'R':
      return (dr === 0 || dc === 0) && pathClear(board, fr, fc, tr, tc);
    case 'Q':
      return (adr === adc || dr === 0 || dc === 0) && pathClear(board, fr, fc, tr, tc);
    default:
      return false;
  }
}

export function isAttacked(board: Board, r: number, c: number, byWhite: boolean): boolean {
  const pr = byWhite ? r + 1 : r - 1;
  if (pr >= 0 && pr <= 7) {
    for (const dc of [-1, 1]) {
      const pc = c + dc;
      if (pc >= 0 && pc <= 7) {
        const q = board[pr][pc];
        if (q !== null && q.white === byWhite && q.kind === 'P') return true;
      }
    }
  }
  for (const d of KNIGHT_STEPS) {
    const rr = r + d[0];
    const cc = c + d[1];
    if (rr >= 0 && rr <= 7 && cc >= 0 && cc <= 7) {
      const q = board[rr][cc];
      if (q !== null && q.white === byWhite && q.kind === 'N') return true;
    }
  }
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      let rr = r + dr;
      let cc = c + dc;
      let first = true;
      while (rr >= 0 && rr <= 7 && cc >= 0 && cc <= 7) {
        const q = board[rr][cc];
        if (q !== null) {
          if (q.white === byWhite) {
            const diag = dr !== 0 && dc !== 0;
            if (
              q.kind === 'Q' ||
              (diag && q.kind === 'B') ||
              (!diag && q.kind === 'R') ||
              (first && q.kind === 'K')
            ) {
              return true;
            }
          }
          break;
        }
        first = false;
        rr += dr;
        cc += dc;
      }
    }
  }
  return false;
}

export function findKing(board: Board, white: boolean): [number, number] | null {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p !== null && p.kind === 'K' && p.white === white) return [r, c];
    }
  }
  return null;
}

export function inCheck(board: Board, white: boolean): boolean {
  const k = findKing(board, white);
  return k !== null && isAttacked(board, k[0], k[1], !white);
}

/** En passant & castling pseudo-legality (FIDE mode only). */
export function fideSpecial(
  board: Board,
  castle: readonly boolean[],
  epRow: number,
  epCol: number,
  piece: Piece,
  fr: number,
  fc: number,
  tr: number,
  tc: number
): boolean {
  const dr = tr - fr;
  const dc = tc - fc;
  if (piece.kind === 'P') {
    const dir = piece.white ? -1 : 1;
    if (epRow < 0 || tr !== epRow || tc !== epCol || dr !== dir || Math.abs(dc) !== 1) return false;
    const victim = board[fr][tc];
    return board[tr][tc] === null && victim !== null && victim.kind === 'P' && victim.white !== piece.white;
  }
  if (piece.kind === 'K' && dr === 0 && Math.abs(dc) === 2) {
    const home = piece.white ? 7 : 0;
    if (fr !== home || fc !== 4) return false;
    const base = piece.white ? 0 : 2;
    const kingSide = dc > 0;
    if (!castle[kingSide ? base : base + 1]) return false;
    const rook = board[home][kingSide ? 7 : 0];
    if (rook === null || rook.kind !== 'R' || rook.white !== piece.white) return false;
    const between = kingSide ? [5, 6] : [1, 2, 3];
    for (const c of between) if (board[home][c] !== null) return false;
    const passing = kingSide ? [4, 5, 6] : [4, 3, 2];
    for (const c of passing) if (isAttacked(board, home, c, !piece.white)) return false;
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Make / unmake
// ---------------------------------------------------------------------------

export interface Undo {
  moved: Piece;
  captured: Piece | null;
  capRow: number;
  capCol: number;
  castle: [boolean, boolean, boolean, boolean];
  epRow: number;
  epCol: number;
  halfmove: number;
  h1: number;
  h2: number;
  rookFrom: number; // column or -1
  rookTo: number;
}

export function makeMove(pos: Position, m: BotMove): Undo {
  const b = pos.squares;
  const piece = b[m.fromRow][m.fromCol] as Piece;
  const undo: Undo = {
    moved: piece,
    captured: b[m.toRow][m.toCol],
    capRow: m.toRow,
    capCol: m.toCol,
    castle: [pos.castle[0], pos.castle[1], pos.castle[2], pos.castle[3]],
    epRow: pos.epRow,
    epCol: pos.epCol,
    halfmove: pos.halfmove,
    h1: pos.h1,
    h2: pos.h2,
    rookFrom: -1,
    rookTo: -1,
  };

  let h1 = pos.h1;
  let h2 = pos.h2;
  const oldEp = pos.fide ? epFileActive(b, pos.whiteToMove, pos.epRow, pos.epCol) : -1;
  if (oldEp >= 0) {
    h1 ^= EP_KEYS_1[oldEp];
    h2 ^= EP_KEYS_2[oldEp];
  }

  const pk = piece.white ? 0 : 1;
  const fromK = KIND_INDEX[piece.kind] * 2 + pk;
  h1 ^= PIECE_KEYS_1[fromK * 64 + m.fromRow * 8 + m.fromCol];
  h2 ^= PIECE_KEYS_2[fromK * 64 + m.fromRow * 8 + m.fromCol];

  // en passant capture
  if (pos.fide && piece.kind === 'P' && m.fromCol !== m.toCol && undo.captured === null) {
    undo.capRow = m.fromRow;
    undo.capCol = m.toCol;
    undo.captured = b[m.fromRow][m.toCol];
    b[m.fromRow][m.toCol] = null;
  }
  if (undo.captured !== null) {
    const ck = pieceIdx(undo.captured) * 64 + undo.capRow * 8 + undo.capCol;
    h1 ^= PIECE_KEYS_1[ck];
    h2 ^= PIECE_KEYS_2[ck];
  }

  const promoted = piece.kind === 'P' && (m.toRow === 0 || m.toRow === 7);
  const placed: Piece = promoted ? { white: piece.white, kind: m.promotion || 'Q' } : piece;
  b[m.fromRow][m.fromCol] = null;
  b[m.toRow][m.toCol] = placed;
  const toK = pieceIdx(placed) * 64 + m.toRow * 8 + m.toCol;
  h1 ^= PIECE_KEYS_1[toK];
  h2 ^= PIECE_KEYS_2[toK];

  let newEpRow = -1;
  let newEpCol = -1;
  if (pos.fide) {
    // castling rook
    if (piece.kind === 'K' && Math.abs(m.toCol - m.fromCol) === 2) {
      const row = m.toRow;
      const kingSide = m.toCol === 6;
      const rf = kingSide ? 7 : 0;
      const rt = kingSide ? 5 : 3;
      const rook = b[row][rf];
      b[row][rt] = rook;
      b[row][rf] = null;
      undo.rookFrom = rf;
      undo.rookTo = rt;
      if (rook) {
        const rk = pieceIdx(rook) * 64;
        h1 ^= PIECE_KEYS_1[rk + row * 8 + rf] ^ PIECE_KEYS_1[rk + row * 8 + rt];
        h2 ^= PIECE_KEYS_2[rk + row * 8 + rf] ^ PIECE_KEYS_2[rk + row * 8 + rt];
      }
    }
    // castle rights
    const rights = pos.castle;
    const lose = (i: number) => {
      if (rights[i]) {
        rights[i] = false;
        h1 ^= CASTLE_KEYS_1[i];
        h2 ^= CASTLE_KEYS_2[i];
      }
    };
    if (piece.kind === 'K') {
      const base = piece.white ? 0 : 2;
      lose(base);
      lose(base + 1);
    }
    for (const [r, c] of [
      [m.fromRow, m.fromCol],
      [m.toRow, m.toCol],
    ]) {
      if (r === 7 && c === 7) lose(0);
      else if (r === 7 && c === 0) lose(1);
      else if (r === 0 && c === 7) lose(2);
      else if (r === 0 && c === 0) lose(3);
    }
    if (piece.kind === 'P' && Math.abs(m.toRow - m.fromRow) === 2) {
      newEpRow = (m.fromRow + m.toRow) / 2;
      newEpCol = m.fromCol;
    }
  }

  pos.epRow = newEpRow;
  pos.epCol = newEpCol;
  pos.whiteToMove = !pos.whiteToMove;
  h1 ^= SIDE_KEY_1;
  h2 ^= SIDE_KEY_2;
  if (pos.fide) {
    const f = epFileActive(b, pos.whiteToMove, newEpRow, newEpCol);
    if (f >= 0) {
      h1 ^= EP_KEYS_1[f];
      h2 ^= EP_KEYS_2[f];
    }
  }
  pos.h1 = h1;
  pos.h2 = h2;
  pos.halfmove = piece.kind === 'P' || undo.captured !== null ? 0 : pos.halfmove + 1;
  return undo;
}

export function unmakeMove(pos: Position, m: BotMove, u: Undo): void {
  const b = pos.squares;
  pos.whiteToMove = !pos.whiteToMove;
  b[m.fromRow][m.fromCol] = u.moved;
  b[m.toRow][m.toCol] = null;
  if (u.captured !== null) b[u.capRow][u.capCol] = u.captured;
  if (u.rookFrom >= 0) {
    const row = m.toRow;
    b[row][u.rookFrom] = b[row][u.rookTo];
    b[row][u.rookTo] = null;
  }
  pos.castle[0] = u.castle[0];
  pos.castle[1] = u.castle[1];
  pos.castle[2] = u.castle[2];
  pos.castle[3] = u.castle[3];
  pos.epRow = u.epRow;
  pos.epCol = u.epCol;
  pos.halfmove = u.halfmove;
  pos.h1 = u.h1;
  pos.h2 = u.h2;
}

/** Non-mutating variant: returns a new position after the move. */
export function applyMove(pos: Position, m: BotMove): Position {
  const next: Position = {
    squares: cloneBoard(pos.squares),
    whiteToMove: pos.whiteToMove,
    fide: pos.fide,
    castle: [pos.castle[0], pos.castle[1], pos.castle[2], pos.castle[3]],
    epRow: pos.epRow,
    epCol: pos.epCol,
    halfmove: pos.halfmove,
    h1: pos.h1,
    h2: pos.h2,
  };
  makeMove(next, m);
  return next;
}

// ---------------------------------------------------------------------------
// Move generation
// ---------------------------------------------------------------------------

function pushMove(out: BotMove[], fr: number, fc: number, tr: number, tc: number, promotion: PieceKind = 'Q') {
  out.push({ fromRow: fr, fromCol: fc, toRow: tr, toCol: tc, promotion });
}

/**
 * Pseudo-legal generation (king safety not checked, except castling transit squares).
 * With `capturesOnly`, quiet moves are skipped (queen promotions are still emitted).
 */
export function generatePseudo(pos: Position, out: BotMove[] = [], capturesOnly = false): BotMove[] {
  const b = pos.squares;
  const white = pos.whiteToMove;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = b[r][c];
      if (p === null || p.white !== white) continue;
      switch (p.kind) {
        case 'P': {
          const dir = white ? -1 : 1;
          const nr = r + dir;
          if (nr < 0 || nr > 7) break;
          const promoRow = nr === 0 || nr === 7;
          if (b[nr][c] === null) {
            if (promoRow) {
              if (capturesOnly) pushMove(out, r, c, nr, c, 'Q');
              else for (const k of PROMOTIONS) pushMove(out, r, c, nr, c, k);
            } else if (!capturesOnly) {
              pushMove(out, r, c, nr, c);
              if (r === (white ? 6 : 1) && b[r + 2 * dir][c] === null) pushMove(out, r, c, r + 2 * dir, c);
            }
          }
          for (const dc of [-1, 1]) {
            const nc = c + dc;
            if (nc < 0 || nc > 7) continue;
            const t = b[nr][nc];
            if (t !== null && t.white !== white) {
              if (promoRow) {
                if (capturesOnly) pushMove(out, r, c, nr, nc, 'Q');
                else for (const k of PROMOTIONS) pushMove(out, r, c, nr, nc, k);
              } else pushMove(out, r, c, nr, nc);
            } else if (
              pos.fide &&
              t === null &&
              nr === pos.epRow &&
              nc === pos.epCol &&
              fideSpecial(b, pos.castle, pos.epRow, pos.epCol, p, r, c, nr, nc)
            ) {
              pushMove(out, r, c, nr, nc);
            }
          }
          break;
        }
        case 'N':
        case 'K': {
          const steps = p.kind === 'N' ? KNIGHT_STEPS : KING_STEPS;
          for (const d of steps) {
            const nr = r + d[0];
            const nc = c + d[1];
            if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
            const t = b[nr][nc];
            if (t === null) {
              if (!capturesOnly) pushMove(out, r, c, nr, nc);
            } else if (t.white !== white) {
              pushMove(out, r, c, nr, nc);
            }
          }
          if (p.kind === 'K' && pos.fide && !capturesOnly && c === 4 && r === (white ? 7 : 0)) {
            for (const tc of [6, 2]) {
              if (fideSpecial(b, pos.castle, pos.epRow, pos.epCol, p, r, c, r, tc)) pushMove(out, r, c, r, tc);
            }
          }
          break;
        }
        default: {
          const dirs = p.kind === 'B' ? BISHOP_DIRS : p.kind === 'R' ? ROOK_DIRS : KING_STEPS;
          for (const d of dirs) {
            let nr = r + d[0];
            let nc = c + d[1];
            while (nr >= 0 && nr <= 7 && nc >= 0 && nc <= 7) {
              const t = b[nr][nc];
              if (t === null) {
                if (!capturesOnly) pushMove(out, r, c, nr, nc);
              } else {
                if (t.white !== white) pushMove(out, r, c, nr, nc);
                break;
              }
              nr += d[0];
              nc += d[1];
            }
          }
        }
      }
    }
  }
  return out;
}

/** True when the side that just moved left its own king attacked (FIDE only). */
function movedIntoCheck(pos: Position, mover: boolean): boolean {
  const k = findKing(pos.squares, mover);
  return k === null || isAttacked(pos.squares, k[0], k[1], !mover);
}

/** Legal moves: in FIDE mode filtered for king safety, otherwise pseudo-legal. */
export function generateMoves(pos: Position, capturesOnly = false): BotMove[] {
  const pseudo = generatePseudo(pos, [], capturesOnly);
  if (!pos.fide) return pseudo;
  const mover = pos.whiteToMove;
  const out: BotMove[] = [];
  for (const m of pseudo) {
    const u = makeMove(pos, m);
    const bad = movedIntoCheck(pos, mover);
    unmakeMove(pos, m, u);
    if (!bad) out.push(m);
  }
  return out;
}

export function isLegalMove(pos: Position, fr: number, fc: number, tr: number, tc: number): boolean {
  const p = pos.squares[fr][fc];
  if (p === null || p.white !== pos.whiteToMove) return false;
  if (!pseudoLegal(pos.squares, p, fr, fc, tr, tc)) {
    if (!pos.fide || !fideSpecial(pos.squares, pos.castle, pos.epRow, pos.epCol, p, fr, fc, tr, tc)) return false;
  }
  if (!pos.fide) return true;
  const m: BotMove = { fromRow: fr, fromCol: fc, toRow: tr, toCol: tc, promotion: 'Q' };
  const u = makeMove(pos, m);
  const bad = movedIntoCheck(pos, p.white);
  unmakeMove(pos, m, u);
  return !bad;
}

export function hasLegalMove(pos: Position): boolean {
  const pseudo = generatePseudo(pos);
  if (!pos.fide) return pseudo.length > 0;
  const mover = pos.whiteToMove;
  for (const m of pseudo) {
    const u = makeMove(pos, m);
    const bad = movedIntoCheck(pos, mover);
    unmakeMove(pos, m, u);
    if (!bad) return true;
  }
  return false;
}

export function perft(pos: Position, depth: number): number {
  if (depth === 0) return 1;
  const moves = generateMoves(pos);
  if (depth === 1) return moves.length;
  let n = 0;
  for (const m of moves) {
    const u = makeMove(pos, m);
    n += perft(pos, depth - 1);
    unmakeMove(pos, m, u);
  }
  return n;
}

// ---------------------------------------------------------------------------
// Draw / game-end detection
// ---------------------------------------------------------------------------

/** Only the two kings are left. */
export function onlyKings(board: Board): boolean {
  let count = 0;
  for (const row of board) {
    for (const p of row) {
      if (p === null) continue;
      count++;
      if (p.kind !== 'K') return false;
    }
  }
  return count === 2;
}

/** FIDE dead position (no sequence of legal moves can mate): K v K, K+B v K, K+N v K, same-colour bishops. */
export function deadPosition(board: Board): boolean {
  let knights = 0;
  let bishops = 0;
  const parity = new Set<number>();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p === null || p.kind === 'K') continue;
      if (p.kind === 'N') knights++;
      else if (p.kind === 'B') {
        bishops++;
        parity.add((r + c) % 2);
      } else return false;
    }
  }
  if (knights === 0 && bishops <= 1) return true;
  if (knights === 1 && bishops === 0) return true;
  return knights === 0 && parity.size === 1;
}

export const FIFTY_MOVE_PLIES = 100;

/** Number of times `key` occurs in `history` (which should already contain the current position). */
export function countOccurrences(history: readonly string[], key: string): number {
  let n = 0;
  for (const k of history) if (k === key) n++;
  return n;
}

// ---------------------------------------------------------------------------
// Notation: SAN, UCI, FEN, PGN
// ---------------------------------------------------------------------------

const FILES = 'abcdefgh';

export function squareName(r: number, c: number): string {
  return `${FILES[c]}${8 - r}`;
}

export function moveToUci(m: BotMove, isPromotion = false): string {
  const base = `${squareName(m.fromRow, m.fromCol)}${squareName(m.toRow, m.toCol)}`;
  return isPromotion ? base + m.promotion.toLowerCase() : base;
}

export function parseUci(pos: Position, uci: string): BotMove | null {
  if (uci.length < 4) return null;
  const fc = FILES.indexOf(uci[0]);
  const tc = FILES.indexOf(uci[2]);
  const fr = 8 - Number(uci[1]);
  const tr = 8 - Number(uci[3]);
  if (fc < 0 || tc < 0 || !(fr >= 0 && fr < 8) || !(tr >= 0 && tr < 8)) return null;
  const promo = (uci[4]?.toUpperCase() as PieceKind | undefined) ?? 'Q';
  const moves = generateMoves(pos);
  return (
    moves.find(
      (m) =>
        m.fromRow === fr &&
        m.fromCol === fc &&
        m.toRow === tr &&
        m.toCol === tc &&
        (pos.squares[fr][fc]?.kind !== 'P' || (tr !== 0 && tr !== 7) || m.promotion === promo)
    ) ?? null
  );
}

/** Standard algebraic notation for `m` played in `pos` (pos is not modified). */
export function toSAN(pos: Position, m: BotMove): string {
  const b = pos.squares;
  const piece = b[m.fromRow][m.fromCol];
  if (!piece) return '?';
  let san: string;
  const isCapture =
    b[m.toRow][m.toCol] !== null || (pos.fide && piece.kind === 'P' && m.fromCol !== m.toCol);
  if (pos.fide && piece.kind === 'K' && Math.abs(m.toCol - m.fromCol) === 2) {
    san = m.toCol > m.fromCol ? 'O-O' : 'O-O-O';
  } else if (piece.kind === 'P') {
    san = isCapture ? `${FILES[m.fromCol]}x${squareName(m.toRow, m.toCol)}` : squareName(m.toRow, m.toCol);
    if (m.toRow === 0 || m.toRow === 7) san += `=${m.promotion}`;
  } else {
    let dis = '';
    const others = generateMoves(pos).filter(
      (o) =>
        o.toRow === m.toRow &&
        o.toCol === m.toCol &&
        !(o.fromRow === m.fromRow && o.fromCol === m.fromCol) &&
        b[o.fromRow][o.fromCol]?.kind === piece.kind
    );
    if (others.length > 0) {
      const sameFile = others.some((o) => o.fromCol === m.fromCol);
      const sameRank = others.some((o) => o.fromRow === m.fromRow);
      if (!sameFile) dis = FILES[m.fromCol];
      else if (!sameRank) dis = String(8 - m.fromRow);
      else dis = squareName(m.fromRow, m.fromCol);
    }
    san = `${piece.kind}${dis}${isCapture ? 'x' : ''}${squareName(m.toRow, m.toCol)}`;
  }
  if (pos.fide) {
    const next = applyMove(pos, m);
    if (inCheck(next.squares, next.whiteToMove)) san += hasLegalMove(next) ? '+' : '#';
  }
  return san;
}

export function toFEN(pos: Position, fullmove = 1): string {
  const rows: string[] = [];
  for (let r = 0; r < 8; r++) {
    let s = '';
    let empty = 0;
    for (let c = 0; c < 8; c++) {
      const p = pos.squares[r][c];
      if (p === null) {
        empty++;
        continue;
      }
      if (empty) {
        s += empty;
        empty = 0;
      }
      s += p.white ? p.kind : p.kind.toLowerCase();
    }
    if (empty) s += empty;
    rows.push(s);
  }
  const castle =
    (pos.castle[0] ? 'K' : '') + (pos.castle[1] ? 'Q' : '') + (pos.castle[2] ? 'k' : '') + (pos.castle[3] ? 'q' : '') || '-';
  const ep = pos.epRow >= 0 ? squareName(pos.epRow, pos.epCol) : '-';
  return `${rows.join('/')} ${pos.whiteToMove ? 'w' : 'b'} ${castle} ${ep} ${pos.halfmove} ${fullmove}`;
}

export function fromFEN(fen: string, fide = true): Position {
  const [placement, turn, castleStr = '-', ep = '-', half = '0'] = fen.trim().split(/\s+/);
  const squares: Board = Array.from({ length: 8 }, () => Array<Piece | null>(8).fill(null));
  placement.split('/').forEach((rowStr, r) => {
    let c = 0;
    for (const ch of rowStr) {
      if (/\d/.test(ch)) c += Number(ch);
      else {
        squares[r][c++] = { white: ch === ch.toUpperCase(), kind: ch.toUpperCase() as PieceKind };
      }
    }
  });
  const epValid = ep !== '-' && ep.length === 2;
  return makePosition({
    squares,
    whiteToMove: turn !== 'b',
    fide,
    castle: [castleStr.includes('K'), castleStr.includes('Q'), castleStr.includes('k'), castleStr.includes('q')],
    epRow: epValid ? 8 - Number(ep[1]) : -1,
    epCol: epValid ? FILES.indexOf(ep[0]) : -1,
    halfmove: Number(half) || 0,
  });
}

export interface PgnOptions {
  moves: BotMove[];
  /** '1-0' | '0-1' | '1/2-1/2' | '*' */
  result: string;
  fide: boolean;
  white?: string;
  black?: string;
  date?: Date;
  event?: string;
  termination?: string;
}

export function buildPGN(opts: PgnOptions): string {
  const d = opts.date ?? new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const headers: [string, string][] = [
    ['Event', opts.event ?? 'The Sovereign'],
    ['Site', 'The Sovereign (Android)'],
    ['Date', `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`],
    ['White', opts.white ?? 'White'],
    ['Black', opts.black ?? 'Black'],
    ['Result', opts.result],
  ];
  if (!opts.fide) headers.push(['Variant', 'King Capture']);
  if (opts.termination) headers.push(['Termination', opts.termination]);
  const pos = startPosition(opts.fide);
  const parts: string[] = [];
  opts.moves.forEach((m, i) => {
    if (pos.whiteToMove) parts.push(`${Math.floor(i / 2) + 1}.`);
    else if (i === 0) parts.push(`${1}...`);
    parts.push(toSAN(pos, m));
    makeMove(pos, m);
  });
  parts.push(opts.result);
  const head = headers.map(([k, v]) => `[${k} "${v.replace(/"/g, "'")}"]`).join('\n');
  return `${head}\n\n${parts.join(' ')}\n`;
}

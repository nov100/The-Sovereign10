import { BotLevel, BotMove, BotPosition, PieceKind } from '../types/game';
import {
  FIFTY_MOVE_PLIES,
  Position,
  findKing,
  generateMoves,
  generatePseudo,
  isAttacked,
  makeMove,
  makePosition,
  parseUci,
  positionKey,
  startPosition,
  unmakeMove,
} from './rules';

const INF = 1_000_000;
const MATE = 100_000;
const MATE_BOUND = MATE - 1000;

const VALUE: Record<PieceKind, number> = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };
/** victim ordering values (the king is "worth" the most so king captures are tried first) */
const ORDER_VALUE: Record<PieceKind, number> = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 100 };

// Piece-square tables, white's point of view, index = row * 8 + col with row 0 = rank 8.
// prettier-ignore
const PST: Record<Exclude<PieceKind, 'K'>, number[]> = {
  P: [
     0,  0,  0,  0,  0,  0,  0,  0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
     5,  5, 10, 25, 25, 10,  5,  5,
     0,  0,  0, 20, 20,  0,  0,  0,
     5, -5,-10,  0,  0,-10, -5,  5,
     5, 10, 10,-20,-20, 10, 10,  5,
     0,  0,  0,  0,  0,  0,  0,  0,
  ],
  N: [
    -50,-40,-30,-30,-30,-30,-40,-50,
    -40,-20,  0,  0,  0,  0,-20,-40,
    -30,  0, 10, 15, 15, 10,  0,-30,
    -30,  5, 15, 20, 20, 15,  5,-30,
    -30,  0, 15, 20, 20, 15,  0,-30,
    -30,  5, 10, 15, 15, 10,  5,-30,
    -40,-20,  0,  5,  5,  0,-20,-40,
    -50,-40,-30,-30,-30,-30,-40,-50,
  ],
  B: [
    -20,-10,-10,-10,-10,-10,-10,-20,
    -10,  0,  0,  0,  0,  0,  0,-10,
    -10,  0,  5, 10, 10,  5,  0,-10,
    -10,  5,  5, 10, 10,  5,  5,-10,
    -10,  0, 10, 10, 10, 10,  0,-10,
    -10, 10, 10, 10, 10, 10, 10,-10,
    -10,  5,  0,  0,  0,  0,  5,-10,
    -20,-10,-10,-10,-10,-10,-10,-20,
  ],
  R: [
     0,  0,  0,  0,  0,  0,  0,  0,
     5, 10, 10, 10, 10, 10, 10,  5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
     0,  0,  0,  5,  5,  0,  0,  0,
  ],
  Q: [
    -20,-10,-10, -5, -5,-10,-10,-20,
    -10,  0,  0,  0,  0,  0,  0,-10,
    -10,  0,  5,  5,  5,  5,  0,-10,
     -5,  0,  5,  5,  5,  5,  0, -5,
      0,  0,  5,  5,  5,  5,  0, -5,
    -10,  5,  5,  5,  5,  5,  0,-10,
    -10,  0,  5,  0,  0,  0,  0,-10,
    -20,-10,-10, -5, -5,-10,-10,-20,
  ],
};
// prettier-ignore
const KING_MG = [
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -20,-30,-30,-40,-40,-30,-30,-20,
  -10,-20,-20,-20,-20,-20,-20,-10,
   20, 20,  0,  0,  0,  0, 20, 20,
   20, 30, 10,  0,  0, 10, 30, 20,
];
// prettier-ignore
const KING_EG = [
  -50,-40,-30,-20,-20,-30,-40,-50,
  -30,-20,-10,  0,  0,-10,-20,-30,
  -30,-10, 20, 30, 30, 20,-10,-30,
  -30,-10, 30, 40, 40, 30,-10,-30,
  -30,-10, 30, 40, 40, 30,-10,-30,
  -30,-10, 20, 30, 30, 20,-10,-30,
  -30,-30,  0,  0,  0,  0,-30,-30,
  -50,-30,-30,-30,-30,-30,-30,-50,
];
const PASSED_BONUS = [0, 5, 10, 20, 35, 60, 100, 0];

const PROMO_INDEX: Record<string, number> = { Q: 0, R: 1, B: 2, N: 3 };

function encode(m: BotMove): number {
  return (m.fromRow * 8 + m.fromCol) | ((m.toRow * 8 + m.toCol) << 6) | ((PROMO_INDEX[m.promotion] ?? 0) << 12);
}
function sameMove(m: BotMove, code: number): boolean {
  return code !== 0 && encode(m) === code;
}

class SearchStopped extends Error {}

interface Level {
  maxDepth: number;
  minDepth: number;
  softMs: number;
  hardMs: number;
  bookPlies: number;
}

const LEVELS: Record<Exclude<BotLevel, BotLevel.EASY>, Level> = {
  [BotLevel.MEDIUM]: { maxDepth: 2, minDepth: 2, softMs: 500, hardMs: 1500, bookPlies: 6 },
  [BotLevel.HARD]: { maxDepth: 6, minDepth: 3, softMs: 1200, hardMs: 3500, bookPlies: 10 },
  [BotLevel.EXPERT]: { maxDepth: 12, minDepth: 4, softMs: 3000, hardMs: 8000, bookPlies: 14 },
};

// ---------------------------------------------------------------------------
// Opening book (UCI lines) - indexed lazily by position key
// ---------------------------------------------------------------------------

// prettier-ignore
const BOOK_LINES: string[] = [
  'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8',
  'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d4 e5d4 c3d4 c5b4 b1c3',
  'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d3 f8c5 c2c3 d7d6 e1g1',
  'e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 g8f6 d4c6 b7c6 e4e5 d8e7',
  'e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4 d2d4 d6d5 f1d3 f8e7',
  'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 c1e3 e7e5',
  'e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g8f6 b1c3 e7e5 d4b5 d7d6',
  'e2e4 c7c5 g1f3 e7e6 d2d4 c5d4 f3d4 a7a6 f1d3 g8f6 e1g1',
  'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 c1g5 f8e7 e4e5 f6d7 g5e7 d8e7',
  'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5 e4g3 f5g6 h2h4 h7h6 g1f3 b8d7',
  'e2e4 d7d5 e4d5 d8d5 b1c3 d5a5 d2d4 g8f6 g1f3 c7c6 f1c4',
  'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8 g1f3 b8d7',
  'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4 a2a4 c8f5 e2e3 e7e6',
  'd2d4 d7d5 g1f3 g8f6 c1f4 e7e6 e2e3 c7c5 c2c3 b8c6 b1d2',
  'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8 f1d3 d7d5 g1f3 c7c5',
  'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8 f1e2 e7e5',
  'd2d4 g8f6 g1f3 e7e6 c2c4 b7b6 g2g3 c8b7 f1g2 f8e7 e1g1 e8g8',
  'c2c4 e7e5 b1c3 g8f6 g1f3 b8c6 g2g3 d7d5 c4d5 f6d5 f1g2 d5b6',
  'c2c4 g8f6 b1c3 e7e6 e2e4 d7d5 e4e5 f6d7 c4d5 e6d5',
  'g1f3 d7d5 g2g3 g8f6 f1g2 e7e6 e1g1 f8e7 d2d3 e8g8',
  'g1f3 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 d2d4 e8g8 f1e2',
];

interface BookEntry {
  uci: string;
  ply: number;
}
const bookCache = new Map<boolean, Map<string, BookEntry[]>>();

function bookFor(fide: boolean): Map<string, BookEntry[]> {
  const cached = bookCache.get(fide);
  if (cached) return cached;
  const book = new Map<string, BookEntry[]>();
  for (const line of BOOK_LINES) {
    const pos = startPosition(fide);
    const moves = line.split(' ');
    for (let i = 0; i < moves.length; i++) {
      const m = parseUci(pos, moves[i]);
      if (!m) break;
      const key = positionKey(pos);
      const list = book.get(key) ?? [];
      if (!list.some((e) => e.uci === moves[i])) list.push({ uci: moves[i], ply: i });
      book.set(key, list);
      makeMove(pos, m);
    }
  }
  bookCache.set(fide, book);
  return book;
}

function bookMove(pos: Position, maxPly: number): BotMove | null {
  const entries = bookFor(pos.fide).get(positionKey(pos));
  if (!entries) return null;
  const usable = entries.filter((e) => e.ply < maxPly);
  while (usable.length > 0) {
    const i = Math.floor(Math.random() * usable.length);
    const m = parseUci(pos, usable[i].uci);
    if (m) return m;
    usable.splice(i, 1);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Searcher
// ---------------------------------------------------------------------------

const TT_BITS = 18;
const TT_SIZE = 1 << TT_BITS;
const TT_MASK = TT_SIZE - 1;

class Searcher {
  pos!: Position;
  deadline = 0;
  nodes = 0;

  private ttCheck = new Int32Array(TT_SIZE);
  private ttMove = new Int32Array(TT_SIZE);
  private ttScore = new Int32Array(TT_SIZE);
  private ttDepth = new Int8Array(TT_SIZE);
  private ttFlag = new Uint8Array(TT_SIZE); // 0 empty, 1 exact, 2 lower, 3 upper
  private killers = new Int32Array(2 * 128);
  private history = new Int32Array(2 * 4096);
  private path = new Int32Array(256);
  private rootSeen = new Set<number>();

  clear() {
    this.ttFlag.fill(0);
    this.killers.fill(0);
    this.history.fill(0);
  }

  // ----- evaluation (from the side to move's point of view) -----
  evaluate(): number {
    const pos = this.pos;
    const b = pos.squares;
    let mg = 0;
    let eg = 0;
    let nonPawn = 0;
    const pawnCount = [new Int8Array(8), new Int8Array(8)];
    const blackMin = new Int8Array(8).fill(8); // most advanced (smallest row) black pawn per file
    const whiteMax = new Int8Array(8).fill(-1); // most advanced (largest row) white pawn per file
    const bishops = [0, 0];
    const rooks: number[] = [];
    const pawns: number[] = [];

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = b[r][c];
        if (p === null) continue;
        const sgn = p.white ? 1 : -1;
        const idx = p.white ? r * 8 + c : (7 - r) * 8 + c;
        if (p.kind === 'K') {
          mg += sgn * KING_MG[idx];
          eg += sgn * KING_EG[idx];
          continue;
        }
        const v = VALUE[p.kind] + PST[p.kind][idx];
        mg += sgn * v;
        eg += sgn * v;
        if (p.kind === 'P') {
          const side = p.white ? 0 : 1;
          pawnCount[side][c]++;
          if (p.white) whiteMax[c] = Math.max(whiteMax[c], r);
          else blackMin[c] = Math.min(blackMin[c], r);
          pawns.push(r * 8 + c);
        } else {
          nonPawn += VALUE[p.kind];
          if (p.kind === 'B') bishops[p.white ? 0 : 1]++;
          if (p.kind === 'R') rooks.push(r * 8 + c);
        }
      }
    }

    let pawnScore = 0;
    for (let side = 0; side < 2; side++) {
      const sgn = side === 0 ? 1 : -1;
      for (let f = 0; f < 8; f++) {
        const n = pawnCount[side][f];
        if (n === 0) continue;
        if (n > 1) pawnScore -= sgn * 12 * (n - 1);
        const left = f > 0 ? pawnCount[side][f - 1] : 0;
        const right = f < 7 ? pawnCount[side][f + 1] : 0;
        if (left === 0 && right === 0) pawnScore -= sgn * 10 * n;
      }
    }
    for (const sq of pawns) {
      const r = sq >> 3;
      const c = sq & 7;
      const white = b[r][c]!.white;
      let passed = true;
      for (let f = Math.max(0, c - 1); f <= Math.min(7, c + 1); f++) {
        if (white ? blackMin[f] < r : whiteMax[f] > r) {
          passed = false;
          break;
        }
      }
      if (passed) {
        const adv = Math.max(0, Math.min(7, white ? 6 - r : r - 1));
        pawnScore += (white ? 1 : -1) * PASSED_BONUS[adv];
      }
    }
    mg += pawnScore;
    eg += pawnScore * 1.4;

    let misc = 0;
    if (bishops[0] >= 2) misc += 30;
    if (bishops[1] >= 2) misc -= 30;
    for (const sq of rooks) {
      const r = sq >> 3;
      const c = sq & 7;
      const white = b[r][c]!.white;
      const own = pawnCount[white ? 0 : 1][c];
      const enemy = pawnCount[white ? 1 : 0][c];
      const bonus = own === 0 ? (enemy === 0 ? 20 : 10) : 0;
      misc += white ? bonus : -bonus;
    }

    const phase = Math.min(1, nonPawn / 5000);
    const score = Math.round((mg + misc) * phase + (eg + misc) * (1 - phase)) + (pos.whiteToMove ? 10 : -10);
    return pos.whiteToMove ? score : -score;
  }

  private kingAttacked(white: boolean): boolean {
    const k = findKing(this.pos.squares, white);
    return k !== null && isAttacked(this.pos.squares, k[0], k[1], !white);
  }

  // ----- move ordering -----
  private scoreMove(m: BotMove, ttMove: number, ply: number, stm: boolean): number {
    const b = this.pos.squares;
    const mover = b[m.fromRow][m.fromCol]!;
    const target = b[m.toRow][m.toCol];
    const code = encode(m);
    if (code === ttMove) return 10_000_000;
    if (target !== null) {
      return 1_000_000 + ORDER_VALUE[target.kind] * 100 - ORDER_VALUE[mover.kind] + (m.promotion === 'Q' ? 0 : -1);
    }
    if (mover.kind === 'P' && (m.toRow === 0 || m.toRow === 7)) return 900_000 + (m.promotion === 'Q' ? 100 : 0);
    if (mover.kind === 'P' && m.fromCol !== m.toCol) return 950_000; // en passant
    if (this.killers[ply * 2] === code) return 800_000;
    if (this.killers[ply * 2 + 1] === code) return 790_000;
    return this.history[(stm ? 0 : 4096) + m.fromRow * 512 + m.fromCol * 64 + m.toRow * 8 + m.toCol];
  }

  private order(moves: BotMove[], ttMove: number, ply: number): number[] {
    const stm = this.pos.whiteToMove;
    const scores = moves.map((m) => this.scoreMove(m, ttMove, ply, stm));
    return scores;
  }

  // ----- transposition table helpers -----
  private ttGet(ply: number, depth: number, alpha: number, beta: number): { move: number; score: number | null } {
    const pos = this.pos;
    const i = pos.h1 & TT_MASK;
    if (this.ttFlag[i] === 0 || this.ttCheck[i] !== pos.h2) return { move: 0, score: null };
    const move = this.ttMove[i];
    if (this.ttDepth[i] < depth) return { move, score: null };
    let s = this.ttScore[i];
    if (s > MATE_BOUND) s -= ply;
    else if (s < -MATE_BOUND) s += ply;
    const f = this.ttFlag[i];
    if (f === 1) return { move, score: s };
    if (f === 2 && s >= beta) return { move, score: s };
    if (f === 3 && s <= alpha) return { move, score: s };
    return { move, score: null };
  }

  private ttPut(ply: number, depth: number, score: number, flag: number, move: number) {
    const pos = this.pos;
    const i = pos.h1 & TT_MASK;
    if (this.ttFlag[i] !== 0 && this.ttCheck[i] !== pos.h2 && this.ttDepth[i] > depth + 2) return;
    let s = score;
    if (s > MATE_BOUND) s += ply;
    else if (s < -MATE_BOUND) s -= ply;
    this.ttCheck[i] = pos.h2;
    this.ttMove[i] = move;
    this.ttScore[i] = s;
    this.ttDepth[i] = Math.max(-127, Math.min(127, depth));
    this.ttFlag[i] = flag;
  }

  private isRepetition(ply: number): boolean {
    const pos = this.pos;
    if (pos.halfmove >= FIFTY_MOVE_PLIES) return true;
    for (let i = ply - 2; i >= 0 && i >= ply - pos.halfmove; i -= 2) {
      if (this.path[i] === pos.h1) return true;
    }
    return this.rootSeen.has(pos.h1);
  }

  // ----- quiescence -----
  private qsearch(alphaIn: number, beta: number, ply: number, qd: number): number {
    if ((++this.nodes & 2047) === 0 && performance.now() >= this.deadline) throw new SearchStopped();
    const pos = this.pos;
    const fide = pos.fide;
    const stm = pos.whiteToMove;
    let alpha = alphaIn;
    const attacked = this.kingAttacked(stm);
    if (ply >= 120) return this.evaluate();

    let best = -INF;
    if (!attacked) {
      const stand = this.evaluate();
      if (stand >= beta) return stand;
      if (stand > alpha) alpha = stand;
      best = stand;
    } else if (qd >= 6) {
      return this.evaluate();
    }

    const moves = generatePseudo(pos, [], !attacked);
    const scores = this.order(moves, 0, ply);
    let legal = 0;
    for (let i = 0; i < moves.length; i++) {
      let bi = i;
      for (let j = i + 1; j < moves.length; j++) if (scores[j] > scores[bi]) bi = j;
      if (bi !== i) {
        [moves[i], moves[bi]] = [moves[bi], moves[i]];
        [scores[i], scores[bi]] = [scores[bi], scores[i]];
      }
      const m = moves[i];
      const target = pos.squares[m.toRow][m.toCol];
      if (!fide && target !== null && target.kind === 'K') return MATE - ply;
      const u = makeMove(pos, m);
      if (fide && this.kingAttacked(!pos.whiteToMove)) {
        unmakeMove(pos, m, u);
        continue;
      }
      legal++;
      const score = -this.qsearch(-beta, -alpha, ply + 1, qd + 1);
      unmakeMove(pos, m, u);
      if (score > best) best = score;
      if (score > alpha) {
        alpha = score;
        if (alpha >= beta) break;
      }
    }
    if (attacked && fide && legal === 0) return -MATE + ply;
    return best;
  }

  // ----- main search -----
  private negamax(depthIn: number, alphaIn: number, beta: number, ply: number): number {
    if ((++this.nodes & 2047) === 0 && performance.now() >= this.deadline) throw new SearchStopped();
    const pos = this.pos;
    const fide = pos.fide;
    const stm = pos.whiteToMove;
    this.path[ply] = pos.h1;
    if (ply > 0 && this.isRepetition(ply)) return 0;
    if (ply >= 120) return this.evaluate();

    let alpha = alphaIn;
    let depth = depthIn;
    const inChk = this.kingAttacked(stm);
    if (inChk) depth++;
    if (depth <= 0) return this.qsearch(alpha, beta, ply, 0);

    const tt = this.ttGet(ply, depth, alpha, beta);
    if (tt.score !== null && ply > 0) return tt.score;

    const moves = generatePseudo(pos);
    const scores = this.order(moves, tt.move, ply);
    const origAlpha = alpha;
    let best = -INF;
    let bestCode = 0;
    let legal = 0;

    for (let i = 0; i < moves.length; i++) {
      let bi = i;
      for (let j = i + 1; j < moves.length; j++) if (scores[j] > scores[bi]) bi = j;
      if (bi !== i) {
        [moves[i], moves[bi]] = [moves[bi], moves[i]];
        [scores[i], scores[bi]] = [scores[bi], scores[i]];
      }
      const m = moves[i];
      const target = pos.squares[m.toRow][m.toCol];
      if (!fide && target !== null && target.kind === 'K') return MATE - ply;
      const u = makeMove(pos, m);
      if (fide && this.kingAttacked(!pos.whiteToMove)) {
        unmakeMove(pos, m, u);
        continue;
      }
      legal++;
      const quiet = u.captured === null && !(u.moved.kind === 'P' && (m.toRow === 0 || m.toRow === 7));
      let score: number;
      if (legal === 1) {
        score = -this.negamax(depth - 1, -beta, -alpha, ply + 1);
      } else {
        let reduce = 0;
        if (depth >= 3 && legal > 4 && quiet && !inChk) reduce = legal > 10 && depth >= 5 ? 2 : 1;
        score = -this.negamax(depth - 1 - reduce, -alpha - 1, -alpha, ply + 1);
        if (score > alpha && reduce > 0) score = -this.negamax(depth - 1, -alpha - 1, -alpha, ply + 1);
        if (score > alpha && score < beta) score = -this.negamax(depth - 1, -beta, -alpha, ply + 1);
      }
      unmakeMove(pos, m, u);

      if (score > best) {
        best = score;
        bestCode = encode(m);
      }
      if (score > alpha) {
        alpha = score;
        if (alpha >= beta) {
          if (quiet) {
            const code = encode(m);
            if (this.killers[ply * 2] !== code) {
              this.killers[ply * 2 + 1] = this.killers[ply * 2];
              this.killers[ply * 2] = code;
            }
            this.history[(stm ? 0 : 4096) + m.fromRow * 512 + m.fromCol * 64 + m.toRow * 8 + m.toCol] += depth * depth;
          }
          break;
        }
      }
    }

    if (legal === 0) return fide && inChk ? -MATE + ply : 0;
    const flag = best <= origAlpha ? 3 : best >= beta ? 2 : 1;
    this.ttPut(ply, depth, best, flag, bestCode);
    return best;
  }

  /** Scores every root move with a full window at `depth` (used for the humanised medium level). */
  scoreRoot(pos: Position, depth: number, rootHistory: string[] | undefined, deadline: number): { move: BotMove; score: number }[] {
    this.pos = pos;
    this.deadline = deadline;
    this.setRootHistory(pos, rootHistory);
    this.path[0] = pos.h1;
    const out: { move: BotMove; score: number }[] = [];
    for (const m of generateMoves(pos)) {
      const target = pos.squares[m.toRow][m.toCol];
      if (!pos.fide && target !== null && target.kind === 'K') {
        out.push({ move: m, score: MATE });
        continue;
      }
      const u = makeMove(pos, m);
      let score: number;
      try {
        score = -this.negamax(depth - 1, -INF, INF, 1);
      } catch (e) {
        unmakeMove(pos, m, u);
        if (e instanceof SearchStopped) break;
        throw e;
      }
      unmakeMove(pos, m, u);
      out.push({ move: m, score });
    }
    return out;
  }

  private setRootHistory(_pos: Position, history: string[] | undefined) {
    this.rootSeen = new Set<number>();
    if (!history) return;
    // everything except the current position (the last entry)
    for (let i = 0; i < history.length - 1; i++) this.rootSeen.add(Number(history[i].split('_')[0]));
  }

  /** Iterative deepening search. Returns the best move found within the time limits. */
  search(pos: Position, level: Level, rootHistory: string[] | undefined, softOverride?: number): BotMove | null {
    this.pos = pos;
    this.nodes = 0;
    this.setRootHistory(pos, rootHistory);
    this.path[0] = pos.h1;
    this.killers.fill(0);

    const rootMoves = generateMoves(pos);
    if (rootMoves.length === 0) return null;
    if (rootMoves.length === 1) return rootMoves[0];

    const start = performance.now();
    const soft = softOverride ?? level.softMs;
    const hard = Math.max(level.hardMs, soft * 2.5);
    let best: BotMove = rootMoves[0];
    let bestCode = 0;

    // order root moves: captures first as a cheap initial ordering
    const initScores = this.order(rootMoves, 0, 0);
    const idx = rootMoves.map((_, i) => i).sort((a, b) => initScores[b] - initScores[a]);
    let ordered = idx.map((i) => rootMoves[i]);
    best = ordered[0];

    for (let depth = 1; depth <= level.maxDepth; depth++) {
      const mustFinish = depth <= level.minDepth;
      if (!mustFinish && performance.now() - start > soft * 0.55) break;
      this.deadline = start + (mustFinish ? hard : soft);

      // previous best first
      if (bestCode !== 0) {
        const k = ordered.findIndex((m) => sameMove(m, bestCode));
        if (k > 0) ordered = [ordered[k], ...ordered.slice(0, k), ...ordered.slice(k + 1)];
      }

      let alpha = -INF;
      let iterBest: BotMove | null = null;
      let iterScore = -INF;
      let completed = true;
      try {
        for (let i = 0; i < ordered.length; i++) {
          const m = ordered[i];
          const target = pos.squares[m.toRow][m.toCol];
          if (!pos.fide && target !== null && target.kind === 'K') {
            return m; // capture the king: game over
          }
          const u = makeMove(pos, m);
          let score: number;
          try {
            if (i === 0) {
              score = -this.negamax(depth - 1, -INF, -alpha, 1);
            } else {
              score = -this.negamax(depth - 1, -alpha - 1, -alpha, 1);
              if (score > alpha) score = -this.negamax(depth - 1, -INF, -alpha, 1);
            }
          } finally {
            unmakeMove(pos, m, u);
          }
          if (i === 0 || score > alpha) {
            if (i === 0 || score > iterScore) {
              iterBest = m;
              iterScore = score;
            }
            alpha = Math.max(alpha, score);
          }
        }
      } catch (e) {
        if (!(e instanceof SearchStopped)) throw e;
        completed = false;
      }
      if (iterBest) {
        // a partial iteration is only trusted when its first (previous-best) move was fully searched
        best = iterBest;
        bestCode = encode(iterBest);
      }
      if (!completed) break;
      if (iterScore > MATE_BOUND || iterScore < -MATE_BOUND) break; // forced mate found / seen
    }
    return best;
  }
}

let shared: Searcher | null = null;
function searcher(): Searcher {
  if (!shared) shared = new Searcher();
  return shared;
}

function toPosition(start: BotPosition): Position {
  return makePosition({
    squares: start.squares,
    whiteToMove: start.whiteToMove,
    fide: start.fide,
    castle: start.castle,
    epRow: start.epRow,
    epCol: start.epCol,
    halfmove: start.halfmove ?? 0,
  });
}

export const BotEngine = {
  /**
   * Picks a move for the side to move (must be the bot's side).
   * `maxSearchMs` optionally overrides the level's soft time budget.
   */
  chooseMove(start: BotPosition, level: BotLevel, botWhite: boolean, maxSearchMs?: number): BotMove | null {
    if (start.whiteToMove !== botWhite) return null;
    const pos = toPosition(start);
    const rootMoves = generateMoves(pos);
    if (rootMoves.length === 0) return null;

    if (level === BotLevel.EASY) {
      const captures = rootMoves.filter(
        (m) => pos.squares[m.toRow][m.toCol] !== null && m.promotion === 'Q'
      );
      const queenOnly = rootMoves.filter((m) => m.promotion === 'Q');
      const pool = captures.length > 0 ? captures : queenOnly;
      return pool[Math.floor(Math.random() * pool.length)];
    }

    const cfg = LEVELS[level];
    const s = searcher();
    if ((start.history?.length ?? 0) <= 1) s.clear();

    const book = bookMove(pos, cfg.bookPlies);
    if (book) return book;

    if (level === BotLevel.MEDIUM) {
      const deadline = performance.now() + (maxSearchMs ?? cfg.hardMs);
      const scored = s.scoreRoot(pos, cfg.maxDepth, start.history, deadline);
      if (scored.length === 0) return rootMoves[0];
      const top = Math.max(...scored.map((x) => x.score));
      if (top > MATE_BOUND) return scored.find((x) => x.score === top)!.move;
      const near = scored.filter((x) => x.score >= top - 35);
      return near[Math.floor(Math.random() * near.length)].move;
    }

    return s.search(pos, cfg, start.history, maxSearchMs) ?? rootMoves[0];
  },

  /** Static judgement used when the human offers a draw: accept only when not clearly better. */
  acceptsDraw(start: BotPosition, botWhite: boolean): boolean {
    const pos = toPosition(start);
    const s = searcher();
    s.pos = pos;
    // evaluate() is from the side to move's view
    const stm = s.evaluate();
    const botView = pos.whiteToMove === botWhite ? stm : -stm;
    if ((start.halfmove ?? 0) >= 60) return true;
    return botView <= 60;
  },

  /** Drops cached search state (called when a new game starts). */
  reset() {
    shared?.clear();
  },
};

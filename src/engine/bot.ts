import { BotLevel, BotMove, BotPosition, Piece, PieceKind } from '../types/game';

const INF = 1_000_000;
const WIN = 100_000;

const PIECE_VALUES: Record<PieceKind, number> = {
  P: 100,
  N: 320,
  B: 335,
  R: 500,
  Q: 900,
  K: 0,
};

const KNIGHT_STEPS = [
  [1, 2],
  [2, 1],
  [-1, 2],
  [-2, 1],
  [1, -2],
  [2, -1],
  [-1, -2],
  [-2, -1],
] as const;

class SearchStopped extends Error {}

function stopped(deadlineMs: number) {
  if (performance.now() >= deadlineMs) {
    throw new SearchStopped();
  }
}

function pathClear(board: (Piece | null)[][], fr: number, fc: number, tr: number, tc: number): boolean {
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

function pseudoLegal(
  board: (Piece | null)[][],
  piece: Piece,
  fr: number,
  fc: number,
  tr: number,
  tc: number
): boolean {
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

function attacked(board: (Piece | null)[][], r: number, c: number, byWhite: boolean): boolean {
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

function fideSpecial(
  pos: BotPosition,
  piece: Piece,
  fr: number,
  fc: number,
  tr: number,
  tc: number
): boolean {
  const board = pos.squares;
  const dr = tr - fr;
  const dc = tc - fc;
  if (piece.kind === 'P') {
    const dir = piece.white ? -1 : 1;
    if (pos.epRow < 0 || tr !== pos.epRow || tc !== pos.epCol || dr !== dir || Math.abs(dc) !== 1) {
      return false;
    }
    const victim = board[fr][tc];
    return board[tr][tc] === null && victim !== null && victim.kind === 'P' && victim.white !== piece.white;
  }
  if (piece.kind === 'K' && dr === 0 && Math.abs(dc) === 2) {
    const home = piece.white ? 7 : 0;
    if (fr !== home || fc !== 4) return false;
    const base = piece.white ? 0 : 2;
    const kingSide = dc > 0;
    if (!pos.castle[kingSide ? base : base + 1]) return false;
    const rook = board[home][kingSide ? 7 : 0];
    if (rook === null || rook.kind !== 'R' || rook.white !== piece.white) return false;
    const between = kingSide ? [5, 6] : [1, 2, 3];
    for (const c of between) if (board[home][c] !== null) return false;
    const passing = kingSide ? [4, 5, 6] : [4, 3, 2];
    for (const c of passing) if (attacked(board, home, c, !piece.white)) return false;
    return true;
  }
  return false;
}

function findKing(pos: BotPosition, white: boolean): [number, number] | null {
  for (let r = 0; r <= 7; r++) {
    for (let c = 0; c <= 7; c++) {
      const p = pos.squares[r][c];
      if (p !== null && p.white === white && p.kind === 'K') return [r, c];
    }
  }
  return null;
}

function hasKing(pos: BotPosition, white: boolean): boolean {
  return findKing(pos, white) !== null;
}

function onlyKings(pos: BotPosition): boolean {
  let count = 0;
  for (let r = 0; r <= 7; r++) {
    for (let c = 0; c <= 7; c++) {
      const p = pos.squares[r][c];
      if (p === null) continue;
      count++;
      if (p.kind !== 'K') return false;
    }
  }
  return count === 2;
}

function deadPosition(pos: BotPosition): boolean {
  let knights = 0;
  let bishops = 0;
  let other = 0;
  const parity = new Set<number>();
  for (let r = 0; r <= 7; r++) {
    for (let c = 0; c <= 7; c++) {
      const p = pos.squares[r][c];
      if (p === null) continue;
      if (p.kind === 'K') {
        // ok
      } else if (p.kind === 'N') {
        knights++;
      } else if (p.kind === 'B') {
        bishops++;
        parity.add((r + c) % 2);
      } else {
        other++;
      }
    }
  }
  if (other > 0) return false;
  if (knights === 0 && bishops <= 1) return true;
  if (knights === 1 && bishops === 0) return true;
  return knights === 0 && parity.size === 1;
}

function isSquareAttacked(pos: BotPosition, r: number, c: number, byWhite: boolean): boolean {
  for (let fr = 0; fr <= 7; fr++) {
    for (let fc = 0; fc <= 7; fc++) {
      const piece = pos.squares[fr][fc];
      if (piece !== null && piece.white === byWhite && pseudoLegal(pos.squares, piece, fr, fc, r, c)) {
        return true;
      }
    }
  }
  return false;
}

function apply(pos: BotPosition, move: BotMove): BotPosition {
  const next: (Piece | null)[][] = pos.squares.map((row) => row.slice());
  const piece = next[move.fromRow][move.fromCol];
  const target = next[move.toRow][move.toCol];
  next[move.fromRow][move.fromCol] = null;
  next[move.toRow][move.toCol] =
    piece !== null && piece.kind === 'P' && (move.toRow === 0 || move.toRow === 7)
      ? { white: piece.white, kind: 'Q' }
      : piece;

  if (!pos.fide) {
    return {
      squares: next,
      whiteToMove: !pos.whiteToMove,
      fide: false,
      castle: [false, false, false, false],
      epRow: -1,
      epCol: -1,
    };
  }

  const rights: [boolean, boolean, boolean, boolean] = [...pos.castle];
  let epR = -1;
  let epC = -1;
  if (piece !== null) {
    if (piece.kind === 'P') {
      if (move.toCol !== move.fromCol && target === null) {
        next[move.fromRow][move.toCol] = null;
      }
      if (Math.abs(move.toRow - move.fromRow) === 2) {
        epR = (move.fromRow + move.toRow) / 2;
        epC = move.fromCol;
      }
    }
    if (piece.kind === 'K') {
      const base = piece.white ? 0 : 2;
      rights[base] = false;
      rights[base + 1] = false;
      if (Math.abs(move.toCol - move.fromCol) === 2) {
        const row = move.toRow;
        if (move.toCol === 6) {
          next[row][5] = next[row][7];
          next[row][7] = null;
        } else {
          next[row][3] = next[row][0];
          next[row][0] = null;
        }
      }
    }
  }
  for (const [r, c] of [
    [move.fromRow, move.fromCol],
    [move.toRow, move.toCol],
  ]) {
    if (r === 7 && c === 7) rights[0] = false;
    else if (r === 7 && c === 0) rights[1] = false;
    else if (r === 0 && c === 7) rights[2] = false;
    else if (r === 0 && c === 0) rights[3] = false;
  }

  return {
    squares: next,
    whiteToMove: !pos.whiteToMove,
    fide: true,
    castle: rights,
    epRow: epR,
    epCol: epC,
  };
}

function moves(pos: BotPosition): BotMove[] {
  const out: BotMove[] = [];
  for (let r = 0; r <= 7; r++) {
    for (let c = 0; c <= 7; c++) {
      const piece = pos.squares[r][c];
      if (piece === null || piece.white !== pos.whiteToMove) continue;
      for (let tr = 0; tr <= 7; tr++) {
        for (let tc = 0; tc <= 7; tc++) {
          if (pseudoLegal(pos.squares, piece, r, c, tr, tc)) {
            out.push({ fromRow: r, fromCol: c, toRow: tr, toCol: tc, promotion: 'Q' });
          }
        }
      }
    }
  }
  return out;
}

function fideMoves(pos: BotPosition): BotMove[] {
  const out: BotMove[] = [];
  const white = pos.whiteToMove;
  for (let r = 0; r <= 7; r++) {
    for (let c = 0; c <= 7; c++) {
      const piece = pos.squares[r][c];
      if (piece === null || piece.white !== white) continue;
      for (let tr = 0; tr <= 7; tr++) {
        for (let tc = 0; tc <= 7; tc++) {
          if (!(pseudoLegal(pos.squares, piece, r, c, tr, tc) || fideSpecial(pos, piece, r, c, tr, tc))) {
            continue;
          }
          const move: BotMove = { fromRow: r, fromCol: c, toRow: tr, toCol: tc, promotion: 'Q' };
          const next = apply(pos, move);
          const king = findKing(next, white);
          if (king === null) continue;
          if (!attacked(next.squares, king[0], king[1], !white)) {
            out.push(move);
          }
        }
      }
    }
  }
  return out;
}

function genMoves(pos: BotPosition): BotMove[] {
  return pos.fide ? fideMoves(pos) : moves(pos);
}

function evaluate(pos: BotPosition, botWhite: boolean): number {
  let score = 0;
  for (let r = 0; r <= 7; r++) {
    for (let c = 0; c <= 7; c++) {
      const p = pos.squares[r][c];
      if (p === null) continue;
      const sign = p.white === botWhite ? 1 : -1;
      const material = PIECE_VALUES[p.kind] ?? 0;
      const center = 3.5 - Math.abs(r - 3.5) + (3.5 - Math.abs(c - 3.5));
      let positional = 0;
      switch (p.kind) {
        case 'P': {
          const advance = p.white ? 6 - r : r - 1;
          positional = advance * 7 + Math.trunc(center * 2);
          break;
        }
        case 'N':
          positional = Math.trunc(center * 9);
          break;
        case 'B':
          positional = Math.trunc(center * 6);
          break;
        case 'Q':
          positional = Math.trunc(center * 3);
          break;
        case 'R':
          positional = Math.trunc(center * 2);
          break;
        case 'K':
          positional = -Math.trunc(center * 3);
          break;
      }
      score += sign * (material + positional);
    }
  }
  if (!pos.fide) {
    const king = findKing(pos, botWhite);
    if (king !== null && isSquareAttacked(pos, king[0], king[1], !botWhite)) score -= 1400;
    const enemyKing = findKing(pos, !botWhite);
    if (enemyKing !== null && isSquareAttacked(pos, enemyKing[0], enemyKing[1], botWhite)) score += 1400;
  }
  return score;
}

function movePriority(pos: BotPosition, move: BotMove): number {
  const target = pos.squares[move.toRow][move.toCol];
  const mover = pos.squares[move.fromRow][move.fromCol];
  if (target?.kind === 'K') return 100_000;
  const capture =
    target === null ? 0 : (PIECE_VALUES[target.kind] ?? 0) * 10 - (mover ? PIECE_VALUES[mover.kind] ?? 0 : 0);
  const promotion = mover?.kind === 'P' && (move.toRow === 0 || move.toRow === 7) ? 800 : 0;
  const center = 3 - Math.abs(move.toRow * 2 - 7) + (3 - Math.abs(move.toCol * 2 - 7));
  return capture + promotion + center;
}

function ordered(pos: BotPosition, candidates: BotMove[]): BotMove[] {
  return [...candidates].sort((a, b) => movePriority(pos, b) - movePriority(pos, a));
}

function search(
  pos: BotPosition,
  depth: number,
  alphaIn: number,
  betaIn: number,
  botWhite: boolean,
  deadlineMs: number,
  ply: number
): number {
  stopped(deadlineMs);
  if (pos.fide) {
    if (deadPosition(pos)) return 0;
  } else {
    const ownKing = hasKing(pos, botWhite);
    const enemyKing = hasKing(pos, !botWhite);
    if (!ownKing) return -WIN + ply;
    if (!enemyKing) return WIN - ply;
    if (onlyKings(pos)) return 0;
  }
  if (depth <= 0) return evaluate(pos, botWhite);

  const candidates = ordered(pos, genMoves(pos));
  if (candidates.length === 0) {
    if (!pos.fide) return 0;
    const k = findKing(pos, pos.whiteToMove);
    const checked = k !== null && attacked(pos.squares, k[0], k[1], !pos.whiteToMove);
    if (!checked) return 0;
    return pos.whiteToMove === botWhite ? -WIN + ply : WIN - ply;
  }

  const maximizing = pos.whiteToMove === botWhite;
  let alpha = alphaIn;
  let beta = betaIn;
  if (maximizing) {
    let best = -INF;
    for (const move of candidates) {
      const value = search(apply(pos, move), depth - 1, alpha, beta, botWhite, deadlineMs, ply + 1);
      if (value > best) best = value;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = INF;
    for (const move of candidates) {
      const value = search(apply(pos, move), depth - 1, alpha, beta, botWhite, deadlineMs, ply + 1);
      if (value < best) best = value;
      if (best < beta) beta = best;
      if (beta <= alpha) break;
    }
    return best;
  }
}

function rootSearch(pos: BotPosition, depth: number, botWhite: boolean, deadlineMs: number): BotMove {
  const candidates = ordered(pos, genMoves(pos));
  let alpha = -INF;
  const beta = INF;
  let bestScore = -INF;
  let bestMove = candidates[0];
  for (const move of candidates) {
    stopped(deadlineMs);
    const next = apply(pos, move);
    const score = search(next, depth - 1, alpha, beta, botWhite, deadlineMs, 1);
    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
    if (bestScore > alpha) alpha = bestScore;
  }
  return bestMove;
}

export const BotEngine = {
  chooseMove(start: BotPosition, level: BotLevel, botWhite: boolean, maxSearchMs = 900): BotMove | null {
    if (start.whiteToMove !== botWhite) return null;
    const rootMoves = genMoves(start);
    if (rootMoves.length === 0) return null;

    if (level === BotLevel.EASY) {
      const captures = rootMoves.filter((m) => start.squares[m.toRow][m.toCol] !== null);
      const candidates = captures.length > 0 ? captures : rootMoves;
      return candidates[Math.floor(Math.random() * candidates.length)];
    }

    const fallback = ordered(start, rootMoves)[0];
    const deadlineMs = performance.now() + Math.max(50, maxSearchMs);
    let best = fallback;
    const depths = level === BotLevel.MEDIUM ? [2] : [3, 4];
    for (const depth of depths) {
      try {
        best = rootSearch(start, depth, botWhite, deadlineMs);
      } catch (e) {
        if (e instanceof SearchStopped) break;
        throw e;
      }
    }
    return best;
  },
};

import { describe, expect, it } from 'vitest';
import {
  buildPGN,
  computeHash,
  deadPosition,
  fromFEN,
  generateMoves,
  isLegalMove,
  makeMove,
  parseUci,
  perft,
  startPosition,
  toFEN,
  toSAN,
  unmakeMove,
} from '../rules';

const KIWIPETE = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
const POS3 = '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1';
const POS4 = 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1';

describe('perft (move generation correctness)', () => {
  it('start position', () => {
    const p = startPosition(true);
    expect(perft(p, 1)).toBe(20);
    expect(perft(p, 2)).toBe(400);
    expect(perft(p, 3)).toBe(8902);
  });
  it('kiwipete (castling, ep, pins)', () => {
    const p = fromFEN(KIWIPETE);
    expect(perft(p, 1)).toBe(48);
    expect(perft(p, 2)).toBe(2039);
    expect(perft(p, 3)).toBe(97862);
  });
  it('position 3 (ep + discovered checks)', () => {
    const p = fromFEN(POS3);
    expect(perft(p, 1)).toBe(14);
    expect(perft(p, 2)).toBe(191);
    expect(perft(p, 3)).toBe(2812);
    expect(perft(p, 4)).toBe(43238);
  });
  it('position 4 (promotions)', () => {
    const p = fromFEN(POS4);
    expect(perft(p, 1)).toBe(6);
    expect(perft(p, 2)).toBe(264);
    expect(perft(p, 3)).toBe(9467);
  });
});

describe('make / unmake and hashing', () => {
  it('unmake restores everything and hash stays incremental-correct', () => {
    const p = fromFEN(KIWIPETE);
    const before = JSON.stringify([p.squares, p.castle, p.epRow, p.epCol, p.halfmove, p.h1, p.h2]);
    const walk = (depth: number) => {
      if (depth === 0) return;
      for (const m of generateMoves(p)) {
        const u = makeMove(p, m);
        const [h1, h2] = computeHash(p);
        expect([p.h1, p.h2]).toEqual([h1, h2]);
        walk(depth - 1);
        unmakeMove(p, m, u);
      }
    };
    walk(2);
    expect(JSON.stringify([p.squares, p.castle, p.epRow, p.epCol, p.halfmove, p.h1, p.h2])).toBe(before);
  });
  it('transposition gives the same hash', () => {
    const a = startPosition();
    const b = startPosition();
    for (const u of ['g1f3', 'g8f6', 'b1c3', 'b8c6']) makeMove(a, parseUci(a, u)!);
    for (const u of ['b1c3', 'b8c6', 'g1f3', 'g8f6']) makeMove(b, parseUci(b, u)!);
    expect([a.h1, a.h2]).toEqual([b.h1, b.h2]);
  });
  it('halfmove clock resets on pawn move / capture', () => {
    const p = startPosition();
    makeMove(p, parseUci(p, 'g1f3')!);
    expect(p.halfmove).toBe(1);
    makeMove(p, parseUci(p, 'e7e5')!);
    expect(p.halfmove).toBe(0);
  });
});

describe('rules', () => {
  it('rejects moves that leave the king in check', () => {
    const p = fromFEN('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1');
    expect(isLegalMove(p, 7, 4, 6, 3)).toBe(false); // Kd2 stays on the rook's rank
    expect(isLegalMove(p, 7, 4, 6, 4)).toBe(true); // Kxe2 captures the undefended rook
    expect(isLegalMove(p, 7, 4, 7, 5)).toBe(true); // Kf1 steps off the file
  });
  it('detects dead positions', () => {
    expect(deadPosition(fromFEN('8/8/8/4k3/8/8/8/4K3 w - - 0 1').squares)).toBe(true);
    expect(deadPosition(fromFEN('8/8/8/4k3/8/8/8/3BK3 w - - 0 1').squares)).toBe(true);
    expect(deadPosition(fromFEN('8/8/8/4k3/8/8/4P3/4K3 w - - 0 1').squares)).toBe(false);
  });
  it('arcade mode lets you walk into check', () => {
    const p = fromFEN('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1', false);
    expect(generateMoves(p).some((m) => m.toRow === 6 && m.toCol === 3)).toBe(true);
  });
});

describe('notation', () => {
  it('FEN round trip', () => {
    expect(toFEN(startPosition())).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    expect(toFEN(fromFEN(KIWIPETE))).toBe(KIWIPETE);
  });
  it('SAN with disambiguation, check, mate, castling, promotion', () => {
    const p = fromFEN('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    expect(toSAN(p, parseUci(p, 'e1g1')!)).toBe('O-O');
    expect(toSAN(p, parseUci(p, 'e1c1')!)).toBe('O-O-O');
    const q = fromFEN('4k3/8/8/8/8/8/8/R3K2R w - - 0 1');
    expect(toSAN(q, parseUci(q, 'a1a8')!)).toBe('Ra8+');
    const d = fromFEN('4k3/8/8/8/8/8/K7/R6R w - - 0 1');
    expect(toSAN(d, parseUci(d, 'a1d1')!)).toBe('Rad1');
    const pr = fromFEN('8/P7/8/8/8/8/7k/K7 w - - 0 1');
    expect(toSAN(pr, parseUci(pr, 'a7a8q')!)).toBe('a8=Q');
    const mate = fromFEN('6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1');
    expect(toSAN(mate, parseUci(mate, 'a1a8')!)).toBe('Ra8#');
  });
  it('PGN for a short game', () => {
    const p = startPosition();
    const moves = [];
    for (const u of ['e2e4', 'e7e5', 'g1f3', 'b8c6']) {
      const m = parseUci(p, u)!;
      moves.push(m);
      makeMove(p, m);
    }
    const pgn = buildPGN({ moves, result: '*', fide: true, date: new Date(2026, 0, 2) });
    expect(pgn).toContain('1. e4 e5 2. Nf3 Nc6 *');
    expect(pgn).toContain('[Date "2026.01.02"]');
  });
});

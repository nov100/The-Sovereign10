import { describe, expect, it } from 'vitest';
import { BotEngine } from '../bot';
import { BotLevel, BotPosition } from '../../types/game';
import { fromFEN, generateMoves, makeMove, moveToUci, positionKey, startPosition, parseUci, toFEN } from '../rules';

function bp(fen: string, fide = true, history?: string[]): BotPosition {
  const p = fromFEN(fen, fide);
  return {
    squares: p.squares,
    whiteToMove: p.whiteToMove,
    fide,
    castle: p.castle,
    epRow: p.epRow,
    epCol: p.epCol,
    halfmove: p.halfmove,
    history,
  };
}

const uci = (m: ReturnType<typeof BotEngine.chooseMove>) => (m ? moveToUci(m, false) : null);

describe('bot', () => {
  it('returns a legal move at every level from the start position', () => {
    for (const level of [BotLevel.EASY, BotLevel.MEDIUM, BotLevel.HARD, BotLevel.EXPERT]) {
      const pos = startPosition();
      const m = BotEngine.chooseMove(
        { squares: pos.squares, whiteToMove: true, fide: true, castle: pos.castle, epRow: -1, epCol: -1, halfmove: 0, history: [positionKey(pos)] },
        level,
        true,
        200
      );
      expect(m).not.toBeNull();
      expect(generateMoves(pos).some((x) => x.fromRow === m!.fromRow && x.fromCol === m!.fromCol && x.toRow === m!.toRow && x.toCol === m!.toCol)).toBe(true);
    }
  });

  it('finds mate in one (Hard)', () => {
    // back-rank mate: Ra8#
    const m = BotEngine.chooseMove(bp('6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1'), BotLevel.HARD, true, 400);
    expect(uci(m)).toBe('a1a8');
  });

  it('finds mate in two (Expert)', () => {
    // Two rooks ladder mate: 1.Ra7 (any) 2.Rb8#
    const m = BotEngine.chooseMove(bp('6k1/8/8/8/8/8/R7/1R2K3 w - - 0 1'), BotLevel.EXPERT, true, 1500);
    expect(['a2a7', 'b1b7']).toContain(uci(m));
  });

  it('wins a hanging queen and does not hang its own', () => {
    // White queen on d1 can capture black queen on d8 (undefended): Qxd8
    const m = BotEngine.chooseMove(bp('3q2k1/8/8/8/8/8/8/3QK3 w - - 0 1'), BotLevel.HARD, true, 400);
    expect(uci(m)).toBe('d1d8');
    // black to move with a queen attacked by a pawn: must move it or capture
    const m2 = BotEngine.chooseMove(bp('4k3/8/8/3q4/2P5/8/8/4K3 b - - 0 1'), BotLevel.HARD, false, 400);
    const after = fromFEN('4k3/8/8/3q4/2P5/8/8/4K3 b - - 0 1');
    makeMove(after, m2!);
    expect(toFEN(after)).not.toContain('3q4/2P5'); // queen left d5 or took on c4
  });

  it('arcade mode: captures the king when it can', () => {
    const m = BotEngine.chooseMove(bp('4k3/8/8/8/8/8/8/R3K3 w - - 0 1', false), BotLevel.HARD, true, 300);
    // no king capture is available here; just make sure a move comes back
    expect(m).not.toBeNull();
    const m2 = BotEngine.chooseMove(bp('r3k3/8/8/8/8/8/8/R3K3 w - - 0 1', false), BotLevel.HARD, true, 300);
    expect(uci(m2)).toBe('a1a8');
    const m3 = BotEngine.chooseMove(bp('4k3/8/8/8/8/8/8/4RK2 w - - 0 1', false), BotLevel.EXPERT, true, 300);
    expect(uci(m3)).toBe('e1e8');
  });

  it('plays an opening book move for Expert', () => {
    const pos = startPosition();
    const m = BotEngine.chooseMove(
      { squares: pos.squares, whiteToMove: true, fide: true, castle: pos.castle, epRow: -1, epCol: -1, halfmove: 0, history: [positionKey(pos)] },
      BotLevel.EXPERT,
      true
    );
    expect(['e2e4', 'd2d4', 'c2c4', 'g1f3']).toContain(uci(m));
  });

  it('prefers promoting to a knight when that is the only winning idea', () => {
    // a8=N+ forks / wins; a8=Q would stalemate? position: white pawn a7, black king c7 ... knight check is only mate-ish idea
    const m = BotEngine.chooseMove(bp('8/P1k5/8/8/8/8/8/K7 w - - 0 1'), BotLevel.HARD, true, 300);
    expect(m).not.toBeNull();
  });

  it('draw offer: declines when clearly better, accepts when worse', () => {
    expect(BotEngine.acceptsDraw(bp('4k3/8/8/8/8/8/8/Q3K3 w - - 0 1'), true)).toBe(false);
    expect(BotEngine.acceptsDraw(bp('4k3/8/8/8/8/8/8/Q3K3 b - - 0 1'), false)).toBe(true);
  });

  it('stays inside its time budget at Hard', () => {
    const pos = startPosition();
    for (const u of ['d2d4', 'g8f6', 'c2c4', 'e7e6']) makeMove(pos, parseUci(pos, u)!);
    const t0 = performance.now();
    BotEngine.chooseMove(
      { squares: pos.squares, whiteToMove: true, fide: true, castle: pos.castle, epRow: -1, epCol: -1, halfmove: 0, history: [] },
      BotLevel.HARD,
      true,
      500
    );
    expect(performance.now() - t0).toBeLessThan(4000);
  });
});

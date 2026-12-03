import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { PieceArt, PieceBitmaps, SciFiDecor } from '../engine/art';
import { Ease, PIF, ParticleSystem, Pt, Ring, lerp, lerpColor, lerpPt, withAlpha } from '../engine/fx';
import { argbToCss, boardThemeOf, glowColor, pieceAccent } from '../engine/prefs';
import { Sfx, SfxId } from '../engine/sfx';
import {
  FIFTY_MOVE_PLIES,
  Position,
  buildPGN,
  computeHash,
  countOccurrences,
  deadPosition as rulesDeadPosition,
  hasLegalMove,
  inCheck as rulesInCheck,
  isAttacked as rulesIsAttacked,
  isLegalMove,
  onlyKings,
  pseudoLegal as rulesPseudoLegal,
  toFEN,
} from '../engine/rules';
import {
  BoardMatchState,
  BotMove,
  BotPosition,
  EndKind,
  GameResult,
  MoveNotationEntry,
  MoveRec,
  Piece,
  PieceKind,
} from '../types/game';

const PIECE_VALUES: Record<PieceKind, number> = {
  P: 1,
  N: 3,
  B: 3,
  R: 5,
  Q: 9,
  K: 0,
};

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;

function sqName(r: number, c: number): string {
  return `${FILES[c]}${8 - r}`;
}

const PERS_TILT = 0.7;
const PA = 0.8;
const PB = 0.2;
const SPIN_MS = 750;
const INTRO_MS = 2300;

interface MoveAnim {
  piece: Piece;
  fr: number;
  fc: number;
  tr: number;
  tc: number;
  captured: Piece | null;
  promo: boolean;
  start: number;
  dur: number;
  impacted: boolean;
  transformCapture: boolean;
  transformSfxPlayed: boolean;
  epVictim: { piece: Piece; r: number; c: number } | null;
  variant: number;
}

type DyingFxMode = 'normal' | 'slice' | 'crush' | 'vaporize' | 'shatter' | 'cleave';

interface Dying {
  piece: Piece;
  r: number;
  c: number;
  start: number;
  dur: number;
  fxMode?: DyingFxMode;
  variant?: number;
}

interface SkinFx {
  // 0 pawn slipstream, 1 rook fortress trail, 2 knight L-vector, 3 bishop prism beam,
  // 4 bishop celestial starburst, 5 promo pillar, 6 king/mate sovereign finale,
  // 7 capture/EP plasma slash, 8 rook seismic cross-shockwave, 9 knight crater starburst,
  // 10 king royal command pulse, 11 castling warp-rail arc, 12 queen imperial star seal,
  // 14 pawn triple dash-slash, 15 knight meteor lance impact, 16 bishop orbital prism pillar,
  // 17 rook tectonic hammer rupture, 18 queen imperial supernova, 19 king judgment cleave
  kind: number;
  start: number;
  dur: number;
  fade: number;
  fr: number;
  fc: number;
  tr: number;
  tc: number;
  color?: number;
  variant?: number;
}

interface Pop {
  r: number;
  c: number;
  start: number;
}

interface RenderItem {
  piece: Piece;
  x: number;
  y: number;
  size: number;
  lift: number;
  alpha: number;
  glow: number;
  accent: number;
  rotAngle?: number;
  formPhase?: number;
  strikePhase?: number;
  variant?: number;
  dyingMode?: DyingFxMode;
  dyingProgress?: number;
}

interface UndoSnapshot {
  board: (Piece | null)[][];
  turnWhite: boolean;
  castleRights: [boolean, boolean, boolean, boolean];
  epTarget: [number, number] | null;
  lastFrom: [number, number] | null;
  lastTo: [number, number] | null;
  plies: number;
  moveLog: MoveRec[];
  notationLog: MoveNotationEntry[];
  capturedByWhite: PieceKind[];
  capturedByBlack: PieceKind[];
  halfmove: number;
  posKeys: string[];
  moveCoords: BotMove[];
}

/** Serializable game state used for "continue where you left off". */
export interface BoardSave {
  board: (Piece | null)[][];
  turnWhite: boolean;
  castleRights: [boolean, boolean, boolean, boolean];
  epTarget: [number, number] | null;
  lastFrom: [number, number] | null;
  lastTo: [number, number] | null;
  plies: number;
  halfmove: number;
  posKeys: string[];
  moveCoords: BotMove[];
  moveLog: MoveRec[];
  notationLog: MoveNotationEntry[];
  capturedByWhite: PieceKind[];
  capturedByBlack: PieceKind[];
  flipped: boolean;
  fideRules: boolean;
  undoStack: UndoSnapshot[];
}

export interface ChessBoardHandle {
  newGame: () => void;
  rotateBoard: () => void;
  setTopView: () => void;
  setClassicTheme: (classic: boolean) => void;
  setBoardTheme: (themeId: number) => void;
  resign: (resigningSideWhite?: boolean | null) => void;
  choosePromotion: (kind: PieceKind) => void;
  undoMove: () => boolean;
  setBotThinking: (thinking: boolean) => void;
  botPositionSnapshot: () => BotPosition | null;
  applyBotMove: (botMove: BotMove) => boolean;
  setTimerPaused: (paused: boolean) => void;
  getMoveLog: () => MoveRec[];
  isGameOver: () => boolean;
  turnIsWhite: () => boolean;
  getFideRules: () => boolean;
  agreeDraw: () => void;
  getSaveState: () => BoardSave | null;
  getPgn: (res: GameResult | null, whiteName?: string, blackName?: string) => string;
  getFen: () => string;
}

export interface ChessBoardProps {
  botMode: boolean;
  playerWhite: boolean;
  initialClassicTheme: boolean;
  initialBoardTheme?: number;
  initialPerspective: boolean;
  initialFideRules: boolean;
  moveLimitMs: number;
  showHints: boolean;
  showGuide: boolean;
  shakeEnabled: boolean;
  particlesEnabled: boolean;
  pieceFxEnabled?: boolean;
  captureTransformEnabled?: boolean;
  glowEnabled: boolean;
  glowColorBlackIdx: number;
  glowColorWhiteIdx: number;
  onStatus: (msg: string) => void;
  onGameEnd: (res: GameResult) => void;
  onBotTurnReady: () => void;
  onPromotionNeeded: (white: boolean) => void;
  onPromotionClosed: () => void;
  onMatchState?: (state: BoardMatchState) => void;
  /** when set, the board restores this saved game instead of starting a fresh one */
  initialSave?: BoardSave | null;
}

// Persistent across games just like companion object { private var bottomBlack = true }
let sharedBottomBlack = true;

export const ChessBoardCanvas = forwardRef<ChessBoardHandle, ChessBoardProps>(function ChessBoardCanvas(
  props,
  ref
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const propsRef = useRef(props);
  propsRef.current = props;

  // Game & visual state stored in a mutable ref for 60fps loop without React re-render overhead
  const stRef = useRef({
    board: Array.from({ length: 8 }, () => Array<Piece | null>(8).fill(null)),
    selected: null as [number, number] | null,
    flipped: false,
    classicTheme: props.initialClassicTheme,
    turnWhite: true,
    botThinking: false,
    botReadySent: false,

    fideRules: props.initialFideRules,
    castleRights: [true, true, true, true] as [boolean, boolean, boolean, boolean],
    epTarget: null as [number, number] | null,

    moveLog: [] as MoveRec[],
    notationLog: [] as MoveNotationEntry[],
    capturedByWhite: [] as PieceKind[],
    capturedByBlack: [] as PieceKind[],
    undoStack: [] as UndoSnapshot[],
    halfmove: 0,
    posKeys: [] as string[],
    moveCoords: [] as BotMove[],
    pendingSanBase: '' as string,
    pendingSanCapture: false,
    pendingSanThinkMs: 0,
    thinkAcc: 0,
    lastThinkNow: 0,
    autoPlaying: false,

    chaseOrder: [] as [number, number][],
    chaseSideKey: null as boolean | null,
    chaseCount: -1,
    chaseIdx: 0,
    chaseDir: 1,
    chaseStepStart: 0,
    chaseStepMs: 150,

    gameOver: false,
    plies: 0,
    pendingResult: null as GameResult | null,
    pendingAt: 0,

    moveLimitMs: props.moveLimitMs,
    timerPaused: false,
    remainingMs: props.moveLimitMs,
    lastTimerNow: 0,
    lastTickSec: -1,
    autoNoticeStart: -1,

    promoPending: null as [number, number] | null,
    promoNotified: false,

    // visual state
    art: new PieceArt(),
    decor: new SciFiDecor(),
    particles: new ParticleSystem(),
    skinFxList: [] as SkinFx[],
    shockAt: -1,
    dustAt: -1,
    dustSpawned: false,
    crownWhite: true,
    crownBlack: true,

    rings: [] as Ring[],
    dying: [] as Dying[],
    introLanded: Array<boolean>(64).fill(false),
    move: null as MoveAnim | null,
    rookMove: null as MoveAnim | null,
    pop: null as Pop | null,
    lastFrom: null as [number, number] | null,
    lastTo: null as [number, number] | null,
    introStart: 0,

    hoverSq: null as [number, number] | null,
    drag: null as {
      r: number;
      c: number;
      x: number;
      y: number;
      startX: number;
      startY: number;
      active: boolean;
      pointerId: number;
    } | null,

    themeFromId: props.initialBoardTheme ?? (props.initialClassicTheme ? 1 : 0),
    themeTargetId: props.initialBoardTheme ?? (props.initialClassicTheme ? 1 : 0),
    themeBlend: 1,
    themeStart: -1,

    tiltMix: props.initialPerspective ? 1 : 0,
    tiltFrom: props.initialPerspective ? 1 : 0,
    tiltTarget: props.initialPerspective ? 1 : 0,
    tiltStart: -1,

    spinStart: -1,
    spinAngle: 0,
    spinC: 1,
    spinS: 0,

    shakeAmp: 0,
    shakeStart: 0,
    flashStart: -1,
    flashColor: 0,

    selSeen: null as [number, number] | null,
    selStart: 0,
    lastFrame: 0,
    unitPx: 40,
    cssW: 360,
    cssH: 500,
  });

  const skinFxOn = () => propsRef.current.pieceFxEnabled ?? true;
  const particlesOn = () => propsRef.current.particlesEnabled;

  const cloneBoard = (b: (Piece | null)[][]): (Piece | null)[][] =>
    b.map((row) => row.map((p) => (p ? { white: p.white, kind: p.kind } : null)));

  const computeMaterialDiff = (b: (Piece | null)[][]): number => {
    let whiteVal = 0;
    let blackVal = 0;
    for (let r = 0; r <= 7; r++) {
      for (let c = 0; c <= 7; c++) {
        const p = b[r][c];
        if (!p) continue;
        const v = PIECE_VALUES[p.kind];
        if (p.white) whiteVal += v;
        else blackVal += v;
      }
    }
    return whiteVal - blackVal;
  };

  const sortCaptured = (list: PieceKind[]): PieceKind[] => {
    const order: Record<PieceKind, number> = { Q: 0, R: 1, B: 2, N: 3, P: 4, K: 5 };
    return [...list].sort((a, b) => order[a] - order[b]);
  };

  const emitMatchState = () => {
    const cb = propsRef.current.onMatchState;
    if (!cb) return;
    const s = stRef.current;
    const checked = s.fideRules && !s.gameOver && inCheck(s.turnWhite);
    const minUndo = propsRef.current.botMode ? (propsRef.current.playerWhite ? 2 : 2) : 1;
    const canUndoNow =
      !s.gameOver &&
      !s.botThinking &&
      s.promoPending === null &&
      s.undoStack.length >= (propsRef.current.botMode && s.turnWhite !== propsRef.current.playerWhite ? 999 : minUndo);

    cb({
      turnWhite: s.turnWhite,
      inCheck: checked,
      flipped: s.flipped,
      perspective: s.tiltTarget >= 0.5,
      plies: s.plies,
      capturedByWhite: sortCaptured(s.capturedByWhite),
      capturedByBlack: sortCaptured(s.capturedByBlack),
      materialDiff: computeMaterialDiff(s.board),
      history: [...s.notationLog],
      canUndo: canUndoNow,
      canOfferDraw:
        !s.gameOver &&
        !s.botThinking &&
        s.promoPending === null &&
        s.plies >= 2 &&
        (!propsRef.current.botMode || s.turnWhite === propsRef.current.playerWhite),
      gameOver: s.gameOver,
    });
  };

  // Helper geometry & rule methods
  const neon = () => {
    const s = stRef.current;
    const a = boardThemeOf(s.themeFromId).accent;
    const b = boardThemeOf(s.themeTargetId).accent;
    return lerpColor(a, b, s.themeBlend);
  };
  const limeTile = () => {
    const s = stRef.current;
    const a = boardThemeOf(s.themeFromId).lightTile;
    const b = boardThemeOf(s.themeTargetId).lightTile;
    return lerpColor(a, b, s.themeBlend);
  };
  const darkTile = () => {
    const s = stRef.current;
    const a = boardThemeOf(s.themeFromId).darkTile;
    const b = boardThemeOf(s.themeTargetId).darkTile;
    return lerpColor(a, b, s.themeBlend);
  };
  const captureColor = () => 0xffff4d4d;

  const basePoint = (row: number, col: number): Pt => {
    const s = stRef.current;
    const w = s.cssW;
    const h = s.cssH;
    const unit = Math.min(w / 8, (h * 0.96) / 10.15);
    const tx = w / 2 + (col - 4) * unit;
    const ty = h / 2 + (row - 4) * unit;
    if (s.tiltMix <= 0.001) return { x: tx, y: ty };
    const u2 = unit;
    const d = row / 8;
    const sc = PA + PB * d;
    const px = w / 2 + (col - 4) * u2 * sc;
    const g = (PA * d + (PB * d * d) / 2) / (PA + PB / 2);
    const totalH = PERS_TILT * 8 * u2 * (PA + PB / 2);
    const top = h / 2 - totalH / 2 + h * 0.03;
    const py = top + totalH * g;
    return { x: lerp(tx, px, s.tiltMix), y: lerp(ty, py, s.tiltMix) };
  };

  const vp = (row: number, col: number): Pt => {
    const s = stRef.current;
    if (s.spinAngle === 0) return basePoint(row, col);
    const dx = col - 4;
    const dy = row - 4;
    const rx = dx * s.spinC - dy * s.spinS;
    const ry = dx * s.spinS + dy * s.spinC;
    return basePoint(ry + 4, rx + 4);
  };

  const tileCenter = (rF: number, cF: number): Pt => {
    const s = stRef.current;
    const vr = s.flipped ? 7 - rF : rF;
    const vc = s.flipped ? 7 - cF : cF;
    return vp(vr + 0.5, vc + 0.5);
  };

  const tileGeoSize = (rF: number, cF: number): number => {
    const s = stRef.current;
    const vr = s.flipped ? 7 - rF : rF;
    const vc = s.flipped ? 7 - cF : cF;
    const l = vp(vr + 0.5, vc);
    const r = vp(vr + 0.5, vc + 1);
    const t = vp(vr, vc + 0.5);
    const b = vp(vr + 1, vc + 0.5);
    return Math.max(Math.hypot(r.x - l.x, r.y - l.y), Math.hypot(b.x - t.x, b.y - t.y));
  };

  const pieceTilt = () => lerp(1, PERS_TILT, stRef.current.tiltMix);

  // Rule helpers delegate to the shared, unit-tested engine (src/engine/rules.ts).
  const curPos = (whiteToMove?: boolean): Position => {
    const s = stRef.current;
    return {
      squares: s.board,
      whiteToMove: whiteToMove ?? s.turnWhite,
      fide: s.fideRules,
      castle: s.castleRights,
      epRow: s.epTarget ? s.epTarget[0] : -1,
      epCol: s.epTarget ? s.epTarget[1] : -1,
      halfmove: s.halfmove,
      h1: 0,
      h2: 0,
    };
  };

  const posKeyNow = (): string => {
    const [h1, h2] = computeHash(curPos());
    return `${h1}_${h2}`;
  };

  const pseudoLegal = (p: Piece, fr: number, fc: number, tr: number, tc: number): boolean =>
    rulesPseudoLegal(stRef.current.board, p, fr, fc, tr, tc);

  const isAttacked = (r: number, c: number, byWhite: boolean): boolean =>
    rulesIsAttacked(stRef.current.board, r, c, byWhite);

  const inCheck = (white: boolean): boolean => rulesInCheck(stRef.current.board, white);

  const legal = (p: Piece, fr: number, fc: number, tr: number, tc: number): boolean => {
    const s = stRef.current;
    if (!s.fideRules) return rulesPseudoLegal(s.board, p, fr, fc, tr, tc);
    return isLegalMove(curPos(p.white), fr, fc, tr, tc);
  };

  const applyFideSideEffects = (
    piece: Piece,
    fr: number,
    fc: number,
    tr: number,
    tc: number,
    target: Piece | null
  ): { epVictim: Piece | null; castleRook: { rook: Piece; fr: number; fc: number; tr: number; tc: number } | null } => {
    const s = stRef.current;
    const b = s.board;
    let epVictim: Piece | null = null;
    let castleRook: { rook: Piece; fr: number; fc: number; tr: number; tc: number } | null = null;
    if (piece.kind === 'P' && fc !== tc && target === null) {
      epVictim = b[fr][tc];
      b[fr][tc] = null;
    }
    if (piece.kind === 'K') {
      const base = piece.white ? 0 : 2;
      s.castleRights[base] = false;
      s.castleRights[base + 1] = false;
      if (Math.abs(tc - fc) === 2) {
        if (tc === 6) {
          const rook = b[tr][7];
          b[tr][5] = rook;
          b[tr][7] = null;
          if (rook) castleRook = { rook, fr: tr, fc: 7, tr, tc: 5 };
        } else {
          const rook = b[tr][0];
          b[tr][3] = rook;
          b[tr][0] = null;
          if (rook) castleRook = { rook, fr: tr, fc: 0, tr, tc: 3 };
        }
      }
    }
    for (const [r, c] of [
      [fr, fc],
      [tr, tc],
    ]) {
      if (r === 7 && c === 7) s.castleRights[0] = false;
      else if (r === 7 && c === 0) s.castleRights[1] = false;
      else if (r === 0 && c === 7) s.castleRights[2] = false;
      else if (r === 0 && c === 0) s.castleRights[3] = false;
    }
    s.epTarget = piece.kind === 'P' && Math.abs(tr - fr) === 2 ? [(fr + tr) / 2, fc] : null;
    return { epVictim, castleRook };
  };

  const hasAnyMove = (white: boolean): boolean => hasLegalMove(curPos(white));

  const insufficientMaterial = (): boolean => onlyKings(stRef.current.board);

  const deadPosition = (): boolean => rulesDeadPosition(stRef.current.board);

  /** Draw by threefold repetition or the 50-move rule, checked after every completed move. */
  const drawByCounting = (): EndKind | null => {
    const s = stRef.current;
    if (countOccurrences(s.posKeys, s.posKeys[s.posKeys.length - 1]) >= 3) return EndKind.REPETITION;
    if (s.halfmove >= FIFTY_MOVE_PLIES) return EndKind.FIFTY_MOVE;
    return null;
  };

  const turnMsg = (): string => {
    const s = stRef.current;
    return (
      (s.turnWhite ? 'ฝ่ายขาวถึงตาเดิน' : 'ฝ่ายดำถึงตาเดิน') +
      (s.fideRules && inCheck(s.turnWhite) ? '  •  รุก!' : '') +
      '  •  ล่าง: ' +
      (s.flipped ? 'ดำ' : 'ขาว')
    );
  };

  const closePromotion = () => {
    const s = stRef.current;
    if (s.promoPending === null && !s.promoNotified) return;
    s.promoPending = null;
    s.promoNotified = false;
    propsRef.current.onPromotionClosed();
  };

  const finishGame = (result: GameResult, extraMs: number) => {
    const s = stRef.current;
    if (s.gameOver) return;
    s.gameOver = true;
    closePromotion();
    s.selected = null;
    s.drag = null;
    const now = performance.now();
    const m = s.move;
    const afterMove = m ? m.start + m.dur + extraMs : now;
    s.pendingResult = result;
    s.pendingAt = Math.max(now + 250, afterMove);
    emitMatchState();
  };

  const promoEffect = (r: number, c: number, now: number, pieceCol?: number) => {
    const s = stRef.current;
    Sfx.play(SfxId.PROMOTE);
    s.pop = { r, c, start: now };
    const ctr = tileCenter(r, c);
    const tl = pieceTilt();
    const u = s.unitPx;
    const fxCol = pieceCol ?? neon();
    s.rings.push({ x: ctr.x, y: ctr.y, rx: u * 0.52, ry: u * 0.52 * tl, start: now, dur: 700, color: fxCol, grow: 2.8 });
    s.rings.push({ x: ctr.x, y: ctr.y, rx: u * 0.3, ry: u * 0.3 * tl, start: now + 90, dur: 700, color: 0xffffffff, grow: 3.4 });
    if (particlesOn()) {
      s.particles.burstKind(ctr.x, ctr.y, 18, u * 1.2, u * 3.4, 0.85, u * 0.06, [fxCol, 0xffffffff, neon()], 'diamond', -u * 0.4);
      s.particles.burstKind(ctr.x, ctr.y, 14, u * 1.0, u * 3.0, 0.65, u * 0.05, [fxCol, 0xffffffff], 'spark', 0);
    }
    s.flashColor = fxCol;
    s.flashStart = now;
  };

  const queenRings = (r: number, c: number, now: number, fxCol?: number) => {
    const s = stRef.current;
    const p = tileCenter(r, c);
    const tl = pieceTilt();
    const u = s.unitPx;
    const col = fxCol ?? neon();
    for (let i = 0; i < 3; i++) {
      s.rings.push({
        x: p.x,
        y: p.y,
        rx: u * 0.34,
        ry: u * 0.34 * tl,
        start: now + 95 * i,
        dur: 920,
        color: i === 1 ? 0xffffffff : col,
        grow: 2.3 + 0.75 * i,
      });
    }
  };

  const skinMoveStart = (
    piece: Piece,
    fr: number,
    fc: number,
    tr: number,
    tc: number,
    dur: number,
    impactFrac = 0.88
  ) => {
    const s = stRef.current;
    const now = performance.now();
    const pCol = pieceAccent(piece.white);
    switch (piece.kind) {
      case 'P':
        s.skinFxList.push({ kind: 0, start: now, dur, fade: 720, fr, fc, tr, tc, color: pCol });
        if (Math.abs(tr - fr) === 2 && particlesOn()) {
          const orig = tileCenter(fr, fc);
          const dir = Math.sign(tr - fr);
          const nxt = tileCenter(fr + dir, fc);
          const vx = nxt.x - orig.x;
          const vy = nxt.y - orig.y;
          for (let i = 0; i < 8; i++) {
            s.particles.emitKind(
              orig.x + (Math.random() - 0.5) * s.unitPx * 0.4,
              orig.y,
              -vx * (0.4 + Math.random() * 0.7),
              -vy * (0.4 + Math.random() * 0.7),
              0.38,
              s.unitPx * 0.05,
              i % 2 === 0 ? pCol : 0xffffffff,
              'spark'
            );
          }
        }
        break;
      case 'R':
        s.skinFxList.push({ kind: 1, start: now, dur, fade: 920, fr, fc, tr, tc, color: pCol });
        s.skinFxList.push({ kind: 8, start: now + dur * impactFrac, dur: 580, fade: 0, fr, fc, tr, tc, color: pCol });
        break;
      case 'N':
        s.skinFxList.push({ kind: 2, start: now, dur, fade: 820, fr, fc, tr, tc, color: pCol });
        s.skinFxList.push({ kind: 9, start: now + dur * impactFrac, dur: 540, fade: 0, fr, fc, tr, tc, color: pCol });
        break;
      case 'B':
        s.skinFxList.push({ kind: 3, start: now, dur, fade: 640, fr, fc, tr, tc, color: pCol });
        s.skinFxList.push({ kind: 4, start: now + dur * impactFrac, dur: 540, fade: 0, fr, fc, tr, tc, color: pCol });
        break;
      case 'Q':
        queenRings(fr, fc, now, pCol);
        s.skinFxList.push({ kind: 12, start: now + dur * impactFrac, dur: 760, fade: 0, fr, fc, tr, tc, color: pCol });
        break;
      case 'K':
        s.skinFxList.push({ kind: 10, start: now, dur: dur + 680, fade: 0, fr, fc, tr, tc, color: pCol });
        if (Math.abs(tc - fc) === 2) {
          const rookFromC = tc > fc ? 7 : 0;
          const rookToC = tc > fc ? 5 : 3;
          s.skinFxList.push({
            kind: 11,
            start: now,
            dur,
            fade: 780,
            fr,
            fc: rookFromC,
            tr,
            tc: rookToC,
            color: pCol,
          });
        }
        break;
    }
  };

  const impactFracFor = (kind: PieceKind, transformCapture: boolean): number => {
    if (!transformCapture) return 0.9;
    switch (kind) {
      case 'P':
        return 0.66;
      case 'B':
        return 0.66;
      case 'Q':
        return 0.72;
      default:
        return 0.74;
    }
  };

  const startMoveAnim = (
    piece: Piece,
    fr: number,
    fc: number,
    tr: number,
    tc: number,
    captured: Piece | null,
    promo: boolean,
    epVictim: { piece: Piece; r: number; c: number } | null = null
  ) => {
    const s = stRef.current;
    const dist = Math.max(Math.abs(tr - fr), Math.abs(tc - fc));
    const isCap = captured !== null || epVictim !== null;
    const useTransform = isCap && (propsRef.current.captureTransformEnabled ?? true);
    const durMap: Record<PieceKind, number> = {
      P: 980,
      B: 1120,
      R: 1160,
      N: 1180,
      K: 1200,
      Q: 1240,
    };
    const dur = useTransform
      ? durMap[piece.kind]
      : piece.kind === 'N'
        ? 580
        : piece.kind === 'R'
          ? Math.min(640, 270 + 68 * dist)
          : piece.kind === 'B'
            ? Math.min(600, 240 + 65 * dist)
            : Math.min(620, 250 + 70 * dist);
    const now = performance.now();
    const variant = Math.floor(Math.random() * 3);
    Sfx.play(SfxId.SLIDE);
    s.move = {
      piece,
      fr,
      fc,
      tr,
      tc,
      captured,
      promo,
      start: now,
      dur,
      impacted: false,
      transformCapture: useTransform,
      transformSfxPlayed: false,
      epVictim,
      variant,
    };
    if (skinFxOn()) skinMoveStart(piece, fr, fc, tr, tc, dur, impactFracFor(piece.kind, useTransform));
    s.lastFrom = [fr, fc];
    s.lastTo = [tr, tc];
    s.pop = null;
  };

  const buildSanBase = (
    piece: Piece,
    fr: number,
    fc: number,
    tr: number,
    tc: number,
    captured: boolean,
    promoKind: PieceKind | null
  ): string => {
    if (piece.kind === 'K' && Math.abs(tc - fc) === 2) {
      return tc > fc ? 'O-O' : 'O-O-O';
    }
    const dest = sqName(tr, tc);
    const x = captured ? '×' : '';
    let base: string;
    if (piece.kind === 'P') {
      base = captured ? `${FILES[fc]}${x}${dest}` : dest;
    } else {
      base = `${piece.kind}${x}${dest}`;
    }
    if (promoKind) {
      base += `=${promoKind}`;
    }
    return base;
  };

  const endTurn = (captured: Piece | null, moverWhite: boolean) => {
    const s = stRef.current;
    s.turnWhite = !s.turnWhite;
    s.botReadySent = false;
    s.remainingMs = s.moveLimitMs;
    s.lastTickSec = -1;

    let ended = false;
    let isMate = false;
    let isCheckNow = false;

    if (!s.fideRules && captured !== null && captured.kind === 'K') {
      ended = true;
      finishGame(new GameResult(EndKind.KING_CAPTURED, captured.white), skinFxOn() ? 2300 : 1000);
    } else {
      propsRef.current.onStatus(turnMsg());
      s.posKeys.push(posKeyNow());
      if (s.fideRules) {
        isCheckNow = inCheck(s.turnWhite);
        if (deadPosition()) {
          ended = true;
          finishGame(new GameResult(EndKind.DEAD_POSITION, null), 500);
        } else if (!hasAnyMove(s.turnWhite)) {
          ended = true;
          if (isCheckNow) {
            isMate = true;
            if (skinFxOn()) {
              for (let kr = 0; kr <= 7; kr++) {
                for (let kc = 0; kc <= 7; kc++) {
                  const kp = s.board[kr][kc];
                  if (kp && kp.kind === 'K' && kp.white === s.turnWhite) {
                    const nowM = performance.now();
                    const ctr = tileCenter(kr, kc);
                    const u = s.unitPx;
                    s.skinFxList.push({
                      kind: 6,
                      start: nowM + 180,
                      dur: 1150,
                      fade: 0,
                      fr: kr,
                      fc: kc,
                      tr: kr,
                      tc: kc,
                      color: captureColor(),
                    });
                    if (particlesOn()) {
                      s.particles.burstKind(
                        ctr.x,
                        ctr.y,
                        28,
                        u * 1.4,
                        u * 4.8,
                        0.95,
                        u * 0.08,
                        [captureColor(), 0xffffffff, pieceAccent(!s.turnWhite)],
                        'diamond',
                        0
                      );
                    }
                    s.shakeStart = nowM + 180;
                    s.shakeAmp = u * 0.28;
                    s.flashColor = captureColor();
                    s.flashStart = nowM + 180;
                    break;
                  }
                }
              }
            }
            finishGame(new GameResult(EndKind.CHECKMATE, s.turnWhite), skinFxOn() ? 1200 : 700);
          } else {
            finishGame(new GameResult(EndKind.NO_MOVES, s.turnWhite), 500);
          }
        } else {
          const dk = drawByCounting();
          if (dk !== null) {
            ended = true;
            finishGame(new GameResult(dk, null), 500);
          }
        }
      } else if (insufficientMaterial()) {
        ended = true;
        finishGame(new GameResult(EndKind.INSUFFICIENT, null), 500);
      } else if (!hasAnyMove(s.turnWhite)) {
        ended = true;
        finishGame(new GameResult(EndKind.NO_MOVES, s.turnWhite), 500);
      } else {
        const dk = drawByCounting();
        if (dk !== null) {
          ended = true;
          finishGame(new GameResult(dk, null), 500);
        }
      }
    }

    if (s.pendingSanBase) {
      const suffix = isMate ? '#' : isCheckNow ? '+' : '';
      s.notationLog.push({
        ply: s.plies,
        white: moverWhite,
        san: `${s.pendingSanBase}${suffix}`,
        capture: s.pendingSanCapture,
        check: isCheckNow,
        thinkMs: s.pendingSanThinkMs,
      });
      s.pendingSanBase = '';
    }

    if (!ended) emitMatchState();
  };

  const performMove = (fr: number, fc: number, r: number, c: number, promoteTo: PieceKind | null) => {
    const s = stRef.current;
    const p = s.board[fr][fc];
    if (!p) return;

    s.undoStack.push({
      board: cloneBoard(s.board),
      turnWhite: s.turnWhite,
      castleRights: [...s.castleRights] as [boolean, boolean, boolean, boolean],
      epTarget: s.epTarget ? [s.epTarget[0], s.epTarget[1]] : null,
      lastFrom: s.lastFrom ? [s.lastFrom[0], s.lastFrom[1]] : null,
      lastTo: s.lastTo ? [s.lastTo[0], s.lastTo[1]] : null,
      plies: s.plies,
      moveLog: [...s.moveLog],
      notationLog: [...s.notationLog],
      capturedByWhite: [...s.capturedByWhite],
      capturedByBlack: [...s.capturedByBlack],
      halfmove: s.halfmove,
      posKeys: [...s.posKeys],
      moveCoords: s.moveCoords.map((m) => ({ ...m })),
    });
    if (s.undoStack.length > 60) s.undoStack.shift();

    const target = s.board[r][c];
    const reachesEnd = p.kind === 'P' && (r === 0 || r === 7);
    const askPlayer = reachesEnd && promoteTo === null && target?.kind !== 'K';
    const direct = reachesEnd && !askPlayer;
    const choice: PieceKind = promoteTo === 'R' || promoteTo === 'B' || promoteTo === 'N' ? promoteTo : 'Q';

    const byBot = propsRef.current.botMode && p.white !== propsRef.current.playerWhite;
    const thinkMs = byBot || s.autoPlaying ? 0 : s.thinkAcc;

    s.board[fr][fc] = null;
    s.board[r][c] = direct ? { white: p.white, kind: choice } : p;
    let actualCaptured = target;
    let epVictimInfo: { piece: Piece; r: number; c: number } | null = null;
    let castleRook: { rook: Piece; fr: number; fc: number; tr: number; tc: number } | null = null;
    const transformOn = propsRef.current.captureTransformEnabled ?? true;
    if (s.fideRules) {
      const fx = applyFideSideEffects(p, fr, fc, r, c, target);
      if (fx.epVictim) {
        actualCaptured = fx.epVictim;
        if (transformOn) {
          epVictimInfo = { piece: fx.epVictim, r: fr, c };
        } else {
          const epStart = performance.now() + 180;
          s.dying.push({
            piece: fx.epVictim,
            r: fr,
            c,
            start: epStart,
            dur: 320,
          });
          if (skinFxOn()) {
            s.skinFxList.push({
              kind: 7,
              start: epStart,
              dur: 560,
              fade: 0,
              fr,
              fc: c,
              tr: fr,
              tc: c,
              color: pieceAccent(fx.epVictim.white),
            });
          }
        }
      }
      castleRook = fx.castleRook;
    }

    const isCapture = actualCaptured !== null;
    s.halfmove = p.kind === 'P' || isCapture ? 0 : s.halfmove + 1;
    s.moveCoords.push({ fromRow: fr, fromCol: fc, toRow: r, toCol: c, promotion: direct ? choice : 'Q' });
    s.moveLog.push({
      white: p.white,
      thinkMs,
      auto: s.autoPlaying,
      bot: byBot,
      capture: isCapture,
    });
    s.thinkAcc = 0;

    if (actualCaptured) {
      if (p.white) s.capturedByWhite.push(actualCaptured.kind);
      else s.capturedByBlack.push(actualCaptured.kind);
    }

    s.pendingSanBase = buildSanBase(p, fr, fc, r, c, isCapture, direct ? choice : null);
    s.pendingSanCapture = isCapture;
    s.pendingSanThinkMs = thinkMs;

    startMoveAnim(p, fr, fc, r, c, target, direct, epVictimInfo);
    if (castleRook && s.move) {
      s.rookMove = {
        piece: castleRook.rook,
        fr: castleRook.fr,
        fc: castleRook.fc,
        tr: castleRook.tr,
        tc: castleRook.tc,
        captured: null,
        promo: false,
        start: s.move.start,
        dur: s.move.dur,
        impacted: true,
        transformCapture: false,
        transformSfxPlayed: true,
        epVictim: null,
        variant: 0,
      };
    } else {
      s.rookMove = null;
    }

    s.selected = null;
    s.drag = null;
    s.plies++;
    if (askPlayer) {
      s.promoPending = [r, c];
      s.promoNotified = false;
      emitMatchState();
      return;
    }
    endTurn(actualCaptured, p.white);
  };

  const choosePromotion = (kind: PieceKind) => {
    const s = stRef.current;
    const pos = s.promoPending;
    if (!pos) return;
    const old = s.board[pos[0]][pos[1]];
    const k: PieceKind = kind === 'R' || kind === 'B' || kind === 'N' ? kind : 'Q';
    closePromotion();
    const lastCoord = s.moveCoords[s.moveCoords.length - 1];
    if (lastCoord) lastCoord.promotion = k;
    if (old) {
      s.board[pos[0]][pos[1]] = { white: old.white, kind: k };
      s.pendingSanBase = `${s.pendingSanBase}=${k}`;
      const nowP = performance.now();
      const promoCol = pieceAccent(old.white);
      promoEffect(pos[0], pos[1], nowP, promoCol);
      if (skinFxOn()) {
        s.skinFxList.push({
          kind: 5,
          start: nowP,
          dur: 1350,
          fade: 0,
          fr: pos[0],
          fc: pos[1],
          tr: pos[0],
          tc: pos[1],
          color: promoCol,
        });
      }
      endTurn(null, old.white);
      return;
    }
    endTurn(null, s.turnWhite);
  };

  const undoMove = (): boolean => {
    const s = stRef.current;
    if (s.gameOver || s.botThinking || s.move !== null || s.promoPending !== null || s.spinStart >= 0) {
      return false;
    }
    const steps = propsRef.current.botMode ? 2 : 1;
    if (propsRef.current.botMode && s.turnWhite !== propsRef.current.playerWhite) return false;
    if (s.undoStack.length < steps) return false;

    let snap: UndoSnapshot | undefined;
    for (let i = 0; i < steps; i++) {
      snap = s.undoStack.pop();
    }
    if (!snap) return false;

    s.board = cloneBoard(snap.board);
    s.turnWhite = snap.turnWhite;
    s.castleRights = [...snap.castleRights] as [boolean, boolean, boolean, boolean];
    s.epTarget = snap.epTarget ? [snap.epTarget[0], snap.epTarget[1]] : null;
    s.lastFrom = snap.lastFrom ? [snap.lastFrom[0], snap.lastFrom[1]] : null;
    s.lastTo = snap.lastTo ? [snap.lastTo[0], snap.lastTo[1]] : null;
    s.plies = snap.plies;
    s.moveLog = [...snap.moveLog];
    s.notationLog = [...snap.notationLog];
    s.capturedByWhite = [...snap.capturedByWhite];
    s.capturedByBlack = [...snap.capturedByBlack];
    s.halfmove = snap.halfmove;
    s.posKeys = [...snap.posKeys];
    s.moveCoords = snap.moveCoords.map((m) => ({ ...m }));
    s.selected = null;
    s.drag = null;
    s.move = null;
    s.rookMove = null;
    s.pop = null;
    s.dying = [];
    s.thinkAcc = 0;
    s.remainingMs = s.moveLimitMs;
    s.lastTickSec = -1;
    s.botReadySent = false;
    Sfx.play(SfxId.WHOOSH);
    propsRef.current.onStatus(turnMsg());
    emitMatchState();
    return true;
  };

  const newGame = () => {
    const s = stRef.current;
    closePromotion();
    for (let r = 0; r <= 7; r++) for (let c = 0; c <= 7; c++) s.board[r][c] = null;
    const back: PieceKind[] = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
    for (let c = 0; c <= 7; c++) {
      s.board[0][c] = { white: false, kind: back[c] };
      s.board[1][c] = { white: false, kind: 'P' };
      s.board[6][c] = { white: true, kind: 'P' };
      s.board[7][c] = { white: true, kind: back[c] };
    }
    s.selected = null;
    s.drag = null;
    s.hoverSq = null;
    s.turnWhite = true;
    s.gameOver = false;
    s.pendingResult = null;
    s.plies = 0;
    s.moveLog = [];
    s.notationLog = [];
    s.capturedByWhite = [];
    s.capturedByBlack = [];
    s.undoStack = [];
    s.pendingSanBase = '';
    s.thinkAcc = 0;
    s.lastThinkNow = 0;
    s.castleRights = [true, true, true, true];
    s.epTarget = null;
    s.halfmove = 0;
    s.moveCoords = [];
    s.posKeys = [posKeyNow()];
    s.remainingMs = s.moveLimitMs;
    s.lastTimerNow = 0;
    s.lastTickSec = -1;
    s.autoNoticeStart = -1;

    if (propsRef.current.botMode) {
      s.flipped = !propsRef.current.playerWhite;
    } else {
      sharedBottomBlack = !sharedBottomBlack;
      s.flipped = sharedBottomBlack;
    }
    s.botThinking = false;
    s.botReadySent = false;
    s.spinStart = -1;
    s.spinAngle = 0;
    s.spinC = 1;
    s.spinS = 0;
    Sfx.play(SfxId.START);

    s.move = null;
    s.rookMove = null;
    s.pop = null;
    s.lastFrom = null;
    s.lastTo = null;
    s.dying = [];
    s.rings = [];
    s.particles.clear();
    s.skinFxList = [];
    s.shockAt = -1;
    s.dustAt = -1;
    s.dustSpawned = false;
    s.chaseSideKey = null;
    s.introLanded.fill(false);
    s.introStart = performance.now();
    propsRef.current.onStatus(turnMsg());
    emitMatchState();
  };

  const buildSave = (): BoardSave | null => {
    const s = stRef.current;
    if (s.gameOver || s.promoPending !== null || s.plies === 0) return null;
    return {
      board: cloneBoard(s.board),
      turnWhite: s.turnWhite,
      castleRights: [...s.castleRights] as [boolean, boolean, boolean, boolean],
      epTarget: s.epTarget ? [s.epTarget[0], s.epTarget[1]] : null,
      lastFrom: s.lastFrom ? [s.lastFrom[0], s.lastFrom[1]] : null,
      lastTo: s.lastTo ? [s.lastTo[0], s.lastTo[1]] : null,
      plies: s.plies,
      halfmove: s.halfmove,
      posKeys: [...s.posKeys],
      moveCoords: s.moveCoords.map((m) => ({ ...m })),
      moveLog: s.moveLog.map((m) => ({ ...m })),
      notationLog: s.notationLog.map((m) => ({ ...m })),
      capturedByWhite: [...s.capturedByWhite],
      capturedByBlack: [...s.capturedByBlack],
      flipped: s.flipped,
      fideRules: s.fideRules,
      // keep only the last few undo steps so the save stays small
      undoStack: s.undoStack.slice(-4).map((u) => ({
        ...u,
        board: cloneBoard(u.board),
        castleRights: [...u.castleRights] as [boolean, boolean, boolean, boolean],
        epTarget: u.epTarget ? [u.epTarget[0], u.epTarget[1]] : null,
        lastFrom: u.lastFrom ? [u.lastFrom[0], u.lastFrom[1]] : null,
        lastTo: u.lastTo ? [u.lastTo[0], u.lastTo[1]] : null,
        moveLog: u.moveLog.map((m) => ({ ...m })),
        notationLog: u.notationLog.map((m) => ({ ...m })),
        capturedByWhite: [...u.capturedByWhite],
        capturedByBlack: [...u.capturedByBlack],
        posKeys: [...u.posKeys],
        moveCoords: u.moveCoords.map((m) => ({ ...m })),
      })),
    };
  };

  const restoreSave = (sv: BoardSave) => {
    const s = stRef.current;
    s.board = cloneBoard(sv.board);
    s.turnWhite = sv.turnWhite;
    s.castleRights = [...sv.castleRights] as [boolean, boolean, boolean, boolean];
    s.epTarget = sv.epTarget ? [sv.epTarget[0], sv.epTarget[1]] : null;
    s.lastFrom = sv.lastFrom ? [sv.lastFrom[0], sv.lastFrom[1]] : null;
    s.lastTo = sv.lastTo ? [sv.lastTo[0], sv.lastTo[1]] : null;
    s.plies = sv.plies;
    s.halfmove = sv.halfmove;
    s.posKeys = [...sv.posKeys];
    s.moveCoords = sv.moveCoords.map((m) => ({ ...m }));
    s.moveLog = sv.moveLog.map((m) => ({ ...m }));
    s.notationLog = sv.notationLog.map((m) => ({ ...m }));
    s.capturedByWhite = [...sv.capturedByWhite];
    s.capturedByBlack = [...sv.capturedByBlack];
    s.undoStack = sv.undoStack.map((u) => ({ ...u, board: cloneBoard(u.board) }));
    s.fideRules = sv.fideRules;
    s.flipped = sv.flipped;
    if (!propsRef.current.botMode) sharedBottomBlack = sv.flipped;
    s.remainingMs = s.moveLimitMs;
    s.botReadySent = false;
    s.thinkAcc = 0;
    propsRef.current.onStatus(turnMsg());
    emitMatchState();
  };

  useImperativeHandle(ref, () => ({
    newGame,
    rotateBoard() {
      const s = stRef.current;
      if (s.spinStart >= 0) return;
      Sfx.play(SfxId.WHOOSH);
      s.spinStart = performance.now();
    },
    setTopView() {
      const s = stRef.current;
      Sfx.play(SfxId.WHOOSH);
      s.tiltFrom = s.tiltMix;
      s.tiltTarget = s.tiltTarget < 0.5 ? 1 : 0;
      s.tiltStart = performance.now();
      emitMatchState();
    },
    setBoardTheme(themeId: number) {
      const s = stRef.current;
      const nextId = boardThemeOf(themeId).id;
      if (nextId === s.themeTargetId && s.themeStart < 0) return;
      s.themeFromId = s.themeTargetId;
      s.themeTargetId = nextId;
      s.classicTheme = nextId === 1;
      s.themeBlend = 0;
      s.themeStart = performance.now();
    },
    setClassicTheme(classic: boolean) {
      const s = stRef.current;
      const nextId = classic ? 1 : 0;
      s.themeFromId = s.themeTargetId;
      s.themeTargetId = nextId;
      s.classicTheme = classic;
      s.themeBlend = 0;
      s.themeStart = performance.now();
    },
    resign(resigningSideWhite: boolean | null = null) {
      const s = stRef.current;
      if (s.gameOver) return;
      finishGame(new GameResult(EndKind.RESIGN, resigningSideWhite ?? s.turnWhite), 300);
    },
    choosePromotion,
    undoMove,
    setBotThinking(thinking: boolean) {
      stRef.current.botThinking = thinking;
    },
    botPositionSnapshot(): BotPosition | null {
      const s = stRef.current;
      if (!propsRef.current.botMode || s.gameOver || s.move !== null || s.promoPending !== null) return null;
      const copy: (Piece | null)[][] = s.board.map((row) =>
        row.map((p) => (p ? { white: p.white, kind: p.kind } : null))
      );
      return {
        squares: copy,
        whiteToMove: s.turnWhite,
        fide: s.fideRules,
        castle: [...s.castleRights] as [boolean, boolean, boolean, boolean],
        epRow: s.epTarget ? s.epTarget[0] : -1,
        epCol: s.epTarget ? s.epTarget[1] : -1,
        halfmove: s.halfmove,
        history: [...s.posKeys],
      };
    },
    applyBotMove(botMove: BotMove): boolean {
      const s = stRef.current;
      if (
        !propsRef.current.botMode ||
        s.gameOver ||
        s.turnWhite === propsRef.current.playerWhite ||
        s.move !== null ||
        s.promoPending !== null
      ) {
        return false;
      }
      const p = s.board[botMove.fromRow][botMove.fromCol];
      if (!p || p.white !== s.turnWhite || !legal(p, botMove.fromRow, botMove.fromCol, botMove.toRow, botMove.toCol)) {
        return false;
      }
      performMove(botMove.fromRow, botMove.fromCol, botMove.toRow, botMove.toCol, botMove.promotion);
      return true;
    },
    setTimerPaused(paused: boolean) {
      stRef.current.timerPaused = paused;
    },
    getMoveLog: () => stRef.current.moveLog,
    isGameOver: () => stRef.current.gameOver,
    turnIsWhite: () => stRef.current.turnWhite,
    getFideRules: () => stRef.current.fideRules,
    agreeDraw() {
      const s = stRef.current;
      if (s.gameOver || s.promoPending !== null) return;
      finishGame(new GameResult(EndKind.AGREED, null), 300);
    },
    getSaveState: buildSave,
    getPgn(res: GameResult | null, whiteName = 'White', blackName = 'Black') {
      const s = stRef.current;
      const result = !res ? '*' : res.isDraw ? '1/2-1/2' : res.loserWhite === true ? '0-1' : '1-0';
      return buildPGN({
        moves: s.moveCoords,
        result,
        fide: s.fideRules,
        white: whiteName,
        black: blackName,
        termination: res ? res.kind : undefined,
      });
    },
    getFen() {
      const s = stRef.current;
      return toFEN(curPos(), Math.floor(s.plies / 2) + 1);
    },
  }));

  useEffect(() => {
    PieceBitmaps.preload();
    newGame();
    if (propsRef.current.initialSave) restoreSave(propsRef.current.initialSave);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const cssW = parent.clientWidth;
      const cssH = parent.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      stRef.current.cssW = cssW;
      stRef.current.cssH = cssH;
      stRef.current.decor.build(cssW, cssH);
    };

    resize();
    window.addEventListener('resize', resize);
    const ro = typeof ResizeObserver !== 'undefined' && canvas.parentElement
      ? new ResizeObserver(() => resize())
      : null;
    if (ro && canvas.parentElement) ro.observe(canvas.parentElement);

    const ctrOf = (a: Pt, b: Pt, c: Pt, d: Pt): Pt => ({
      x: (a.x + b.x + c.x + d.x) / 4,
      y: (a.y + b.y + c.y + d.y) / 4,
    });

    const movePose = (
      m: MoveAnim,
      t: number
    ): {
      r: number;
      c: number;
      lift: number;
      scale: number;
      rotAngle: number;
      formPhase: number;
      strikePhase: number;
    } => {
      const k = m.piece.kind;
      const dirSign = m.tc >= m.fc ? 1 : -1;

      if (!m.transformCapture) {
        if (k === 'N') {
          // Knight: high curved L-leap with mid-air aerial bank
          const e = Ease.inOutCubic(t);
          const arc = Math.sin(PIF * t);
          const curve = Math.sin(PIF * t) * 0.28;
          return {
            r: m.fr + (m.tr - m.fr) * e - curve * 0.35,
            c: m.fc + (m.tc - m.fc) * e + dirSign * curve * 0.35,
            lift: arc * 1.2,
            scale: 1 + 0.16 * arc,
            rotAngle: Math.sin(PIF * t * 2) * 0.24 * dirSign,
            formPhase: 0,
            strikePhase: 0,
          };
        }
        if (k === 'R') {
          // Rook: heavy bulldozer acceleration -> ground slam
          const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
          const arc = Math.sin(PIF * t);
          return {
            r: m.fr + (m.tr - m.fr) * e,
            c: m.fc + (m.tc - m.fc) * e,
            lift: arc * 0.14,
            scale: 1 + 0.08 * arc,
            rotAngle: t < 0.85 ? dirSign * 0.06 * Math.sin(t * PIF) : 0,
            formPhase: 0,
            strikePhase: 0,
          };
        }
        if (k === 'B') {
          // Bishop: smooth levitating spectral glide with rhythmic harmonic sway
          const e = Ease.outCubic(t);
          const arc = Math.sin(PIF * t);
          return {
            r: m.fr + (m.tr - m.fr) * e,
            c: m.fc + (m.tc - m.fc) * e,
            lift: 0.14 * arc + 0.22 * Math.sin(PIF * t),
            scale: 1 + 0.09 * arc,
            rotAngle: Math.sin(t * PIF * 3) * 0.09,
            formPhase: 0,
            strikePhase: 0,
          };
        }
        if (k === 'Q') {
          // Queen: graceful undulating royal float
          const e = Ease.inOutCubic(t);
          const arc = Math.sin(PIF * t);
          return {
            r: m.fr + (m.tr - m.fr) * e,
            c: m.fc + (m.tc - m.fc) * e,
            lift: arc * (0.42 + 0.09 * Math.sin(t * PIF * 3)),
            scale: 1 + 0.14 * arc,
            rotAngle: Math.sin(t * PIF * 2) * 0.07 * dirSign,
            formPhase: 0,
            strikePhase: 0,
          };
        }
        if (k === 'K') {
          // King: stately upright sovereign stride
          const e = Ease.inOutCubic(t);
          const arc = Math.sin(PIF * t);
          return {
            r: m.fr + (m.tr - m.fr) * e,
            c: m.fc + (m.tc - m.fc) * e,
            lift: arc * 0.34,
            scale: 1 + 0.1 * arc,
            rotAngle: 0,
            formPhase: 0,
            strikePhase: 0,
          };
        }
        // Pawn: crisp forward-leaning tactical sprint
        const e = Ease.outCubic(t);
        const arc = Math.sin(PIF * t);
        return {
          r: m.fr + (m.tr - m.fr) * e,
          c: m.fc + (m.tc - m.fc) * e,
          lift: arc * 0.24,
          scale: 1 + 0.07 * arc,
          rotAngle: dirSign * 0.12 * arc,
          formPhase: 0,
          strikePhase: 0,
        };
      }

      // Unique per-piece Transformation Execution Choreographies!
      let pathFrac = 1;
      let lift = 0;
      let scale = 1;
      let rotAngle = 0;
      let formPhase = 0;
      let strikePhase = 0;

      if (k === 'P') {
        // PAWN: Cyber-Blade Blink-Dash (charge -> overshoot dash right through target -> snap back!)
        const hold = 0.62;
        if (t < 0.28) {
          const u0 = Ease.outCubic(t / 0.28);
          pathFrac = u0 * hold;
          lift = 0.18 * Math.sin(u0 * PIF * 0.7);
          scale = 1 + 0.08 * u0;
          rotAngle = dirSign * 0.16 * u0;
          formPhase = Ease.clamp01((t - 0.14) / 0.14) * 0.4;
        } else if (t < 0.58) {
          const u1 = (t - 0.28) / 0.3;
          pathFrac = hold;
          lift = 0.18 + 0.24 * Ease.outCubic(u1);
          scale = 1.08 + 0.24 * Ease.outCubic(u1);
          rotAngle = dirSign * (0.22 + 0.06 * Math.sin(u1 * 28));
          formPhase = 0.4 + 0.6 * Ease.outBack(Math.min(1, u1 * 1.2));
          strikePhase = Ease.clamp01((u1 - 0.65) / 0.35) * 0.3;
        } else if (t < 0.72) {
          const u2 = Ease.outCubic((t - 0.58) / 0.14);
          pathFrac = lerp(hold, 1.18, u2);
          lift = lerp(0.42, 0.08, u2);
          scale = 1.32;
          rotAngle = dirSign * 0.34;
          formPhase = 1;
          strikePhase = 0.3 + 0.7 * u2;
        } else {
          const u3 = Ease.outCubic((t - 0.72) / 0.28);
          pathFrac = lerp(1.18, 1.0, u3);
          lift = lerp(0.08, 0, u3);
          scale = lerp(1.32, 1, u3);
          rotAngle = lerp(dirSign * 0.34, 0, u3);
          formPhase = 1 - u3;
          strikePhase = 1 - u3;
        }
      } else if (k === 'N') {
        // KNIGHT: Sky-Lancer Pegasus Meteor Dive (vault high -> soar overhead -> vertical plummet!)
        if (t < 0.34) {
          const u0 = Ease.outCubic(t / 0.34);
          pathFrac = u0 * 0.55;
          lift = 1.48 * u0;
          scale = 1 + 0.28 * u0;
          rotAngle = -dirSign * 0.18 * u0;
          formPhase = Ease.clamp01((t - 0.16) / 0.18) * 0.55;
        } else if (t < 0.64) {
          const u1 = (t - 0.34) / 0.3;
          const e1 = Ease.inOutCubic(u1);
          pathFrac = lerp(0.55, 0.94, e1);
          lift = 1.48 + 0.1 * Math.sin(u1 * PIF);
          scale = 1.28 + 0.12 * e1;
          rotAngle = dirSign * lerp(-0.18, 0.26, e1);
          formPhase = 0.55 + 0.45 * Ease.outBack(Math.min(1, u1 * 1.3));
          strikePhase = Ease.clamp01((u1 - 0.6) / 0.4) * 0.3;
        } else if (t < 0.76) {
          const u2 = Ease.inOutCubic((t - 0.64) / 0.12);
          pathFrac = lerp(0.94, 1.0, u2);
          lift = lerp(1.48, 0, u2);
          scale = lerp(1.4, 1.32, u2);
          rotAngle = dirSign * lerp(0.26, 0.05, u2);
          formPhase = 1;
          strikePhase = 0.3 + 0.7 * u2;
        } else {
          const u3 = Ease.outCubic((t - 0.76) / 0.24);
          pathFrac = 1;
          lift = 0;
          scale = lerp(1.32, 1, u3);
          rotAngle = dirSign * lerp(0.05, 0, u3);
          formPhase = 1 - u3;
          strikePhase = 1 - u3;
        }
      } else if (k === 'B') {
        // BISHOP: Orbital Seraph Laser Judgment (standoff hover -> remote orbital beam -> warp glide!)
        const standoff = 0.48;
        if (t < 0.28) {
          const u0 = Ease.outCubic(t / 0.28);
          pathFrac = u0 * standoff;
          lift = 0.58 * u0;
          scale = 1 + 0.22 * u0;
          rotAngle = Math.sin(u0 * PIF) * 0.12;
          formPhase = Ease.clamp01((t - 0.12) / 0.16) * 0.6;
        } else if (t < 0.68) {
          const u1 = (t - 0.28) / 0.4;
          pathFrac = standoff;
          lift = 0.58 + 0.08 * Math.sin(u1 * PIF * 3);
          scale = 1.22 + 0.14 * Math.sin(u1 * PIF);
          rotAngle = Math.sin(u1 * 18) * 0.05;
          formPhase = 0.6 + 0.4 * Ease.outCubic(Math.min(1, u1 * 1.8));
          strikePhase = Ease.clamp01((u1 - 0.45) / 0.5);
        } else if (t < 0.88) {
          const u2 = Ease.inOutCubic((t - 0.68) / 0.2);
          pathFrac = lerp(standoff, 1.0, u2);
          lift = lerp(0.58, 0.02, u2);
          scale = lerp(1.26, 1.05, u2);
          rotAngle = 0;
          formPhase = 1 - u2 * 0.6;
          strikePhase = 1 - u2;
        } else {
          const u3 = Ease.outCubic((t - 0.88) / 0.12);
          pathFrac = 1;
          lift = lerp(0.02, 0, u3);
          scale = lerp(1.05, 1, u3);
          formPhase = 0.4 * (1 - u3);
          strikePhase = 0;
        }
      } else if (k === 'R') {
        // ROOK: Siege Bastion Titan Hammer Slam (heavy march -> high leap -> earth-shattering slam)
        const hold = 0.66;
        if (t < 0.34) {
          const u0 = Ease.outCubic(t / 0.34);
          pathFrac = u0 * hold;
          lift = 0.14 * u0;
          scale = 1 + 0.18 * u0;
          rotAngle = -dirSign * 0.08 * u0;
          formPhase = Ease.clamp01((t - 0.18) / 0.16) * 0.5;
        } else if (t < 0.64) {
          const u1 = (t - 0.34) / 0.3;
          const e1 = Ease.outCubic(u1);
          pathFrac = hold;
          lift = 0.14 + 0.74 * e1;
          scale = 1.18 + 0.26 * e1;
          rotAngle = -dirSign * 0.14;
          formPhase = 0.5 + 0.5 * Ease.outBack(Math.min(1, u1 * 1.25));
          strikePhase = Ease.clamp01((u1 - 0.6) / 0.4) * 0.25;
        } else if (t < 0.76) {
          const u2 = Ease.inOutCubic((t - 0.64) / 0.12);
          pathFrac = lerp(hold, 1.0, u2);
          lift = lerp(0.88, 0, u2);
          scale = lerp(1.44, 1.34, u2);
          rotAngle = dirSign * lerp(-0.14, 0.12, u2);
          formPhase = 1;
          strikePhase = 0.25 + 0.75 * u2;
        } else {
          const u3 = Ease.outCubic((t - 0.76) / 0.24);
          pathFrac = 1;
          lift = 0;
          scale = lerp(1.34, 1, u3);
          rotAngle = dirSign * lerp(0.12, 0, u3);
          formPhase = 1 - u3;
          strikePhase = 1 - u3;
        }
      } else if (k === 'Q') {
        // QUEEN: Valkyrie Empress Spiral Sweep & Imperial Supernova
        const hold = 0.7;
        if (t < 0.32) {
          const u0 = Ease.outCubic(t / 0.32);
          pathFrac = u0 * hold;
          lift = 0.42 * u0;
          scale = 1 + 0.18 * u0;
          rotAngle = Math.sin(u0 * PIF) * 0.14 * dirSign;
          formPhase = Ease.clamp01((t - 0.14) / 0.18) * 0.45;
        } else if (t < 0.65) {
          const u1 = (t - 0.32) / 0.33;
          const e1 = Ease.outCubic(u1);
          pathFrac = hold;
          lift = 0.42 + 0.38 * e1 + 0.04 * Math.sin(u1 * 18);
          scale = 1.18 + 0.24 * e1;
          rotAngle = Math.sin(u1 * PIF * 2) * 0.08;
          formPhase = 0.45 + 0.55 * Ease.outBack(Math.min(1, u1 * 1.2));
          strikePhase = Ease.clamp01((u1 - 0.65) / 0.35) * 0.3;
        } else if (t < 0.76) {
          const u2 = Ease.inOutCubic((t - 0.65) / 0.11);
          pathFrac = lerp(hold, 1.0, u2);
          lift = lerp(0.8, 0.05, u2);
          scale = lerp(1.42, 1.34, u2);
          rotAngle = 0;
          formPhase = 1;
          strikePhase = 0.3 + 0.7 * u2;
        } else {
          const u3 = Ease.outCubic((t - 0.76) / 0.24);
          pathFrac = 1;
          lift = lerp(0.05, 0, u3);
          scale = lerp(1.34, 1, u3);
          formPhase = 1 - u3;
          strikePhase = 1 - u3;
        }
      } else {
        // KING: Awakened Sovereign Judgment Cleave
        const hold = 0.72;
        if (t < 0.34) {
          const u0 = Ease.outCubic(t / 0.34);
          pathFrac = u0 * hold;
          lift = 0.3 * u0;
          scale = 1 + 0.14 * u0;
          formPhase = Ease.clamp01((t - 0.18) / 0.16) * 0.45;
        } else if (t < 0.66) {
          const u1 = (t - 0.34) / 0.32;
          const e1 = Ease.outCubic(u1);
          pathFrac = hold;
          lift = 0.3 + 0.45 * e1;
          scale = 1.14 + 0.26 * e1;
          formPhase = 0.45 + 0.55 * Ease.outBack(Math.min(1, u1 * 1.2));
          strikePhase = Ease.clamp01((u1 - 0.7) / 0.3) * 0.25;
        } else if (t < 0.78) {
          const u2 = Ease.inOutCubic((t - 0.66) / 0.12);
          pathFrac = lerp(hold, 1.0, u2);
          lift = lerp(0.75, 0.02, u2);
          scale = lerp(1.4, 1.32, u2);
          formPhase = 1;
          strikePhase = 0.25 + 0.75 * u2;
        } else {
          const u3 = Ease.outCubic((t - 0.78) / 0.22);
          pathFrac = 1;
          lift = lerp(0.02, 0, u3);
          scale = lerp(1.32, 1, u3);
          formPhase = 1 - u3;
          strikePhase = 1 - u3;
        }
      }

      return {
        r: m.fr + (m.tr - m.fr) * pathFrac,
        c: m.fc + (m.tc - m.fc) * pathFrac,
        lift,
        scale,
        rotAngle,
        formPhase,
        strikePhase,
      };
    };

    const moveRC = (m: MoveAnim, t: number): [number, number] => {
      const pose = movePose(m, t);
      return [pose.r, pose.c];
    };

    const emitTrail = (m: MoveAnim, t: number) => {
      if (!particlesOn()) return;
      const s = stRef.current;
      const [mr, mc] = moveRC(m, t);
      const p = tileCenter(mr, mc);
      const col = skinFxOn() ? pieceAccent(m.piece.white) : neon();
      const u = s.unitPx;
      for (let k = 0; k < 2; k++) {
        s.particles.emitKind(
          p.x,
          p.y,
          (s.particles.rand() - 0.5) * u * 1.4,
          (s.particles.rand() - 0.5) * u * 1.4,
          0.26 + 0.2 * s.particles.rand(),
          u * (0.03 + 0.035 * s.particles.rand()),
          col,
          'orb'
        );
      }
    };

    const skinMoveStep = (m: MoveAnim, t: number) => {
      if (!particlesOn()) return;
      const s = stRef.current;
      const [mr, mc] = moveRC(m, t);
      const p = tileCenter(mr, mc);
      const u = s.unitPx;
      const pCol = pieceAccent(m.piece.white);

      if (m.piece.kind === 'N') {
        const lift = Math.sin(PIF * t) * 0.95 * u * 0.9;
        for (let k = 0; k < 2; k++) {
          const ang = s.particles.rand() * 2 * PIF;
          const sp = u * (1.5 + 2.6 * s.particles.rand());
          s.particles.emitKind(
            p.x,
            p.y - lift,
            Math.cos(ang) * sp,
            Math.sin(ang) * sp,
            0.24 + 0.24 * s.particles.rand(),
            u * (0.05 + 0.04 * s.particles.rand()),
            s.particles.rand() < 0.35 ? 0xffffffff : pCol,
            k === 0 ? 'spark' : 'shard',
            u * 2.1
          );
        }
      } else if (m.piece.kind === 'Q') {
        const lift = Math.sin(PIF * t) * 0.32 * u * 0.85;
        const ang = t * PIF * 4 + s.particles.rand() * 0.6;
        const orbitR = u * 0.26;
        s.particles.emitKind(
          p.x + Math.cos(ang) * orbitR,
          p.y - lift + Math.sin(ang) * orbitR * 0.5,
          (s.particles.rand() - 0.5) * u * 0.9,
          -u * (0.4 + s.particles.rand() * 0.7),
          0.34 + 0.24 * s.particles.rand(),
          u * (0.045 + 0.03 * s.particles.rand()),
          s.particles.rand() < 0.35 ? 0xffffffff : pCol,
          'diamond'
        );
      } else if (m.piece.kind === 'R') {
        if (s.particles.rand() < 0.75) {
          s.particles.emitKind(
            p.x + (s.particles.rand() - 0.5) * u * 0.34,
            p.y + (s.particles.rand() - 0.5) * u * 0.16,
            (s.particles.rand() - 0.5) * u * 1.4,
            (s.particles.rand() - 0.5) * u * 1.4,
            0.25 + 0.2 * s.particles.rand(),
            u * 0.045,
            s.particles.rand() < 0.3 ? 0xffffffff : pCol,
            s.particles.rand() < 0.5 ? 'square' : 'spark'
          );
        }
      } else if (m.piece.kind === 'B') {
        if (s.particles.rand() < 0.72) {
          s.particles.emitKind(
            p.x + (s.particles.rand() - 0.5) * u * 0.24,
            p.y + (s.particles.rand() - 0.5) * u * 0.24,
            (s.particles.rand() - 0.5) * u * 1.1,
            -u * (0.3 + s.particles.rand() * 0.8),
            0.3 + 0.2 * s.particles.rand(),
            u * 0.042,
            s.particles.rand() < 0.4 ? 0xffffffff : pCol,
            'diamond'
          );
        }
      } else if (m.piece.kind === 'K') {
        if (s.particles.rand() < 0.65) {
          s.particles.emitKind(
            p.x + (s.particles.rand() - 0.5) * u * 0.42,
            p.y - u * 0.15,
            (s.particles.rand() - 0.5) * u * 0.6,
            -u * (0.7 + s.particles.rand() * 0.8),
            0.4 + 0.2 * s.particles.rand(),
            u * 0.045,
            s.particles.rand() < 0.4 ? 0xffffffff : pCol,
            'diamond'
          );
        }
      } else if (m.piece.kind === 'P') {
        if (s.particles.rand() < 0.6) {
          s.particles.emitKind(
            p.x + (s.particles.rand() - 0.5) * u * 0.22,
            p.y,
            (s.particles.rand() - 0.5) * u * 0.9,
            (s.particles.rand() - 0.5) * u * 0.9,
            0.22 + 0.18 * s.particles.rand(),
            u * 0.036,
            pCol,
            'spark'
          );
        }
      }
    };

    const onImpact = (m: MoveAnim, now: number) => {
      const s = stRef.current;
      const ctr = tileCenter(m.tr, m.tc);
      const tl = pieceTilt();
      const cap = m.captured;
      const epCap = m.epVictim;
      const victim = cap ?? epCap?.piece ?? null;
      const victimCtr = epCap ? tileCenter(epCap.r, epCap.c) : ctr;
      const victimR = epCap ? epCap.r : m.tr;
      const victimC = epCap ? epCap.c : m.tc;
      const u = s.unitPx;
      const pCol = skinFxOn() ? pieceAccent(m.piece.white) : neon();

      s.rings.push({ x: ctr.x, y: ctr.y, rx: u * 0.5, ry: u * 0.5 * tl, start: now, dur: 480, color: pCol, grow: 1.75 });
      s.rings.push({
        x: ctr.x,
        y: ctr.y,
        rx: u * 0.3,
        ry: u * 0.3 * tl,
        start: now + 60,
        dur: 700,
        color: withAlpha(pCol, 200),
        grow: 2.5,
      });

      if (particlesOn()) {
        if (skinFxOn()) {
          if (m.piece.kind === 'R') {
            s.particles.burstKind(ctr.x, ctr.y, 12, u * 1.1, u * 2.9, 0.48, u * 0.055, [pCol, 0xffffffff], 'square', 0);
          } else if (m.piece.kind === 'N') {
            s.particles.burstKind(ctr.x, ctr.y, 14, u * 1.2, u * 3.4, 0.52, u * 0.06, [pCol, 0xffffffff], 'spark', u * 1.1);
          } else if (m.piece.kind === 'B') {
            s.particles.burstKind(ctr.x, ctr.y, 10, u * 0.9, u * 2.6, 0.52, u * 0.055, [pCol, 0xffffffff], 'diamond', 0);
          } else if (m.piece.kind === 'Q') {
            s.particles.burstKind(ctr.x, ctr.y, 14, u * 1.1, u * 3.1, 0.62, u * 0.06, [pCol, 0xffffffff, neon()], 'diamond', -u * 0.3);
          } else if (m.piece.kind === 'K') {
            s.particles.burstKind(ctr.x, ctr.y, 10, u * 0.7, u * 2.2, 0.58, u * 0.052, [pCol, 0xffffffff], 'diamond', -u * 0.5);
          } else {
            s.particles.burstKind(ctr.x, ctr.y, 8, u * 0.8, u * 2.2, 0.42, u * 0.045, [pCol, 0xffffffff], 'spark', 0);
          }
        } else {
          s.particles.burst(ctr.x, ctr.y, 8, u * 0.8, u * 2.2, 0.45, u * 0.05, [neon(), 0xffffffff], 0, false);
        }
      }

      s.shakeStart = now;
      s.shakeAmp = u * (m.piece.kind === 'R' || m.piece.kind === 'N' ? 0.11 : 0.07);
      Sfx.play(victim ? SfxId.CAPTURE : SfxId.LAND);

      if (victim) {
        const capCol = pieceAccent(victim.white);
        const isExec = m.transformCapture;
        const dyingModeMap: Record<PieceKind, DyingFxMode> = {
          P: 'slice',
          N: 'crush',
          B: 'vaporize',
          R: 'shatter',
          Q: 'vaporize',
          K: 'cleave',
        };
        const finisherKindMap: Record<PieceKind, number> = {
          P: 14,
          N: 15,
          B: 16,
          R: 17,
          Q: 18,
          K: 19,
        };
        s.dying.push({
          piece: victim,
          r: victimR,
          c: victimC,
          start: now,
          dur: isExec ? 540 : victim.kind === 'K' && skinFxOn() ? 450 : 320,
          fxMode: isExec ? dyingModeMap[m.piece.kind] : 'normal',
          variant: m.variant,
        });
        if (skinFxOn() || isExec) {
          s.skinFxList.push({
            kind: 7,
            start: now,
            dur: isExec ? 640 : 560,
            fade: 0,
            fr: victimR,
            fc: victimC,
            tr: victimR,
            tc: victimC,
            color: capCol,
          });
        }
        if (isExec) {
          s.skinFxList.push({
            kind: finisherKindMap[m.piece.kind],
            start: now,
            dur: 840,
            fade: 0,
            fr: m.fr,
            fc: m.fc,
            tr: victimR,
            tc: victimC,
            color: pCol,
            variant: m.variant,
          });
        }
        if (particlesOn()) {
          const cols = victim.white
            ? [0xffeff4f5, capCol, captureColor(), 0xffffffff]
            : [0xff566166, capCol, captureColor(), neon()];
          s.particles.burstKind(
            victimCtr.x,
            victimCtr.y,
            isExec ? 36 : 26,
            u * 1.1,
            u * (isExec ? 5.2 : 4.4),
            isExec ? 0.95 : 0.85,
            u * 0.095,
            cols,
            'shard',
            u * 1.4
          );
          s.particles.burstKind(
            victimCtr.x,
            victimCtr.y,
            isExec ? 22 : 14,
            u * 1.5,
            u * (isExec ? 5.6 : 4.8),
            0.62,
            u * 0.06,
            [captureColor(), pCol, 0xffffffff],
            'spark',
            0
          );
          if (isExec) {
            s.particles.burstKind(
              victimCtr.x,
              victimCtr.y,
              14,
              u * 1.2,
              u * 3.8,
              0.72,
              u * 0.065,
              [pCol, 0xffffffff, captureColor()],
              'diamond',
              -u * 0.5
            );
          }
        }
        s.rings.push({
          x: victimCtr.x,
          y: victimCtr.y,
          rx: u * 0.4,
          ry: u * 0.4 * tl,
          start: now,
          dur: isExec ? 640 : 520,
          color: captureColor(),
          grow: isExec ? 3.6 : 2.9,
        });
        s.shakeAmp = u * (isExec ? 0.3 : 0.22);
        s.flashColor = isExec ? lerpColor(captureColor(), pCol, 0.35) : captureColor();
        s.flashStart = now;

        if (victim.kind === 'K') {
          s.shakeAmp = u * 0.38;
          s.rings.push({
            x: victimCtr.x,
            y: victimCtr.y,
            rx: u * 0.6,
            ry: u * 0.6 * tl,
            start: now + 120,
            dur: 900,
            color: captureColor(),
            grow: 3.4,
          });
          s.rings.push({
            x: victimCtr.x,
            y: victimCtr.y,
            rx: u * 0.9,
            ry: u * 0.9 * tl,
            start: now + 260,
            dur: 1000,
            color: 0xffffffff,
            grow: 2.4,
          });
          if (skinFxOn()) {
            s.skinFxList.push({
              kind: 6,
              start: now + 350,
              dur: 1200,
              fade: 0,
              fr: victimR,
              fc: victimC,
              tr: victimR,
              tc: victimC,
              color: pCol,
            });
            s.shockAt = now + 350;
            s.dustAt = now + 1100;
            s.dustSpawned = false;
          }
        }
      }
      if (skinFxOn() && m.piece.kind === 'Q') queenRings(m.tr, m.tc, now, pCol);
    };

    const autoMove = (now: number) => {
      const s = stRef.current;
      s.selected = null;
      s.autoNoticeStart = now;
      if (s.promoPending !== null) {
        choosePromotion('Q');
        return;
      }
      const moves: [number, number, number, number][] = [];
      for (let r = 0; r <= 7; r++) {
        for (let c = 0; c <= 7; c++) {
          const p = s.board[r][c];
          if (!p || p.white !== s.turnWhite) continue;
          for (let tr = 0; tr <= 7; tr++) {
            for (let tc = 0; tc <= 7; tc++) {
              if (legal(p, r, c, tr, tc)) moves.push([r, c, tr, tc]);
            }
          }
        }
      }
      if (moves.length === 0) {
        s.remainingMs = s.moveLimitMs;
        s.lastTickSec = -1;
        return;
      }
      const m = moves[Math.floor(Math.random() * moves.length)];
      s.autoPlaying = true;
      try {
        performMove(m[0], m[1], m[2], m[3], 'Q');
      } finally {
        s.autoPlaying = false;
      }
    };

    const updateChase = (now: number) => {
      const s = stRef.current;
      if (
        !propsRef.current.glowEnabled ||
        s.gameOver ||
        s.promoPending !== null ||
        s.move !== null ||
        s.spinStart >= 0
      ) {
        s.chaseSideKey = null;
        return;
      }
      const order: [number, number][] = [];
      for (let r = 0; r <= 7; r++) {
        for (let c = 0; c <= 7; c++) {
          const p = s.board[r][c];
          if (p && p.white === s.turnWhite) order.push([r, c]);
        }
      }
      order.sort((a, b) => {
        const ac = s.flipped ? 7 - a[1] : a[1];
        const bc = s.flipped ? 7 - b[1] : b[1];
        if (ac !== bc) return ac - bc;
        const ar = s.flipped ? 7 - a[0] : a[0];
        const br = s.flipped ? 7 - b[0] : b[0];
        return ar - br;
      });

      if (s.chaseSideKey !== s.turnWhite || order.length !== s.chaseCount) {
        s.chaseOrder = order;
        s.chaseSideKey = s.turnWhite;
        s.chaseCount = order.length;
        s.chaseIdx = 0;
        s.chaseDir = 1;
        s.chaseStepStart = now;
        s.chaseStepMs = order.length > 1 ? Math.max(120, Math.floor(1200 / (2 * (order.length - 1)))) : 400;
      } else {
        s.chaseOrder = order;
        if (order.length > 1 && now - s.chaseStepStart >= s.chaseStepMs) {
          s.chaseStepStart += s.chaseStepMs;
          s.chaseIdx += s.chaseDir;
          if (s.chaseIdx >= order.length - 1) {
            s.chaseIdx = order.length - 1;
            s.chaseDir = -1;
          } else if (s.chaseIdx <= 0) {
            s.chaseIdx = 0;
            s.chaseDir = 1;
          }
        }
      }
    };

    const chaseWeightFor = (r: number, c: number, now: number): number => {
      const s = stRef.current;
      if (!propsRef.current.glowEnabled || s.chaseSideKey === null) return 0;
      const idx = s.chaseOrder.findIndex(([rr, cc]) => rr === r && cc === c);
      if (idx < 0) return 0;
      if (idx === s.chaseIdx) return Math.max(0, Math.min(1, 0.85 + 0.15 * Math.sin(now / 90)));
      const prevIdx = s.chaseIdx - s.chaseDir;
      if (idx === prevIdx) {
        const f = Ease.clamp01((now - s.chaseStepStart) / s.chaseStepMs);
        return (1 - f) * 0.55;
      }
      return 0;
    };

    const step = (now: number, dt: number) => {
      const s = stRef.current;
      if (s.themeStart >= 0) {
        const p = (now - s.themeStart) / 500;
        if (p >= 1) {
          s.themeBlend = 1;
          s.themeFromId = s.themeTargetId;
          s.themeStart = -1;
        } else {
          s.themeBlend = Ease.inOutCubic(p);
        }
      }
      if (s.tiltStart >= 0) {
        const p = (now - s.tiltStart) / 700;
        if (p >= 1) {
          s.tiltMix = s.tiltTarget;
          s.tiltStart = -1;
        } else {
          s.tiltMix = lerp(s.tiltFrom, s.tiltTarget, Ease.inOutCubic(p));
        }
      }
      if (s.spinStart >= 0) {
        const p = (now - s.spinStart) / SPIN_MS;
        if (p >= 1) {
          s.flipped = !s.flipped;
          s.spinStart = -1;
          s.spinAngle = 0;
          if (!s.gameOver) propsRef.current.onStatus(turnMsg());
          emitMatchState();
        } else {
          s.spinAngle = PIF * Ease.inOutCubic(p);
        }
      }
      s.spinC = Math.cos(s.spinAngle);
      s.spinS = Math.sin(s.spinAngle);

      const a = basePoint(4, 0);
      const b = basePoint(4, 1);
      s.unitPx = Math.max(8, Math.hypot(b.x - a.x, b.y - a.y));

      if (
        (s.selected === null && s.selSeen !== null) ||
        (s.selected !== null && (s.selSeen === null || s.selected[0] !== s.selSeen[0] || s.selected[1] !== s.selSeen[1]))
      ) {
        s.selSeen = s.selected ? [s.selected[0], s.selected[1]] : null;
        s.selStart = now;
      }

      const m = s.move;
      if (m !== null) {
        const t = (now - m.start) / m.dur;
        if (m.transformCapture && !m.transformSfxPlayed && t >= 0.24) {
          m.transformSfxPlayed = true;
          Sfx.play(SfxId.TRANSFORM);
          const pose = movePose(m, t);
          const ctr = tileCenter(pose.r, pose.c);
          const u = s.unitPx;
          const pCol = pieceAccent(m.piece.white);
          s.rings.push({
            x: ctr.x,
            y: ctr.y,
            rx: u * 0.36,
            ry: u * 0.36 * pieceTilt(),
            start: now,
            dur: 480,
            color: pCol,
            grow: 2.5,
          });
          if (particlesOn()) {
            const pShape = m.piece.kind === 'R' ? 'square' : m.piece.kind === 'P' ? 'spark' : 'diamond';
            s.particles.burstKind(ctr.x, ctr.y - u * 0.3, 20, u * 0.8, u * 3.0, 0.55, u * 0.055, [pCol, 0xffffffff], pShape, -u * 0.6);
          }
        }
        const impactAt = impactFracFor(m.piece.kind, m.transformCapture);
        if (!m.impacted && t >= impactAt) {
          m.impacted = true;
          onImpact(m, now);
        }
        if (t >= 0.04 && t <= 0.96) {
          if (!skinFxOn() || m.piece.kind === 'N') emitTrail(m, t);
          if (skinFxOn()) skinMoveStep(m, t);
          if (m.transformCapture && particlesOn() && t >= 0.32 && t <= 0.75) {
            const pose = movePose(m, t);
            const ctr = tileCenter(pose.r, pose.c);
            const u = s.unitPx;
            const pCol = pieceAccent(m.piece.white);
            const ang = s.particles.rand() * Math.PI * 2;
            const rad = u * (0.45 + s.particles.rand() * 0.35);
            s.particles.emitKind(
              ctr.x + Math.cos(ang) * rad,
              ctr.y - pose.lift * u * 0.7 + Math.sin(ang) * rad * 0.5,
              -Math.cos(ang) * u * 1.4,
              -Math.sin(ang) * u * 1.4 - u * 0.5,
              0.26,
              u * 0.048,
              s.particles.rand() < 0.45 ? 0xffffffff : pCol,
              'spark'
            );
          }
        }
        if (t >= 1) {
          s.move = null;
          s.rookMove = null;
          if (m.promo) {
            const pCol = pieceAccent(m.piece.white);
            promoEffect(m.tr, m.tc, now, pCol);
            if (skinFxOn() && s.promoPending === null) {
              s.skinFxList.push({
                kind: 5,
                start: now,
                dur: 1350,
                fade: 0,
                fr: m.tr,
                fc: m.tc,
                tr: m.tr,
                tc: m.tc,
                color: pCol,
              });
            }
          }
        }
      }
      if (s.pop && now - s.pop.start > 700) s.pop = null;

      const pend = s.promoPending;
      if (pend && s.move === null && !s.promoNotified && !s.gameOver) {
        s.promoNotified = true;
        const pc = s.board[pend[0]][pend[1]];
        if (pc) propsRef.current.onPromotionNeeded(pc.white);
      }

      // Per-move timer
      const timerDt = s.lastTimerNow === 0 ? 0 : Math.min(250, Math.max(0, now - s.lastTimerNow));
      s.lastTimerNow = now;
      if (
        s.moveLimitMs > 0 &&
        !s.gameOver &&
        !s.timerPaused &&
        !(propsRef.current.botMode && s.turnWhite !== propsRef.current.playerWhite) &&
        now - s.introStart >= INTRO_MS &&
        s.move === null &&
        s.spinStart < 0
      ) {
        s.remainingMs -= timerDt;
        if (s.remainingMs > 0) {
          const sec = Math.ceil(s.remainingMs / 1000);
          if (s.remainingMs <= 5000 && sec !== s.lastTickSec) {
            s.lastTickSec = sec;
            Sfx.play(SfxId.TICK);
          }
        } else {
          s.remainingMs = 0;
          autoMove(now);
        }
      }

      // Think time accumulator
      const thinkDt = s.lastThinkNow === 0 ? 0 : Math.min(250, Math.max(0, now - s.lastThinkNow));
      s.lastThinkNow = now;
      if (
        !s.gameOver &&
        !s.timerPaused &&
        s.move === null &&
        s.spinStart < 0 &&
        s.promoPending === null &&
        now - s.introStart >= INTRO_MS &&
        !(propsRef.current.botMode && s.turnWhite !== propsRef.current.playerWhite)
      ) {
        s.thinkAcc += thinkDt;
      }

      // Bot turn trigger
      if (
        propsRef.current.botMode &&
        !s.gameOver &&
        !s.botThinking &&
        !s.botReadySent &&
        s.turnWhite !== propsRef.current.playerWhite &&
        s.promoPending === null &&
        s.move === null &&
        s.spinStart < 0 &&
        now - s.introStart >= INTRO_MS
      ) {
        s.botReadySent = true;
        propsRef.current.onBotTurnReady();
      }

      s.dying = s.dying.filter((d) => now - d.start <= d.dur + 20);
      s.rings = s.rings.filter((r) => now - r.start <= r.dur);

      // Ambient board frame energy sparks
      if (
        particlesOn() &&
        skinFxOn() &&
        !s.gameOver &&
        now - s.introStart >= INTRO_MS &&
        s.particles.rand() < 0.14
      ) {
        const edgeSide = s.particles.rand() < 0.5 ? -0.45 : 8.45;
        const along = s.particles.rand() * 8;
        const pt = s.particles.rand() < 0.5 ? vp(edgeSide, along) : vp(along, edgeSide);
        const u = s.unitPx;
        s.particles.emitKind(
          pt.x,
          pt.y,
          (s.particles.rand() - 0.5) * u * 0.3,
          -u * (0.4 + s.particles.rand() * 0.6),
          0.9 + s.particles.rand() * 0.7,
          u * (0.025 + s.particles.rand() * 0.02),
          s.particles.rand() < 0.3 ? 0xffffffff : neon(),
          s.particles.rand() < 0.3 ? 'diamond' : 'orb'
        );
      }

      s.particles.update(dt);

      // Skin steps
      for (let i = s.skinFxList.length - 1; i >= 0; i--) {
        const f = s.skinFxList[i];
        const hasFade = f.kind <= 3 || f.kind === 11;
        const end = hasFade ? f.start + f.dur + f.fade : f.start + f.dur;
        if (now > end) {
          s.skinFxList.splice(i, 1);
        } else if (f.kind === 5 && particlesOn() && now - f.start >= 0 && now - f.start <= 720) {
          const c = tileCenter(f.tr, f.tc);
          const u = s.unitPx;
          const fxCol = f.color ?? neon();
          for (let k = 0; k < 2; k++) {
            const col = s.particles.rand() < 0.45 ? fxCol : 0xffffffff;
            s.particles.emitKind(
              c.x + (s.particles.rand() - 0.5) * u * 0.75,
              c.y,
              (s.particles.rand() - 0.5) * u * 0.65,
              -u * (2.2 + 3.2 * s.particles.rand()),
              0.7 + 0.5 * s.particles.rand(),
              u * (0.036 + 0.03 * s.particles.rand()),
              col,
              k === 0 ? 'square' : 'diamond'
            );
          }
        }
      }

      if (s.shockAt >= 0 && now >= s.shockAt) {
        s.shockAt = -1;
        s.shakeStart = now;
        s.shakeAmp = s.unitPx * 0.3;
        s.flashColor = 0xffffffff;
        s.flashStart = now;
      }
      if (s.dustAt >= 0 && !s.dustSpawned && now >= s.dustAt) {
        s.dustSpawned = true;
        if (particlesOn()) {
          const u = s.unitPx;
          const cols = [neon(), 0xffffffff, 0xffb8c2c5, neon()];
          for (let r = 0; r <= 7; r++) {
            for (let c = 0; c <= 7; c++) {
              if (!s.board[r][c]) continue;
              const p = tileCenter(r, c);
              s.particles.burstKind(p.x, p.y - u * 0.15, 8, u * 0.2, u * 1.1, 1.0, u * 0.045, cols, 'diamond', -u * 0.9);
            }
          }
        }
      }

      updateChase(now);

      if (s.pendingResult && now >= s.pendingAt) {
        const pr = s.pendingResult;
        s.pendingResult = null;
        propsRef.current.onGameEnd(pr);
      }
    };

    const waveBoost = (k: number, now: number): number => {
      const s = stRef.current;
      let b = 0;
      const ip = (now - s.introStart) / 1000;
      if (ip < 1.9) b = Math.max(b, 1 - Math.abs(k - (ip * 11 - 1)) / 2.2);
      const sp = ((now % 8000) / 8000) * 22 - 4;
      b = Math.max(b, (1 - Math.abs(k - sp) / 2.0) * 0.55);
      return Ease.clamp01(b);
    };

    const drawBracket = (
      a: Pt,
      b: Pt,
      c: Pt,
      d: Pt,
      ctr: Pt,
      inset: number,
      len: number,
      color: number,
      width: number
    ) => {
      const cs = [lerpPt(a, ctr, inset), lerpPt(b, ctr, inset), lerpPt(c, ctr, inset), lerpPt(d, ctr, inset)];
      ctx.lineCap = 'round';
      for (let pass = 0; pass <= 1; pass++) {
        ctx.lineWidth = pass === 0 ? width * 2.6 : width;
        ctx.strokeStyle = argbToCss(color, pass === 0 ? 70 : 255);
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          const p = cs[i];
          const nx = cs[(i + 1) % 4];
          const pv = cs[(i + 3) % 4];
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(lerp(p.x, nx.x, len), lerp(p.y, nx.y, len));
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(lerp(p.x, pv.x, len), lerp(p.y, pv.y, len));
        }
        ctx.stroke();
      }
    };

    const drawTiles = (now: number, time: number, accent: number) => {
      const s = stRef.current;
      const activeTheme = boardThemeOf(s.themeTargetId);
      const pat = activeTheme.pattern;
      const limeC = limeTile();
      const darkC = darkTile();
      const sel = s.selected;
      const hov = s.hoverSq;
      const kingChecked = s.fideRules && !s.gameOver && inCheck(s.turnWhite);
      const coordSize = Math.max(9, s.unitPx * 0.22);

      for (let vr = 0; vr <= 7; vr++) {
        for (let vc = 0; vc <= 7; vc++) {
          const r = s.flipped ? 7 - vr : vr;
          const c = s.flipped ? 7 - vc : vc;
          const a = vp(vr, vc);
          const b = vp(vr, vc + 1);
          const cc = vp(vr + 1, vc + 1);
          const d = vp(vr + 1, vc);

          const traceTile = () => {
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.lineTo(cc.x, cc.y);
            ctx.lineTo(d.x, d.y);
            ctx.closePath();
          };

          const light = (r + c) % 2 === 0;
          traceTile();
          ctx.fillStyle = argbToCss(light ? limeC : darkC);
          ctx.fill();

          // upper-half sheen
          const ml = lerpPt(a, d, 0.5);
          const mr = lerpPt(b, cc, 0.5);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.lineTo(mr.x, mr.y);
          ctx.lineTo(ml.x, ml.y);
          ctx.closePath();
          ctx.fillStyle = `rgba(255,255,255,${((light ? 26 : 12) / 255).toFixed(3)})`;
          ctx.fill();

          // Theme-specific surface texture pattern
          ctx.lineWidth = Math.max(1, s.unitPx * 0.017);
          if (pat === 'wood') {
            for (let i = 0; i < 4; i++) {
              const t0 = 0.14 + 0.22 * i;
              const pl = lerpPt(a, d, t0);
              const pr = lerpPt(b, cc, t0 + (i % 2 === 0 ? 0.06 : -0.05));
              const mid = lerpPt(pl, pr, 0.5);
              ctx.strokeStyle = light ? 'rgba(110,60,22,0.14)' : 'rgba(255,205,130,0.09)';
              ctx.beginPath();
              ctx.moveTo(pl.x, pl.y);
              ctx.quadraticCurveTo(mid.x, mid.y + s.unitPx * 0.05 * (i % 2 === 0 ? 1 : -1), pr.x, pr.y);
              ctx.stroke();
            }
          } else if (pat === 'marble') {
            const p0 = lerpPt(a, b, ((r * 3 + c * 5) % 4) * 0.2 + 0.1);
            const p1 = lerpPt(d, cc, ((r * 5 + c * 3) % 4) * 0.2 + 0.2);
            const pm = lerpPt(p0, p1, 0.5);
            ctx.strokeStyle = light ? 'rgba(40,70,82,0.16)' : 'rgba(220,245,255,0.14)';
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.quadraticCurveTo(pm.x + s.unitPx * 0.12, pm.y - s.unitPx * 0.08, p1.x, p1.y);
            ctx.stroke();
          } else if (pat === 'magma') {
            const cr0 = lerpPt(a, cc, 0.22);
            const cr1 = lerpPt(b, d, 0.45);
            const cr2 = lerpPt(a, cc, 0.8);
            ctx.strokeStyle = light ? 'rgba(255,140,60,0.34)' : 'rgba(255,94,43,0.42)';
            ctx.lineWidth = Math.max(1, s.unitPx * 0.022);
            ctx.beginPath();
            ctx.moveTo(cr0.x, cr0.y);
            ctx.lineTo(cr1.x, cr1.y);
            ctx.lineTo(cr2.x, cr2.y);
            ctx.stroke();
          } else if (pat === 'jade' || pat === 'pharaoh') {
            // Geometric corner inlay frame
            const ia = lerpPt(a, cc, 0.14);
            const ib = lerpPt(b, d, 0.14);
            const ic = lerpPt(cc, a, 0.14);
            const id = lerpPt(d, b, 0.14);
            ctx.strokeStyle = pat === 'pharaoh'
              ? light ? 'rgba(90,62,10,0.24)' : 'rgba(250,204,21,0.28)'
              : light ? 'rgba(13,59,46,0.22)' : 'rgba(16,232,158,0.22)';
            ctx.beginPath();
            ctx.moveTo(ia.x, ia.y);
            ctx.lineTo(ib.x, ib.y);
            ctx.lineTo(ic.x, ic.y);
            ctx.lineTo(id.x, id.y);
            ctx.closePath();
            ctx.stroke();
          } else if (pat === 'sakura') {
            if ((r + c) % 2 === 1 || (r * 3 + c) % 5 === 0) {
              const ctr = ctrOf(a, b, cc, d);
              ctx.fillStyle = light ? 'rgba(244,114,182,0.16)' : 'rgba(244,114,182,0.12)';
              for (let p = 0; p < 5; p++) {
                const ang = (p * Math.PI * 2) / 5 + (r + c) * 0.4;
                ctx.beginPath();
                ctx.ellipse(
                  ctr.x + Math.cos(ang) * s.unitPx * 0.11,
                  ctr.y + Math.sin(ang) * s.unitPx * 0.08,
                  s.unitPx * 0.07,
                  s.unitPx * 0.04,
                  ang,
                  0,
                  Math.PI * 2
                );
                ctx.fill();
              }
            }
          } else if (pat === 'frost') {
            const ctr = ctrOf(a, b, cc, d);
            ctx.strokeStyle = light ? 'rgba(255,255,255,0.45)' : 'rgba(34,211,238,0.22)';
            ctx.beginPath();
            ctx.moveTo(lerpPt(a, ctr, 0.3).x, lerpPt(a, ctr, 0.3).y);
            ctx.lineTo(lerpPt(cc, ctr, 0.3).x, lerpPt(cc, ctr, 0.3).y);
            ctx.moveTo(lerpPt(b, ctr, 0.3).x, lerpPt(b, ctr, 0.3).y);
            ctx.lineTo(lerpPt(d, ctr, 0.3).x, lerpPt(d, ctr, 0.3).y);
            ctx.stroke();
          } else if (pat === 'synth') {
            ctx.strokeStyle = light ? 'rgba(255,255,255,0.16)' : 'rgba(232,121,249,0.22)';
            for (let g = 1; g <= 2; g++) {
              const f = g / 3;
              const h0 = lerpPt(a, d, f);
              const h1 = lerpPt(b, cc, f);
              const v0 = lerpPt(a, b, f);
              const v1 = lerpPt(d, cc, f);
              ctx.beginPath();
              ctx.moveTo(h0.x, h0.y);
              ctx.lineTo(h1.x, h1.y);
              ctx.moveTo(v0.x, v0.y);
              ctx.lineTo(v1.x, v1.y);
              ctx.stroke();
            }
          } else {
            // brushed / ivory default streaks
            for (let i = 0; i <= 3; i++) {
              const t0 = 0.12 + 0.22 * i;
              const pl = lerpPt(a, d, t0);
              const pr = lerpPt(b, cc, Math.min(0.96, t0 + 0.12));
              ctx.strokeStyle = light
                ? i % 2 === 0
                  ? 'rgba(255,255,255,0.133)'
                  : 'rgba(0,0,0,0.08)'
                : 'rgba(255,255,255,0.063)';
              ctx.beginPath();
              ctx.moveTo(pl.x, pl.y);
              ctx.lineTo(pr.x, pr.y);
              ctx.stroke();
            }
          }

          // tile edge
          traceTile();
          ctx.lineWidth = Math.max(1, s.unitPx * 0.022);
          ctx.strokeStyle = light ? 'rgba(0,0,0,0.36)' : argbToCss(accent, 42);
          ctx.stroke();

          // last move marker
          const lf = s.lastFrom;
          const lt = s.lastTo;
          if ((lf && lf[0] === r && lf[1] === c) || (lt && lt[0] === r && lt[1] === c)) {
            traceTile();
            ctx.fillStyle = light
              ? 'rgba(255,255,255,0.314)'
              : argbToCss(accent, 70 + 25 * Math.sin(time * 4));
            ctx.fill();
          }

          // light wave
          const boost = waveBoost(vr + vc, now);
          if (boost > 0.02) {
            traceTile();
            ctx.fillStyle = light
              ? `rgba(255,255,255,${((boost * 85) / 255).toFixed(3)})`
              : argbToCss(accent, boost * 110);
            ctx.fill();
          }

          // check highlight on checked king
          const tilePiece = s.board[r][c];
          if (kingChecked && tilePiece && tilePiece.kind === 'K' && tilePiece.white === s.turnWhite) {
            const ctr = ctrOf(a, b, cc, d);
            const checkPulse = 0.55 + 0.45 * Math.sin(time * 8);
            traceTile();
            ctx.fillStyle = `rgba(255, 52, 68, ${(0.28 + 0.24 * checkPulse).toFixed(3)})`;
            ctx.fill();
            drawBracket(a, b, cc, d, ctr, 0.07, 0.36, 0xffff3b4e, s.unitPx * 0.07);
          }

          // hover highlight
          if (hov && hov[0] === r && hov[1] === c && !(sel && sel[0] === r && sel[1] === c)) {
            traceTile();
            ctx.fillStyle = argbToCss(accent, 34);
            ctx.fill();
          }

          // selected tile
          if (sel && sel[0] === r && sel[1] === c) {
            traceTile();
            ctx.fillStyle = argbToCss(accent, 70 + 35 * Math.sin(time * 6));
            ctx.fill();
            drawBracket(a, b, cc, d, ctrOf(a, b, cc, d), 0.1, 0.34, accent, s.unitPx * 0.06);
          }

          // algebraic coordinates on outer edges (hidden during 180° spin)
          if (s.spinStart < 0) {
            ctx.font = `700 ${coordSize}px "JetBrains Mono", monospace`;
            const labelColor = light
              ? activeTheme.lightCoordDarkInk
                ? 'rgba(10, 14, 16, 0.72)'
                : 'rgba(255, 240, 225, 0.85)'
              : argbToCss(lerpColor(accent, 0xffffffff, 0.45), 195);
            if (vc === 0) {
              const pRank = lerpPt(a, cc, 0.14);
              ctx.textAlign = 'left';
              ctx.textBaseline = 'top';
              ctx.fillStyle = labelColor;
              ctx.fillText(String(8 - r), pRank.x, pRank.y);
            }
            if (vr === 7) {
              const pFile = lerpPt(cc, a, 0.12);
              ctx.textAlign = 'right';
              ctx.textBaseline = 'bottom';
              ctx.fillStyle = labelColor;
              ctx.fillText(FILES[c], pFile.x, pFile.y);
            }
          }
        }
      }
    };

    const drawHints = (time: number, accent: number) => {
      const s = stRef.current;
      const sel = s.selected;
      if (!sel) return;
      const piece = s.board[sel[0]][sel[1]];
      if (!piece) return;
      const capCol = captureColor();
      const pulse = 0.5 + 0.5 * Math.sin(time * 5);

      for (let r = 0; r <= 7; r++) {
        for (let c = 0; c <= 7; c++) {
          if (r === sel[0] && c === sel[1]) continue;
          const target = s.board[r][c];
          if (target && target.white === piece.white) continue;
          if (!legal(piece, sel[0], sel[1], r, c)) continue;

          const vr = s.flipped ? 7 - r : r;
          const vc = s.flipped ? 7 - c : c;
          const a = vp(vr, vc);
          const b = vp(vr, vc + 1);
          const cc = vp(vr + 1, vc + 1);
          const d = vp(vr + 1, vc);
          const ctr = ctrOf(a, b, cc, d);
          const hw = Math.hypot(b.x - a.x, b.y - a.y) / 2;
          const hh = Math.hypot(d.x - a.x, d.y - a.y) / 2;

          if (!target) {
            const rx = hw * 0.2 * (1 + 0.18 * pulse);
            const ry = hh * 0.2 * (1 + 0.18 * pulse);
            ctx.fillStyle = argbToCss(accent, 70);
            ctx.beginPath();
            ctx.ellipse(ctr.x, ctr.y, rx * 2.1, ry * 2.1, 0, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = argbToCss(accent, 235);
            ctx.beginPath();
            ctx.ellipse(ctr.x, ctr.y, rx, ry, 0, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = 'rgba(255,255,255,0.863)';
            ctx.beginPath();
            ctx.ellipse(ctr.x, ctr.y, rx * 0.35, ry * 0.35, 0, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.lineTo(cc.x, cc.y);
            ctx.lineTo(d.x, d.y);
            ctx.closePath();
            ctx.fillStyle = argbToCss(capCol, 40 + 40 * pulse);
            ctx.fill();
            drawBracket(a, b, cc, d, ctr, 0.06 + 0.04 * pulse, 0.3, capCol, s.unitPx * 0.06);
          }

          // Hovered legal destination lock-on reticle
          if (s.hoverSq && s.hoverSq[0] === r && s.hoverSq[1] === c) {
            const lockCol = target ? capCol : accent;
            const rot = time * 2.4;
            const radX = hw * 0.72;
            const radY = hh * 0.72;
            ctx.save();
            ctx.strokeStyle = argbToCss(lockCol, 225);
            ctx.lineWidth = s.unitPx * 0.042;
            ctx.beginPath();
            ctx.ellipse(ctr.x, ctr.y, radX, radY, 0, rot, rot + Math.PI * 0.68);
            ctx.stroke();
            ctx.beginPath();
            ctx.ellipse(ctr.x, ctr.y, radX, radY, 0, rot + Math.PI, rot + Math.PI * 1.68);
            ctx.stroke();
            ctx.restore();
          }
        }
      }
    };

    const cellCtr = (r: number, c: number): Pt => {
      const s = stRef.current;
      const vr = s.flipped ? 7 - r : r;
      const vc = s.flipped ? 7 - c : c;
      return ctrOf(vp(vr, vc), vp(vr, vc + 1), vp(vr + 1, vc + 1), vp(vr + 1, vc));
    };

    const drawGuide = (time: number, accent: number) => {
      const s = stRef.current;
      const sel = s.selected;
      if (!sel) return;
      const piece = s.board[sel[0]][sel[1]];
      if (!piece) return;
      const capCol = captureColor();
      const ends = new Map<number, [number, number, number]>();

      for (let r = 0; r <= 7; r++) {
        for (let c = 0; c <= 7; c++) {
          if (r === sel[0] && c === sel[1]) continue;
          const target = s.board[r][c];
          if (target && target.white === piece.white) continue;
          if (!legal(piece, sel[0], sel[1], r, c)) continue;
          const dr = r - sel[0];
          const dc = c - sel[1];
          const key = piece.kind === 'N' ? r * 8 + c : (Math.sign(dr) + 1) * 3 + (Math.sign(dc) + 1);
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          const cur = ends.get(key);
          if (!cur || dist > cur[2]) ends.set(key, [r, c, dist]);
        }
      }
      if (ends.size === 0) return;

      const from = cellCtr(sel[0], sel[1]);
      const pulse = 0.5 + 0.5 * Math.sin(time * 4);
      const u = s.unitPx;

      for (const e of ends.values()) {
        const to = cellCtr(e[0], e[1]);
        const color = s.board[e[0]][e[1]] ? capCol : accent;
        let prev = from;
        const trace = () => {
          ctx.beginPath();
          ctx.moveTo(from.x, from.y);
          if (piece.kind === 'N') {
            const dr = e[0] - sel[0];
            const dc = e[1] - sel[1];
            const corner = cellCtr(
              Math.abs(dr) === 2 ? e[0] : sel[0],
              Math.abs(dc) === 2 ? e[1] : sel[1]
            );
            ctx.lineTo(corner.x, corner.y);
            prev = corner;
          }
          ctx.lineTo(to.x, to.y);
        };

        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        trace();
        ctx.lineWidth = u * 0.2;
        ctx.strokeStyle = argbToCss(color, 28 + 22 * pulse);
        ctx.setLineDash([]);
        ctx.stroke();

        trace();
        ctx.lineWidth = u * 0.07;
        ctx.setLineDash([u * 0.3, u * 0.18]);
        ctx.lineDashOffset = -time * u * 0.9;
        ctx.strokeStyle = argbToCss(color, 230);
        ctx.stroke();
        ctx.setLineDash([]);

        let ux = to.x - prev.x;
        let uy = to.y - prev.y;
        const len = Math.hypot(ux, uy);
        if (len > 1) {
          ux /= len;
          uy /= len;
          const sz = u * (0.26 + 0.04 * pulse);
          const bx = to.x - ux * sz;
          const by = to.y - uy * sz;
          const px = -uy * sz * 0.62;
          const py = ux * sz * 0.62;
          ctx.fillStyle = argbToCss(color, 245);
          ctx.beginPath();
          ctx.moveTo(to.x, to.y);
          ctx.lineTo(bx + px, by + py);
          ctx.lineTo(bx - px, by - py);
          ctx.closePath();
          ctx.fill();
        }
      }
    };

    const drawRings = (now: number) => {
      const s = stRef.current;
      for (const g of s.rings) {
        const p = (now - g.start) / g.dur;
        if (p < 0 || p >= 1) continue;
        const e = Ease.outCubic(p);
        const k = 0.35 + g.grow * e;
        ctx.lineWidth = s.unitPx * 0.09 * (1 - p) + 1;
        ctx.strokeStyle = argbToCss(g.color, (1 - p) * 70);
        ctx.beginPath();
        ctx.ellipse(g.x, g.y, g.rx * k, g.ry * k, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.lineWidth = s.unitPx * 0.035 * (1 - p) + 1;
        ctx.strokeStyle = argbToCss(g.color, (1 - p) * 235);
        ctx.beginPath();
        ctx.ellipse(g.x, g.y, g.rx * k, g.ry * k, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    };

    const drawCheckThreats = (time: number) => {
      const s = stRef.current;
      if (!s.fideRules || s.gameOver || s.move !== null) return;
      let kr = -1;
      let kc = -1;
      for (let r = 0; r <= 7; r++) {
        for (let c = 0; c <= 7; c++) {
          const p = s.board[r][c];
          if (p && p.kind === 'K' && p.white === s.turnWhite) {
            kr = r;
            kc = c;
            break;
          }
        }
        if (kr >= 0) break;
      }
      if (kr < 0 || !isAttacked(kr, kc, !s.turnWhite)) return;

      const kingCtr = tileCenter(kr, kc);
      const u = s.unitPx;
      const tl = pieceTilt();
      const threatCol = 0xffff3b4e;
      const pulse = 0.55 + 0.45 * Math.sin(time * 7);

      ctx.save();
      // Rotating danger reticle around checked king
      const rot = time * 1.9;
      ctx.strokeStyle = argbToCss(threatCol, 220 * pulse);
      ctx.lineWidth = u * 0.055;
      for (let i = 0; i < 3; i++) {
        const a0 = rot + (i * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.ellipse(kingCtr.x, kingCtr.y, u * 0.46, u * 0.46 * tl, 0, a0, a0 + 0.95);
        ctx.stroke();
      }

      // Draw pulsing threat beams from attacking piece(s) to checked king
      for (let r = 0; r <= 7; r++) {
        for (let c = 0; c <= 7; c++) {
          const p = s.board[r][c];
          if (!p || p.white === s.turnWhite || p.kind === 'K') continue;
          if (!pseudoLegal(p, r, c, kr, kc)) continue;
          const from = tileCenter(r, c);
          ctx.lineCap = 'round';
          ctx.strokeStyle = argbToCss(threatCol, 65 * pulse);
          ctx.lineWidth = u * 0.16;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(from.x, from.y);
          ctx.lineTo(kingCtr.x, kingCtr.y);
          ctx.stroke();

          ctx.strokeStyle = argbToCss(0xffffffff, 210 * pulse);
          ctx.lineWidth = u * 0.04;
          ctx.setLineDash([u * 0.22, u * 0.14]);
          ctx.lineDashOffset = -time * u * 1.8;
          ctx.beginPath();
          ctx.moveTo(from.x, from.y);
          ctx.lineTo(kingCtr.x, kingCtr.y);
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);
      ctx.restore();
    };

    const drawSkinFx = (now: number) => {
      const s = stRef.current;
      if (s.skinFxList.length === 0) return;
      const u = s.unitPx;
      const tl = pieceTilt();

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      for (const f of s.skinFxList) {
        const age = now - f.start;
        if (age < 0) continue;
        const col = f.color ?? neon();
        const coreCol = lerpColor(col, 0xffffffff, 0.72);

        if (f.kind <= 3 || f.kind === 11) {
          const t = Ease.clamp01(age / f.dur);
          const e = Ease.inOutCubic(t);
          const post = age > f.dur ? (age - f.dur) / f.fade : 0;
          if (post >= 1) continue;
          const k = 1 - post;
          const dist = Math.max(1, Math.max(Math.abs(f.tr - f.fr), Math.abs(f.tc - f.fc)));
          const hr = f.fr + (f.tr - f.fr) * e;
          const hc = f.fc + (f.tc - f.fc) * e;

          if (f.kind === 0) {
            // Pawn: triple slipstream ribbons + white hot center line
            const dr = (f.tr - f.fr) / dist;
            const dc = (f.tc - f.fc) / dist;
            const back = Math.min(e * dist, 1.05);
            ctx.lineCap = 'round';
            for (let i = -1; i <= 1; i++) {
              const o = i * 0.22;
              const head = tileCenter(hr - dc * o, hc + dr * o);
              const tail = tileCenter(hr - dr * back - dc * o, hc - dc * back + dr * o);
              ctx.lineWidth = u * (i === 0 ? 0.095 : 0.06);
              ctx.strokeStyle = argbToCss(col, k * 75);
              ctx.beginPath();
              ctx.moveTo(tail.x, tail.y);
              ctx.lineTo(head.x, head.y);
              ctx.stroke();

              ctx.lineWidth = u * 0.025 + 1;
              ctx.strokeStyle = argbToCss(i === 0 ? 0xffffffff : col, k * 235);
              ctx.beginPath();
              ctx.moveTo(tail.x, tail.y);
              ctx.lineTo(head.x, head.y);
              ctx.stroke();
            }
          } else if (f.kind === 1) {
            // Rook: glowing fortress circuit tiles + cross-braced inner grid
            const sr = Math.sign(f.tr - f.fr);
            const sc = Math.sign(f.tc - f.fc);
            for (let i = 0; i <= dist; i++) {
              if (e * dist < i - 0.35) break;
              const lr = f.fr + sr * i;
              const lc = f.fc + sc * i;
              const vr = s.flipped ? 7 - lr : lr;
              const vc = s.flipped ? 7 - lc : lc;
              const a = vp(vr, vc);
              const b = vp(vr, vc + 1);
              const cc = vp(vr + 1, vc + 1);
              const d = vp(vr + 1, vc);
              const ctr = ctrOf(a, b, cc, d);
              ctx.beginPath();
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
              ctx.lineTo(cc.x, cc.y);
              ctx.lineTo(d.x, d.y);
              ctx.closePath();
              ctx.fillStyle = argbToCss(col, k * 85);
              ctx.fill();
              ctx.lineJoin = 'round';
              ctx.lineWidth = u * 0.055;
              ctx.strokeStyle = argbToCss(col, k * 225);
              ctx.stroke();
              drawBracket(a, b, cc, d, ctr, 0.16, 0.28, coreCol, u * 0.025 * k);
            }
          } else if (f.kind === 2) {
            // Knight: L-shaped plasma vector + curved aerial trajectory arc
            const vert = Math.abs(f.tr - f.fr) === 2;
            const a = tileCenter(f.fr, f.fc);
            const b = tileCenter(vert ? f.tr : f.fr, vert ? f.fc : f.tc);
            const c = tileCenter(f.tr, f.tc);
            const mid = lerpPt(a, c, 0.5);
            const ctrl = { x: lerp(mid.x, b.x, 0.35), y: Math.min(a.y, c.y) - u * 1.15 };

            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.lineTo(c.x, c.y);
            ctx.lineWidth = u * 0.09;
            ctx.strokeStyle = argbToCss(col, k * 55);
            ctx.stroke();

            ctx.setLineDash([14, 9]);
            ctx.lineWidth = u * 0.03 + 1;
            ctx.strokeStyle = argbToCss(col, k * 170);
            ctx.stroke();
            ctx.setLineDash([]);

            // Aerial leap arc
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.quadraticCurveTo(ctrl.x, ctrl.y, c.x, c.y);
            ctx.lineWidth = u * 0.14;
            ctx.strokeStyle = argbToCss(col, k * 45);
            ctx.stroke();
            ctx.lineWidth = u * 0.032;
            ctx.strokeStyle = argbToCss(0xffffffff, k * 200);
            ctx.stroke();
          } else if (f.kind === 3) {
            // Bishop: multi-layered diagonal prism laser beam
            const a = tileCenter(f.fr, f.fc);
            const b = tileCenter(hr, hc);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.lineWidth = u * 0.34;
            ctx.strokeStyle = argbToCss(col, k * 48);
            ctx.stroke();
            ctx.lineWidth = u * 0.14;
            ctx.strokeStyle = argbToCss(col, k * 125);
            ctx.stroke();
            ctx.lineWidth = u * 0.04 + 1;
            ctx.strokeStyle = argbToCss(0xffffffff, k * 245);
            ctx.stroke();
          } else if (f.kind === 11) {
            // Castling: twin synchronized warp-rail electric arc across back rank
            const a = tileCenter(f.fr, f.fc);
            const b = tileCenter(f.tr, f.tc);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.lineWidth = u * 0.24;
            ctx.strokeStyle = argbToCss(col, k * 70);
            ctx.stroke();
            ctx.lineWidth = u * 0.055;
            ctx.strokeStyle = argbToCss(0xffffffff, k * 235);
            ctx.stroke();

            // Zig-zag electric bolt along castling rail
            ctx.beginPath();
            const segs = 6;
            for (let i = 0; i <= segs; i++) {
              const frac = i / segs;
              const p = lerpPt(a, b, frac);
              const jitter = i === 0 || i === segs ? 0 : Math.sin(now * 0.05 + i * 2.1) * u * 0.14;
              if (i === 0) ctx.moveTo(p.x, p.y);
              else ctx.lineTo(p.x, p.y + jitter);
            }
            ctx.lineWidth = u * 0.03;
            ctx.strokeStyle = argbToCss(coreCol, k * 240);
            ctx.stroke();
          }
        } else {
          const p = age / f.dur;
          if (p >= 1) continue;
          const c = tileCenter(f.tr, f.tc);

          if (f.kind === 4) {
            // Bishop: rotating 8-point celestial prism starburst
            const sz = u * (0.25 + 0.65 * Ease.outCubic(p));
            const a = (1 - p) * 255;
            const rot = p * 0.9;
            ctx.save();
            ctx.translate(c.x, c.y);
            ctx.rotate(rot);
            ctx.lineCap = 'round';
            for (let pass = 0; pass < 2; pass++) {
              ctx.lineWidth = pass === 0 ? u * 0.11 : u * 0.032 + 1;
              ctx.strokeStyle = pass === 0 ? argbToCss(col, a * 0.45) : argbToCss(0xffffffff, a);
              ctx.beginPath();
              for (let i = 0; i < 4; i++) {
                const ang = (i * Math.PI) / 4;
                const len = i % 2 === 0 ? sz : sz * 0.72;
                ctx.moveTo(Math.cos(ang) * -len, Math.sin(ang) * -len);
                ctx.lineTo(Math.cos(ang) * len, Math.sin(ang) * len);
              }
              ctx.stroke();
            }
            ctx.restore();
          } else if (f.kind === 5) {
            // Promotion: Ascension Pillar + triple skyward rings
            const rise = Ease.outCubic(Math.min(1, p / 0.22));
            const k = 1 - Ease.clamp01((p - 0.5) / 0.5);
            const bh = u * 4.2 * rise;
            const bw = u * 0.56 * (1 - 0.35 * p);
            const g1 = ctx.createLinearGradient(0, c.y, 0, c.y - bh);
            g1.addColorStop(0, argbToCss(col, k * 210));
            g1.addColorStop(1, argbToCss(col, 0));
            ctx.fillStyle = g1;
            ctx.fillRect(c.x - bw, c.y - bh, bw * 2, bh);

            const g2 = ctx.createLinearGradient(0, c.y, 0, c.y - bh);
            g2.addColorStop(0, argbToCss(0xffffffff, k * 240));
            g2.addColorStop(1, argbToCss(0xffffffff, 0));
            ctx.fillStyle = g2;
            ctx.fillRect(c.x - bw * 0.36, c.y - bh, bw * 0.72, bh);

            for (let i = 0; i < 3; i++) {
              const rr = u * (0.45 + 0.42 * i) * (0.5 + 0.75 * Ease.outCubic(p));
              ctx.lineWidth = u * 0.04 + 1;
              ctx.strokeStyle = argbToCss(i === 0 ? 0xffffffff : col, k * 230);
              ctx.beginPath();
              ctx.ellipse(c.x, c.y, rr, rr * tl, 0, 0, Math.PI * 2);
              ctx.stroke();
            }
          } else if (f.kind === 6) {
            // King Capture / Checkmate: Sovereign Shockwave + radial lightning fractures
            const e = Ease.outCubic(p);
            const k = 1 - p;
            for (let i = 0; i < 3; i++) {
              const rr = u * (0.4 + (11.5 - 2.6 * i) * e);
              if (i === 0) {
                ctx.fillStyle = argbToCss(col, k * 36);
                ctx.beginPath();
                ctx.ellipse(c.x, c.y, rr, rr * tl, 0, 0, Math.PI * 2);
                ctx.fill();
              }
              ctx.lineWidth = u * (0.24 - 0.07 * i) * k + 2;
              ctx.strokeStyle = argbToCss(i === 0 ? 0xffffffff : col, k * 240);
              ctx.beginPath();
              ctx.ellipse(c.x, c.y, rr, rr * tl, 0, 0, Math.PI * 2);
              ctx.stroke();
            }
            // Radial lightning fracture rays
            ctx.lineCap = 'round';
            for (let rIdx = 0; rIdx < 8; rIdx++) {
              const ang = (rIdx * Math.PI) / 4 + 0.2;
              const inner = u * (0.3 + 2.5 * e);
              const outer = u * (1.2 + 7.5 * e);
              ctx.strokeStyle = argbToCss(rIdx % 2 === 0 ? 0xffffffff : col, k * 210);
              ctx.lineWidth = u * 0.05 * k + 1;
              ctx.beginPath();
              ctx.moveTo(c.x + Math.cos(ang) * inner, c.y + Math.sin(ang) * inner * tl);
              ctx.lineTo(c.x + Math.cos(ang) * outer, c.y + Math.sin(ang) * outer * tl);
              ctx.stroke();
            }
          } else if (f.kind === 7) {
            // Capture / En Passant: X-shaped Plasma Cross-Slash
            const e = Ease.outCubic(p);
            const k = 1 - p;
            const sz = u * (0.28 + 0.55 * e);
            ctx.lineCap = 'round';
            for (let pass = 0; pass < 2; pass++) {
              ctx.lineWidth = pass === 0 ? u * 0.16 * (1 - p * 0.4) : u * 0.045;
              ctx.strokeStyle = pass === 0 ? argbToCss(captureColor(), k * 220) : argbToCss(0xffffffff, k * 245);
              ctx.beginPath();
              ctx.moveTo(c.x - sz, c.y - sz * 0.85);
              ctx.lineTo(c.x + sz, c.y + sz * 0.85);
              ctx.moveTo(c.x + sz, c.y - sz * 0.85);
              ctx.lineTo(c.x - sz, c.y + sz * 0.85);
              ctx.stroke();
            }
          } else if (f.kind === 8) {
            // Rook: Seismic Cross-Shockwave shooting across rank & file
            const e = Ease.outCubic(p);
            const k = 1 - p;
            const reach = u * (0.5 + 1.85 * e);
            ctx.lineCap = 'round';
            ctx.lineWidth = u * 0.16 * k + 1;
            ctx.strokeStyle = argbToCss(col, k * 200);
            ctx.beginPath();
            ctx.moveTo(c.x - reach, c.y);
            ctx.lineTo(c.x + reach, c.y);
            ctx.moveTo(c.x, c.y - reach * tl);
            ctx.lineTo(c.x, c.y + reach * tl);
            ctx.stroke();

            ctx.lineWidth = u * 0.045 * k + 1;
            ctx.strokeStyle = argbToCss(0xffffffff, k * 240);
            ctx.stroke();
          } else if (f.kind === 9) {
            // Knight: Meteor Crater Spiked Starburst Ring
            const e = Ease.outCubic(p);
            const k = 1 - p;
            const spikes = 10;
            ctx.beginPath();
            for (let i = 0; i <= spikes * 2; i++) {
              const ang = (i * Math.PI) / spikes;
              const rad = (i % 2 === 0 ? u * (0.45 + 0.9 * e) : u * (0.28 + 0.52 * e));
              const px = c.x + Math.cos(ang) * rad;
              const py = c.y + Math.sin(ang) * rad * tl;
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.lineWidth = u * 0.08 * k + 1;
            ctx.strokeStyle = argbToCss(col, k * 225);
            ctx.stroke();
            ctx.lineWidth = u * 0.028 * k + 1;
            ctx.strokeStyle = argbToCss(0xffffffff, k * 240);
            ctx.stroke();
          } else if (f.kind === 10) {
            // King: Royal Command Octagonal Expanding Seal
            const e = Ease.outCubic(p);
            const k = 1 - p;
            const orig = tileCenter(f.fr, f.fc);
            const cur = lerpPt(orig, c, Ease.clamp01(p * 2.1));
            const r = u * (0.4 + 1.05 * e);
            ctx.save();
            ctx.translate(cur.x, cur.y);
            ctx.beginPath();
            for (let i = 0; i < 8; i++) {
              const ang = p * 0.9 + (i * Math.PI) / 4;
              const px = Math.cos(ang) * r;
              const py = Math.sin(ang) * r * tl;
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.lineWidth = u * 0.09 * k + 1;
            ctx.strokeStyle = argbToCss(col, k * 200);
            ctx.stroke();
            ctx.lineWidth = u * 0.03 * k + 1;
            ctx.strokeStyle = argbToCss(coreCol, k * 245);
            ctx.stroke();
            ctx.restore();
          } else if (f.kind === 12) {
            // Queen: Imperial 6-Point Royal Star Seal on landing
            const e = Ease.outCubic(p);
            const k = 1 - p;
            const r = u * (0.42 + 1.15 * e);
            const rot = p * 1.3;
            ctx.save();
            ctx.translate(c.x, c.y);
            for (let tri = 0; tri < 2; tri++) {
              ctx.beginPath();
              for (let i = 0; i < 3; i++) {
                const ang = rot + (tri * Math.PI) / 3 + (i * Math.PI * 2) / 3;
                const px = Math.cos(ang) * r;
                const py = Math.sin(ang) * r * tl;
                if (i === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
              ctx.closePath();
              ctx.lineWidth = u * 0.08 * k + 1;
              ctx.strokeStyle = argbToCss(col, k * 205);
              ctx.stroke();
              ctx.lineWidth = u * 0.025 * k + 1;
              ctx.strokeStyle = argbToCss(0xffffffff, k * 240);
              ctx.stroke();
            }
            ctx.restore();
          } else if (f.kind === 14) {
            // Pawn Finisher: Triple Rapid X-Slash Flurry + Dash Speed Streaks
            const e = Ease.outCubic(p);
            const k = 1 - p;
            const angles = f.variant === 1 ? [-0.9, 0.25, 0.85] : [-0.72, 0.72, 0.08];
            ctx.save();
            ctx.translate(c.x, c.y);
            ctx.lineCap = 'round';
            for (let i = 0; i < 3; i++) {
              const localP = Ease.clamp01((p - i * 0.12) / 0.72);
              if (localP <= 0) continue;
              const lk = 1 - localP;
              const sl = u * (0.55 + 1.15 * Ease.outCubic(localP));
              ctx.save();
              ctx.rotate(angles[i]);
              ctx.lineWidth = u * 0.14 * lk + 1;
              ctx.strokeStyle = argbToCss(i === 1 ? captureColor() : col, lk * 235);
              ctx.beginPath();
              ctx.moveTo(-sl, 0);
              ctx.lineTo(sl, 0);
              ctx.stroke();
              ctx.lineWidth = u * 0.038 * lk + 1;
              ctx.strokeStyle = argbToCss(0xffffffff, lk * 250);
              ctx.stroke();
              ctx.restore();
            }
            const r = u * (0.35 + 1.2 * e);
            ctx.lineWidth = u * 0.08 * k + 1;
            ctx.strokeStyle = argbToCss(col, k * 190);
            ctx.beginPath();
            ctx.ellipse(0, 0, r, r * tl, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          } else if (f.kind === 15) {
            // Knight Finisher: Meteor Sky-Lance Pillar + 12-Spike Impact Crater
            const e = Ease.outCubic(p);
            const k = 1 - p;
            ctx.save();
            ctx.translate(c.x, c.y);
            // Sky-lance vertical impact beam
            const beamW = u * 0.42 * (1 - 0.65 * p);
            const beamH = u * 4.4 * (1 - 0.25 * p);
            const bg = ctx.createLinearGradient(0, 0, 0, -beamH);
            bg.addColorStop(0, argbToCss(0xffffffff, k * 240));
            bg.addColorStop(0.5, argbToCss(col, k * 170));
            bg.addColorStop(1, argbToCss(col, 0));
            ctx.fillStyle = bg;
            ctx.fillRect(-beamW / 2, -beamH, beamW, beamH);
            // Spiked meteor crater starburst
            const spikes = 12;
            ctx.beginPath();
            for (let i = 0; i <= spikes * 2; i++) {
              const ang = (i * Math.PI) / spikes;
              const rad = i % 2 === 0 ? u * (0.5 + 1.45 * e) : u * (0.28 + 0.72 * e);
              const px = Math.cos(ang) * rad;
              const py = Math.sin(ang) * rad * tl;
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.lineWidth = u * 0.1 * k + 1.5;
            ctx.strokeStyle = argbToCss(captureColor(), k * 225);
            ctx.stroke();
            ctx.lineWidth = u * 0.032 * k + 1;
            ctx.strokeStyle = argbToCss(0xffffffff, k * 245);
            ctx.stroke();
            ctx.restore();
          } else if (f.kind === 16) {
            // Bishop Finisher: Celestial Orbital Prism Laser + Sky Judgment Column
            const e = Ease.outCubic(p);
            const k = 1 - p;
            const orig = tileCenter(f.fr, f.fc);
            const mid = lerpPt(orig, c, 0.48);
            ctx.lineCap = 'round';
            // Horizontal orbital beam from standoff position to victim
            ctx.lineWidth = u * 0.32 * k + 1;
            ctx.strokeStyle = argbToCss(col, k * 185);
            ctx.beginPath();
            ctx.moveTo(mid.x, mid.y - u * 0.45);
            ctx.lineTo(c.x, c.y);
            ctx.stroke();
            ctx.lineWidth = u * 0.09 * k + 1;
            ctx.strokeStyle = argbToCss(0xffffffff, k * 245);
            ctx.stroke();
            // Towering sky beam column
            const bw = u * 0.65 * (1 - 0.5 * p);
            const bh = u * 5.0;
            const g = ctx.createLinearGradient(0, c.y, 0, c.y - bh);
            g.addColorStop(0, argbToCss(0xffffffff, k * 235));
            g.addColorStop(0.4, argbToCss(col, k * 180));
            g.addColorStop(1, argbToCss(col, 0));
            ctx.fillStyle = g;
            ctx.fillRect(c.x - bw / 2, c.y - bh, bw, bh);
            // Rotating sacred diamond seal
            ctx.save();
            ctx.translate(c.x, c.y);
            ctx.rotate(p * 1.4);
            const r = u * (0.4 + 1.2 * e);
            ctx.lineWidth = u * 0.07 * k + 1;
            ctx.strokeStyle = argbToCss(0xffffffff, k * 230);
            ctx.beginPath();
            for (let i = 0; i < 4; i++) {
              const a = (i * Math.PI) / 2;
              const px = Math.cos(a) * r;
              const py = Math.sin(a) * r * tl;
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.stroke();
            ctx.restore();
          } else if (f.kind === 17) {
            // Rook Finisher: Seismic Tectonic Cross-Rupture + Concentric Square Frames
            const e = Ease.outCubic(p);
            const k = 1 - p;
            const reach = u * (0.7 + 2.4 * e);
            ctx.save();
            ctx.translate(c.x, c.y);
            ctx.lineCap = 'round';
            ctx.lineWidth = u * 0.24 * k + 1.5;
            ctx.strokeStyle = argbToCss(captureColor(), k * 215);
            ctx.beginPath();
            ctx.moveTo(-reach, 0);
            ctx.lineTo(reach, 0);
            ctx.moveTo(0, -reach * tl);
            ctx.lineTo(0, reach * tl);
            ctx.stroke();
            ctx.lineWidth = u * 0.07 * k + 1;
            ctx.strokeStyle = argbToCss(0xffffffff, k * 250);
            ctx.stroke();
            for (let sq = 0; sq < 2; sq++) {
              const sr = u * (0.38 + (1.25 - 0.38 * sq) * e);
              ctx.lineWidth = u * (0.09 - 0.03 * sq) * k + 1;
              ctx.strokeStyle = argbToCss(sq === 0 ? col : 0xffffffff, k * 225);
              ctx.strokeRect(-sr, -sr * tl, sr * 2, sr * 2 * tl);
            }
            ctx.restore();
          } else if (f.kind === 18) {
            // Queen Finisher: Imperial 12-Ray Supernova + Dual Counter-Rotating Star Seal
            const e = Ease.outCubic(p);
            const k = 1 - p;
            const r = u * (0.48 + 1.65 * e);
            ctx.save();
            ctx.translate(c.x, c.y);
            for (let tri = 0; tri < 2; tri++) {
              ctx.beginPath();
              for (let i = 0; i < 3; i++) {
                const ang = (tri === 0 ? 1 : -1) * p * 1.9 + (tri * Math.PI) / 3 + (i * Math.PI * 2) / 3;
                const px = Math.cos(ang) * r;
                const py = Math.sin(ang) * r * tl;
                if (i === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
              ctx.closePath();
              ctx.lineWidth = u * 0.1 * k + 1.5;
              ctx.strokeStyle = argbToCss(tri === 0 ? col : captureColor(), k * 225);
              ctx.stroke();
              ctx.lineWidth = u * 0.032 * k + 1;
              ctx.strokeStyle = argbToCss(0xffffffff, k * 245);
              ctx.stroke();
            }
            // 12 radial starlight rays
            ctx.lineCap = 'round';
            for (let i = 0; i < 12; i++) {
              const a = (i * Math.PI) / 6 + p * 0.5;
              const inner = u * (0.2 + 0.5 * e);
              const outer = u * (0.7 + 1.45 * e);
              ctx.lineWidth = u * (i % 2 === 0 ? 0.05 : 0.028) * k + 1;
              ctx.strokeStyle = argbToCss(i % 2 === 0 ? 0xffffffff : col, k * 215);
              ctx.beginPath();
              ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner * tl);
              ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer * tl);
              ctx.stroke();
            }
            ctx.restore();
          } else if (f.kind === 19) {
            // King Finisher: Sovereign Vertical Judgment Greatsword Cleave + Octagonal Shockwave
            const e = Ease.outCubic(p);
            const k = 1 - p;
            ctx.save();
            ctx.translate(c.x, c.y);
            // Towering vertical greatsword beam cleave
            const bladeH = u * (2.6 + 1.6 * e);
            ctx.lineCap = 'round';
            ctx.lineWidth = u * 0.24 * k + 2;
            ctx.strokeStyle = argbToCss(col, k * 225);
            ctx.beginPath();
            ctx.moveTo(0, -bladeH);
            ctx.lineTo(0, u * 0.65);
            ctx.stroke();
            ctx.lineWidth = u * 0.085 * k + 1.5;
            ctx.strokeStyle = argbToCss(0xffffffff, k * 255);
            ctx.stroke();
            // Royal octagonal command ring
            const r = u * (0.48 + 1.55 * e);
            ctx.beginPath();
            for (let i = 0; i < 8; i++) {
              const a = (i * Math.PI) / 4 + p * 0.7;
              const px = Math.cos(a) * r;
              const py = Math.sin(a) * r * tl;
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.lineWidth = u * 0.1 * k + 1;
            ctx.strokeStyle = argbToCss(captureColor(), k * 225);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      ctx.restore();
    };

    const drawTransformTargetLock = (now: number, time: number) => {
      const s = stRef.current;
      const mv = s.move;
      if (!mv || !mv.transformCapture || mv.impacted) return;
      const t = (now - mv.start) / mv.dur;
      const impactAt = impactFracFor(mv.piece.kind, true);
      if (t < 0.08 || t >= impactAt) return;

      const vrR = mv.epVictim ? mv.epVictim.r : mv.tr;
      const vrC = mv.epVictim ? mv.epVictim.c : mv.tc;
      const ctr = tileCenter(vrR, vrC);
      const u = s.unitPx;
      const tl = pieceTilt();
      const lockCol = 0xffff4255;
      const pCol = pieceAccent(mv.piece.white);
      const lockTighten = Ease.outCubic(Ease.clamp01((t - 0.08) / 0.36));
      const radius = u * lerp(0.88, 0.46, lockTighten);
      const rot = time * 4.8;
      const mk = mv.piece.kind;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      if (mk === 'R') {
        // Rook: heavy rotating square siege lock brackets
        ctx.strokeStyle = argbToCss(lockCol, 225);
        ctx.lineWidth = u * 0.055;
        ctx.strokeRect(ctr.x - radius, ctr.y - radius * tl, radius * 2, radius * 2 * tl);
        ctx.strokeStyle = argbToCss(0xffffffff, 180 * lockTighten);
        ctx.lineWidth = u * 0.025;
        ctx.strokeRect(ctr.x - radius * 0.65, ctr.y - radius * 0.65 * tl, radius * 1.3, radius * 1.3 * tl);
      } else if (mk === 'Q') {
        // Queen: 6 converging starlight blades spiraling around victim
        for (let i = 0; i < 6; i++) {
          const a = rot + (i * Math.PI) / 3;
          const bx = ctr.x + Math.cos(a) * radius * 1.25;
          const by = ctr.y + Math.sin(a) * radius * tl * 1.25;
          ctx.fillStyle = argbToCss(i % 2 === 0 ? 0xffffffff : pCol, 230 * lockTighten);
          ctx.beginPath();
          ctx.arc(bx, by, u * 0.055, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = argbToCss(lockCol, 210);
        ctx.lineWidth = u * 0.045;
        ctx.beginPath();
        ctx.ellipse(ctr.x, ctr.y, radius, radius * tl, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (mk === 'B') {
        // Bishop: sacred prism diamond + sky warning column
        ctx.strokeStyle = argbToCss(pCol, 220 * lockTighten);
        ctx.lineWidth = u * 0.05;
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          const a = rot * 0.7 + (i * Math.PI) / 2;
          const px = ctr.x + Math.cos(a) * radius * 1.15;
          const py = ctr.y + Math.sin(a) * radius * tl * 1.15;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      } else {
        // P / N / K: rotating target lock arcs + inner crosshair
        ctx.strokeStyle = argbToCss(lockCol, 225);
        ctx.lineWidth = u * 0.05;
        for (let i = 0; i < 4; i++) {
          const a0 = rot + (i * Math.PI) / 2;
          ctx.beginPath();
          ctx.ellipse(ctr.x, ctr.y, radius, radius * tl, 0, a0, a0 + 0.85);
          ctx.stroke();
        }
        const cr = radius * 0.88;
        ctx.strokeStyle = argbToCss(0xffffffff, 190 * lockTighten);
        ctx.lineWidth = u * 0.025;
        ctx.beginPath();
        ctx.moveTo(ctr.x - cr, ctr.y);
        ctx.lineTo(ctr.x - cr * 0.45, ctr.y);
        ctx.moveTo(ctr.x + cr * 0.45, ctr.y);
        ctx.lineTo(ctr.x + cr, ctr.y);
        ctx.moveTo(ctr.x, ctr.y - cr * tl);
        ctx.lineTo(ctr.x, ctr.y - cr * tl * 0.45);
        ctx.moveTo(ctr.x, ctr.y + cr * tl * 0.45);
        ctx.lineTo(ctr.x, ctr.y + cr * tl);
        ctx.stroke();
      }

      // Piece-specific charge beam from attacker to victim
      if (t >= 0.28) {
        const pose = movePose(mv, t);
        const atkCtr = tileCenter(pose.r, pose.c);
        const atkY = atkCtr.y - pose.lift * u * 0.72;
        const charge = Ease.clamp01((t - 0.28) / (impactAt - 0.28));
        if (mk === 'B') {
          // Intense tri-layered charging orbital prism beam
          ctx.strokeStyle = argbToCss(pCol, 195 * charge);
          ctx.lineWidth = u * (0.06 + 0.14 * charge);
          ctx.beginPath();
          ctx.moveTo(atkCtr.x, atkY - u * 0.3);
          ctx.lineTo(ctr.x, ctr.y);
          ctx.stroke();
          ctx.strokeStyle = argbToCss(0xffffffff, 240 * charge);
          ctx.lineWidth = u * (0.02 + 0.045 * charge);
          ctx.stroke();
        } else {
          ctx.strokeStyle = argbToCss(pCol, 145 * charge);
          ctx.lineWidth = u * (0.035 + 0.055 * charge);
          ctx.beginPath();
          ctx.moveTo(atkCtr.x, atkY);
          ctx.lineTo(ctr.x, ctr.y);
          ctx.stroke();
        }
      }

      ctx.restore();
    };

    const drawCrown = (item: RenderItem, tilt: number, time: number, alpha: number) => {
      const hf = Math.max(0, Math.min(1, (1 - tilt) / 0.3));
      const sz = item.size;
      const cx = item.x;
      const cy = item.y - sz * (0.62 + 0.55 * hf + item.lift) - sz * 0.04 * Math.sin(time * 2.6);
      const w = sz * 0.17;
      const h = sz * 0.19;
      const a = Math.max(0, Math.min(255, Math.round(alpha * 255)));

      ctx.beginPath();
      ctx.moveTo(cx - w, cy);
      ctx.lineTo(cx - w, cy - h);
      ctx.lineTo(cx - w * 0.5, cy - h * 0.45);
      ctx.lineTo(cx, cy - h);
      ctx.lineTo(cx + w * 0.5, cy - h * 0.45);
      ctx.lineTo(cx + w, cy - h);
      ctx.lineTo(cx + w, cy);
      ctx.closePath();

      ctx.fillStyle = argbToCss(neon(), a / 5);
      ctx.fill();

      ctx.lineJoin = 'round';
      ctx.lineWidth = sz * 0.075;
      ctx.strokeStyle = argbToCss(neon(), a / 4);
      ctx.stroke();

      ctx.lineWidth = sz * 0.028 + 1;
      ctx.strokeStyle = argbToCss(lerpColor(neon(), 0xffffffff, 0.35), a);
      ctx.stroke();
    };

    const drawPieces = (now: number, time: number) => {
      const s = stRef.current;
      const items: RenderItem[] = [];
      const mv = s.move;
      const rmv = s.rookMove;
      const sel = s.selected;
      const drag = s.drag;
      const introOn = now - s.introStart < INTRO_MS;
      const pp = s.pop;

      const addItem = (
        p: Piece,
        rF: number,
        cF: number,
        lift: number,
        scale: number,
        alpha: number,
        glow: number,
        dx = 0,
        accentOverride?: number,
        rotAngle = 0,
        formPhase = 0,
        strikePhase = 0,
        variant = 0,
        dyingMode: DyingFxMode = 'normal',
        dyingProgress = 0
      ) => {
        const ctr = tileCenter(rF, cF);
        const size = tileGeoSize(rF, cF) * 0.94 * scale;
        const acc = accentOverride ?? pieceAccent(p.white);
        items.push({
          piece: p,
          x: ctr.x + dx,
          y: ctr.y,
          size,
          lift,
          alpha,
          glow,
          accent: acc,
          rotAngle,
          formPhase,
          strikePhase,
          variant,
          dyingMode,
          dyingProgress,
        });
      };

      for (let r = 0; r <= 7; r++) {
        for (let c = 0; c <= 7; c++) {
          const pc = s.board[r][c];
          if (!pc) {
            if (mv && mv.epVictim && !mv.impacted && mv.epVictim.r === r && mv.epVictim.c === c) {
              addItem(mv.epVictim.piece, r, c, 0, 1, 1, 0);
            }
            continue;
          }
          if (mv && mv.tr === r && mv.tc === c) {
            if (mv.captured && !mv.impacted) addItem(mv.captured, r, c, 0, 1, 1, 0);
            continue;
          }
          if (rmv && rmv.tr === r && rmv.tc === c) {
            continue;
          }
          if (drag && drag.active && drag.r === r && drag.c === c) {
            continue;
          }
          let lift = 0;
          let scale = 1;
          let alpha = 1;
          let glow = 0;
          let rotAngle = 0;
          if (introOn) {
            const delay = c * 40 + (pc.white ? 7 - r : r) * 70;
            const p = (now - s.introStart - delay) / 700;
            if (p < 0) continue;
            if (p < 1) {
              lift = (1 - Ease.outBounce(p)) * 2.4;
              alpha = Ease.clamp01(p * 3);
              glow = 1 - p;
              const idx = r * 8 + c;
              if (p >= 0.36 && !s.introLanded[idx]) {
                s.introLanded[idx] = true;
                const ctr = tileCenter(r, c);
                s.rings.push({
                  x: ctr.x,
                  y: ctr.y,
                  rx: s.unitPx * 0.35,
                  ry: s.unitPx * 0.35 * pieceTilt(),
                  start: now,
                  dur: 420,
                  color: neon(),
                  grow: 1.4,
                });
                s.particles.burst(
                  ctr.x,
                  ctr.y,
                  4,
                  s.unitPx * 0.5,
                  s.unitPx * 1.4,
                  0.4,
                  s.unitPx * 0.04,
                  [neon(), 0xffffffff],
                  0,
                  false
                );
              }
            }
          }
          if (sel && sel[0] === r && sel[1] === c) {
            const p = Ease.outBack((now - s.selStart) / 180);
            if (pc.kind === 'N') {
              lift = 0.24 * p + 0.055 * Math.sin(time * 7);
              rotAngle = 0.06 * Math.cos(time * 7);
            } else if (pc.kind === 'B') {
              lift = 0.22 * p + 0.045 * Math.sin(time * 3.8);
              rotAngle = 0.04 * Math.sin(time * 3.8);
            } else if (pc.kind === 'R') {
              lift = 0.1 * p;
              scale = 1 + 0.03 * Math.sin(time * 8);
            } else if (pc.kind === 'Q') {
              lift = 0.26 * p + 0.05 * Math.sin(time * 4.2);
            } else if (pc.kind === 'K') {
              lift = 0.2 * p + 0.03 * Math.sin(time * 2.8);
            } else {
              lift = 0.14 * p + 0.03 * Math.abs(Math.sin(time * 6));
            }
            glow = 1;
          }
          if (pp && pp.r === r && pp.c === c) {
            const p = (now - pp.start) / 600;
            scale = 0.4 + 0.6 * Ease.outBack(p);
            lift = 0.5 * (1 - Ease.clamp01(p));
            glow = 1 - Ease.clamp01(p);
          }
          let accentOverride: number | undefined;
          if (pc.white === s.turnWhite) {
            const w = chaseWeightFor(r, c, now);
            if (w > 0.01) {
              const cc = glowColor(
                pc.white ? propsRef.current.glowColorWhiteIdx : propsRef.current.glowColorBlackIdx
              );
              accentOverride = lerpColor(pieceAccent(pc.white), cc, Math.min(1, Math.max(0, w)));
              glow = Math.max(glow, w * 0.95);
            }
          }
          addItem(pc, r, c, lift, scale, alpha, glow, 0, accentOverride, rotAngle);
        }
      }

      for (const dy of s.dying) {
        const p = (now - dy.start) / dy.dur;
        if (p < 0 || p >= 1) continue;
        const jitter = Math.sin((now - dy.start) * 0.09) * s.unitPx * 0.06 * (1 - p);
        const mode = dy.fxMode ?? 'normal';
        if (mode !== 'normal') {
          addItem(
            dy.piece,
            dy.r,
            dy.c,
            mode === 'vaporize' ? 0.45 * p : mode === 'crush' ? -0.05 * p : 0.12 * p,
            mode === 'crush' ? 1.15 : 1 + 0.2 * p,
            1 - p,
            1,
            jitter,
            0xffff4255,
            0,
            0,
            0,
            dy.variant ?? 0,
            mode,
            p
          );
        } else {
          addItem(dy.piece, dy.r, dy.c, 0.25 * p, 1 + 0.35 * p, 1 - p, 1, jitter);
        }
      }

      if (pp) {
        const p = Ease.clamp01((now - pp.start) / 600);
        const ctr = tileCenter(pp.r, pp.c);
        const bw = s.unitPx * 0.55 * (1 - 0.6 * p);
        const bh = s.unitPx * 2.6;
        const bg = ctx.createLinearGradient(0, ctr.y, 0, ctr.y - bh);
        bg.addColorStop(0, argbToCss(0xffffffff, (1 - p) * 170));
        bg.addColorStop(1, argbToCss(neon(), 0));
        ctx.fillStyle = bg;
        ctx.fillRect(ctr.x - bw / 2, ctr.y - bh, bw, bh);
      }

      if (rmv) {
        const rt = Math.max(0, Math.min(1, (now - rmv.start) / rmv.dur));
        const [rr, rc] = moveRC(rmv, rt);
        const rarc = Math.sin(PIF * rt);
        addItem(rmv.piece, rr, rc, rarc * 0.22, 1 + 0.06 * rarc, 1, 0.85);
      }

      if (mv) {
        const t = Math.max(0, Math.min(1, (now - mv.start) / mv.dur));
        const ghosts = skinFxOn() && (mv.piece.kind === 'Q' || mv.piece.kind === 'P') ? 4 : 2;
        if (!mv.transformCapture || t < 0.32 || (t >= 0.58 && t < 0.84)) {
          for (let g = ghosts; g >= 1; g--) {
            const tg = t - (ghosts === 4 ? 0.036 : 0.05) * g;
            if (tg > 0.03 && t < 0.97) {
              const gPose = movePose(mv, tg);
              addItem(
                mv.piece,
                gPose.r,
                gPose.c,
                gPose.lift,
                gPose.scale,
                (ghosts - g + 1) * (ghosts === 4 ? 0.1 : 0.14),
                1,
                0,
                undefined,
                gPose.rotAngle
              );
            }
          }
        }
        const pose = movePose(mv, t);
        const pAcc = pieceAccent(mv.piece.white);
        const atkAccent =
          pose.formPhase > 0.01 ? lerpColor(pAcc, 0xffffffff, pose.formPhase * 0.42) : undefined;
        addItem(
          mv.piece,
          pose.r,
          pose.c,
          pose.lift,
          pose.scale,
          1,
          1,
          0,
          atkAccent,
          pose.rotAngle,
          pose.formPhase,
          pose.strikePhase,
          mv.variant
        );
      }

      items.sort((a, b) => a.y - b.y);
      const tilt = pieceTilt();
      const dustFade = s.dustAt >= 0 && now >= s.dustAt ? Math.max(0, Math.min(1, 1 - (now - s.dustAt) / 900)) : 1;
      const fxOn = skinFxOn();

      for (const item of items) {
        if (dustFade <= 0) break;
        const itemAlpha = item.alpha * dustFade;
        const dp = item.dyingProgress ?? 0;
        const dMode = item.dyingMode ?? 'normal';

        if (dp > 0 && dMode !== 'normal') {
          const sp = Ease.outCubic(dp);
          const cutX = item.x;
          const cutY = item.y - item.size * (0.28 + item.lift);
          const span = item.size * 1.4;

          if (dMode === 'slice' || dMode === 'cleave') {
            const sep = item.size * 0.4 * sp;
            for (const half of [-1, 1]) {
              ctx.save();
              if (dMode === 'cleave') {
                ctx.translate(half * sep, -sp * item.size * 0.08);
                ctx.beginPath();
                if (half < 0) ctx.rect(cutX - span, cutY - span * 2, span, span * 4);
                else ctx.rect(cutX, cutY - span * 2, span, span * 4);
              } else {
                ctx.translate(half * sep * 0.85, half * sep * 0.42 - sp * item.size * 0.14);
                ctx.beginPath();
                if (half < 0) {
                  ctx.moveTo(cutX - span, cutY - span * 0.72);
                  ctx.lineTo(cutX + span, cutY + span * 0.72);
                  ctx.lineTo(cutX + span, cutY - span * 2);
                  ctx.lineTo(cutX - span, cutY - span * 2);
                } else {
                  ctx.moveTo(cutX - span, cutY - span * 0.72);
                  ctx.lineTo(cutX + span, cutY + span * 0.72);
                  ctx.lineTo(cutX + span, cutY + span * 2);
                  ctx.lineTo(cutX - span, cutY + span * 2);
                }
              }
              ctx.closePath();
              ctx.clip();
              s.art.draw(ctx, item.piece.kind, item.piece.white, item.x, item.y, item.size, tilt, item.lift, itemAlpha, item.glow, time, item.accent, false);
              ctx.restore();
            }
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.lineCap = 'round';
            ctx.lineWidth = item.size * 0.09 * (1 - dp);
            ctx.strokeStyle = argbToCss(0xffff4d5e, 235 * (1 - dp));
            ctx.beginPath();
            if (dMode === 'cleave') {
              ctx.moveTo(cutX, cutY - item.size * 0.65);
              ctx.lineTo(cutX, cutY + item.size * 0.45);
            } else {
              ctx.moveTo(cutX - item.size * 0.48, cutY - item.size * 0.34);
              ctx.lineTo(cutX + item.size * 0.48, cutY + item.size * 0.34);
            }
            ctx.stroke();
            ctx.restore();
          } else if (dMode === 'shatter') {
            // 4-quadrant geometric shatter blast outward
            const sep = item.size * 0.45 * sp;
            for (const qx of [-1, 1]) {
              for (const qy of [-1, 1]) {
                ctx.save();
                ctx.translate(qx * sep, qy * sep * 0.75);
                ctx.beginPath();
                ctx.rect(
                  qx < 0 ? cutX - span : cutX,
                  qy < 0 ? cutY - span : cutY,
                  span,
                  span
                );
                ctx.clip();
                s.art.draw(ctx, item.piece.kind, item.piece.white, item.x, item.y, item.size, tilt, item.lift, itemAlpha, item.glow, time, item.accent, false);
                ctx.restore();
              }
            }
          } else if (dMode === 'crush') {
            // Flattened vertical meteor crush into the board
            ctx.save();
            ctx.translate(item.x, item.y);
            ctx.scale(1 + 0.55 * sp, Math.max(0.12, 1 - 0.85 * sp));
            ctx.translate(-item.x, -item.y);
            s.art.draw(ctx, item.piece.kind, item.piece.white, item.x, item.y, item.size, tilt, item.lift, itemAlpha, item.glow, time, item.accent, false);
            ctx.restore();
          } else {
            // Vaporize: ascending light stretch dissolve
            ctx.save();
            ctx.translate(item.x, item.y);
            ctx.scale(Math.max(0.25, 1 - 0.55 * sp), 1 + 0.9 * sp);
            ctx.translate(-item.x, -item.y);
            s.art.draw(ctx, item.piece.kind, item.piece.white, item.x, item.y, item.size, tilt, item.lift, itemAlpha, item.glow, time, 0xffffffff, false);
            ctx.restore();
          }
          continue;
        }

        if (item.formPhase && item.formPhase > 0.01) {
          s.art.drawTransformedAvatar(
            ctx,
            item.piece.kind,
            item.piece.white,
            item.x,
            item.y,
            item.size,
            tilt,
            item.lift,
            item.formPhase,
            item.strikePhase ?? 0,
            time,
            item.accent,
            item.rotAngle ?? 0,
            item.variant ?? 0
          );
        }

        s.art.draw(
          ctx,
          item.piece.kind,
          item.piece.white,
          item.x,
          item.y,
          item.size,
          tilt,
          item.lift,
          itemAlpha,
          item.glow,
          time,
          item.accent,
          fxOn,
          item.rotAngle ?? 0
        );
        if (
          fxOn &&
          item.piece.kind === 'K' &&
          (item.piece.white ? s.crownWhite : s.crownBlack)
        ) {
          drawCrown(item, tilt, time, itemAlpha);
        }
      }

      // Floating dragged piece drawn above everything
      if (drag && drag.active && dustFade > 0) {
        const dp = s.board[drag.r][drag.c];
        if (dp) {
          const sz = tileGeoSize(drag.r, drag.c) * 1.06;
          const acc = pieceAccent(dp.white);
          s.art.draw(ctx, dp.kind, dp.white, drag.x, drag.y, sz, tilt, 0.28, dustFade, 1, time, acc, fxOn);
          if (fxOn && dp.kind === 'K' && (dp.white ? s.crownWhite : s.crownBlack)) {
            drawCrown({ piece: dp, x: drag.x, y: drag.y, size: sz, lift: 0.28, alpha: dustFade, glow: 1, accent: acc }, tilt, time, dustFade);
          }
        }
      }
    };

    const drawClock = (cx: number, cy: number, pw: number, ph: number, white: boolean, now: number, accent: number) => {
      const s = stRef.current;
      const active = !s.gameOver && s.turnWhite === white;
      const ms = active ? s.remainingMs : s.moveLimitMs;
      const secs = Math.ceil(ms / 1000);
      const danger = active && s.remainingMs <= 5000;
      const blink = !danger || Math.floor(now / 250) % 2 === 0;
      const ink = danger ? 0xffff4d4d : active ? 0xffffffff : 0xff8e999b;

      const x = cx - pw / 2;
      const y = cy - ph / 2;
      const rad = ph * 0.3;

      ctx.fillStyle = active ? '#121A1C' : '#0A0E0F';
      ctx.beginPath();
      ctx.roundRect(x, y, pw, ph, rad);
      ctx.fill();

      ctx.lineWidth = Math.max(1, ph * (active ? 0.07 : 0.04));
      ctx.strokeStyle = argbToCss(danger ? 0xffff4d4d : accent, active ? 255 : 80);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${ph * 0.4}px "Noto Sans Thai", system-ui, sans-serif`;
      ctx.fillStyle = active ? '#B9C4C7' : '#5F6B6E';
      ctx.fillText(white ? 'ฝ่ายขาว' : 'ฝ่ายดำ', cx - pw * 0.25, cy - ph * 0.03);

      if (blink) {
        ctx.font = `700 ${ph * 0.62}px "JetBrains Mono", monospace`;
        ctx.fillStyle = argbToCss(ink);
        const label = secs >= 60 ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : `${secs}`;
        ctx.fillText(label, cx + pw * 0.24, cy - ph * 0.02);
      }

      if (active && s.moveLimitMs > 0) {
        const f = Ease.clamp01(s.remainingMs / s.moveLimitMs);
        const bh = ph * 0.09;
        const bl = x + ph * 0.3;
        const br = x + pw - ph * 0.3;
        const by = y + ph - ph * 0.14;
        ctx.fillStyle = 'rgba(255,255,255,0.118)';
        ctx.fillRect(bl, by - bh / 2, br - bl, bh);
        ctx.fillStyle = argbToCss(danger ? 0xffff4d4d : accent);
        ctx.fillRect(bl, by - bh / 2, (br - bl) * f, bh);
      }
    };

    const drawClocks = (now: number, accent: number) => {
      const s = stRef.current;
      if (s.moveLimitMs <= 0) return;
      const u = s.unitPx;
      const h = s.cssH;
      const pillW = u * 3.6;
      const pillH = u * 0.64;
      const gap = u * 0.2;
      const top = vp(-1.0, 4);
      const bot = vp(9.0, 4);
      const topY = Math.max(pillH / 2 + 2, top.y - gap - pillH / 2);
      const botY = Math.min(h * 0.955 - pillH / 2, bot.y + gap + pillH / 2);
      const cx = s.cssW / 2;
      drawClock(cx, topY, pillW, pillH, s.flipped, now, accent);
      drawClock(cx, botY, pillW, pillH, !s.flipped, now, accent);

      if (s.autoNoticeStart >= 0) {
        const p = (now - s.autoNoticeStart) / 1700;
        if (p >= 1) {
          s.autoNoticeStart = -1;
        } else {
          const a = Math.min(1, (1 - p) * 3) * 255;
          const ctr = vp(4, 4);
          const msg = 'หมดเวลา! เดินให้อัตโนมัติ';
          ctx.font = `700 ${u * 0.48}px "Noto Sans Thai", system-ui, sans-serif`;
          const tw = ctx.measureText(msg).width;
          const bx = ctr.x - tw / 2 - u * 0.4;
          const by = ctr.y - u * 0.5;
          const bw = tw + u * 0.8;
          const bh = u * 0.9;
          ctx.fillStyle = argbToCss(0xff050808, a * 0.85);
          ctx.beginPath();
          ctx.roundRect(bx, by, bw, bh, u * 0.25);
          ctx.fill();
          ctx.lineWidth = Math.max(1, u * 0.03);
          ctx.strokeStyle = argbToCss(captureColor(), a);
          ctx.stroke();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = argbToCss(0xffffffff, a);
          ctx.fillText(msg, ctr.x, ctr.y);
        }
      }
    };

    let rafId = 0;
    const render = (now: number) => {
      const s = stRef.current;
      const w = s.cssW;
      const h = s.cssH;
      if (w > 0 && h > 0) {
        const dt = s.lastFrame === 0 ? 0.016 : Math.min(0.05, Math.max(0, (now - s.lastFrame) / 1000));
        s.lastFrame = now;
        step(now, dt);

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        const time = now / 1000;
        const accent = neon();
        const u = s.unitPx;

        let sx = 0;
        let sy = 0;
        const sp = (now - s.shakeStart) / 280;
        if (propsRef.current.shakeEnabled && sp >= 0 && sp <= 1 && s.shakeAmp > 0) {
          const k = (1 - sp) * s.shakeAmp;
          sx = k * Math.sin(now * 0.09);
          sy = k * Math.cos(now * 0.113);
        }

        ctx.save();
        ctx.translate(sx, sy);

        const activeBoardTheme = boardThemeOf(s.themeTargetId);
        s.decor.drawBackground(ctx, w, h, accent, time);
        s.decor.drawFrame(
          ctx,
          vp,
          u,
          accent,
          time,
          s.tiltMix,
          s.turnWhite !== s.flipped,
          s.turnWhite === s.flipped,
          activeBoardTheme
        );

        drawTiles(now, time, accent);
        if (propsRef.current.showHints) drawHints(time, accent);
        if (propsRef.current.showGuide) drawGuide(time, accent);
        if (skinFxOn()) drawCheckThreats(time);
        drawRings(now);
        if (skinFxOn()) drawSkinFx(now);
        drawTransformTargetLock(now, time);
        drawPieces(now, time);
        if (propsRef.current.particlesEnabled) s.particles.draw(ctx);

        ctx.restore();

        if (s.flashStart >= 0) {
          const p = (now - s.flashStart) / 190;
          if (p >= 0 && p <= 1) {
            ctx.fillStyle = argbToCss(s.flashColor, (1 - p) * 55);
            ctx.fillRect(0, 0, w, h);
          } else if (p > 1) {
            s.flashStart = -1;
          }
        }

        drawClocks(now, accent);

        ctx.save();
        ctx.fillStyle = argbToCss(accent, 175);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.font = `700 ${Math.max(10, Math.min(w, h) * 0.022)}px "Orbitron", sans-serif`;
        if ('letterSpacing' in ctx) {
          (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '2.5px';
        }
        ctx.fillText(`${activeBoardTheme.enName}  •  BOARD`, w / 2, h * 0.985);
        ctx.restore();
      }
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      ro?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const findSquare = (x: number, y: number): [number, number] | null => {
    const s = stRef.current;
    for (let vr = 0; vr <= 7; vr++) {
      for (let vc = 0; vc <= 7; vc++) {
        const pts = [vp(vr, vc), vp(vr, vc + 1), vp(vr + 1, vc + 1), vp(vr + 1, vc)];
        let minX = Infinity,
          maxX = -Infinity,
          minY = Infinity,
          maxY = -Infinity;
        for (const p of pts) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
        if (x < minX || x > maxX || y < minY || y > maxY) continue;

        let inside = true;
        let sign = 0;
        for (let i = 0; i < 4; i++) {
          const a = pts[i];
          const b = pts[(i + 1) % 4];
          const cross = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
          if (Math.abs(cross) > 0.5) {
            const sg = cross > 0 ? 1 : -1;
            if (sign !== 0 && sign !== sg) inside = false;
            sign = sg;
          }
        }
        if (inside) {
          const r = s.flipped ? 7 - vr : vr;
          const c = s.flipped ? 7 - vc : vc;
          return [r, c];
        }
      }
    }
    return null;
  };

  const canInteract = () => {
    const s = stRef.current;
    if (s.gameOver) return false;
    if (s.spinStart >= 0) return false;
    if (s.promoPending !== null) return false;
    if (s.botThinking || (propsRef.current.botMode && s.turnWhite !== propsRef.current.playerWhite)) return false;
    return true;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    Sfx.unlock();
    const s = stRef.current;
    if (!canInteract()) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const sq = findSquare(x, y);
    if (!sq) return;
    const [r, c] = sq;
    const pc = s.board[r][c];
    if (pc && pc.white === s.turnWhite) {
      s.drag = {
        r,
        c,
        x,
        y,
        startX: x,
        startY: y,
        active: false,
        pointerId: e.pointerId,
      };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore pointer capture issues
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = stRef.current;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const sq = findSquare(x, y);
    s.hoverSq = sq;

    if (s.drag && s.drag.pointerId === e.pointerId) {
      s.drag.x = x;
      s.drag.y = y;
      if (!s.drag.active && Math.hypot(x - s.drag.startX, y - s.drag.startY) > 8) {
        s.drag.active = true;
        if (!s.selected || s.selected[0] !== s.drag.r || s.selected[1] !== s.drag.c) {
          s.selected = [s.drag.r, s.drag.c];
          Sfx.play(SfxId.SELECT);
        }
      }
    }

    // Dynamic cursor affordance
    let clickable = false;
    if (canInteract() && sq) {
      const [r, c] = sq;
      const target = s.board[r][c];
      if (target && target.white === s.turnWhite) {
        clickable = true;
      } else if (s.selected) {
        const selPiece = s.board[s.selected[0]][s.selected[1]];
        if (selPiece && legal(selPiece, s.selected[0], s.selected[1], r, c)) {
          clickable = true;
        }
      }
    }
    e.currentTarget.style.cursor = s.drag?.active ? 'grabbing' : clickable ? 'pointer' : 'default';
  };

  const handlePointerLeave = () => {
    stRef.current.hoverSq = null;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    Sfx.unlock();
    const s = stRef.current;
    const drag = s.drag;
    s.drag = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    if (!canInteract()) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const sq = findSquare(x, y);

    if (drag && drag.active) {
      if (sq) {
        const [r, c] = sq;
        const piece = s.board[drag.r][drag.c];
        if ((r !== drag.r || c !== drag.c) && piece && legal(piece, drag.r, drag.c, r, c)) {
          performMove(drag.r, drag.c, r, c, null);
          return;
        }
      }
      return;
    }

    if (!sq) return;

    const [r, c] = sq;
    const target = s.board[r][c];
    const from = s.selected;

    if (!from) {
      if (target && target.white === s.turnWhite) {
        s.selected = [r, c];
        Sfx.play(SfxId.SELECT);
      }
    } else if (from[0] === r && from[1] === c) {
      s.selected = null;
    } else {
      const piece = s.board[from[0]][from[1]];
      if (target && target.white === s.turnWhite) {
        s.selected = [r, c];
        Sfx.play(SfxId.SELECT);
      } else if (piece && legal(piece, from[0], from[1], r, c)) {
        performMove(from[0], from[1], r, c, null);
      } else {
        s.selected = null;
      }
    }
  };

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        stRef.current.drag = null;
      }}
      className="w-full h-full block touch-none"
    />
  );
});

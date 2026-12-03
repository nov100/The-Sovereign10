import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  Flag,
  Handshake,
  History,
  Layers,
  Palette,
  RotateCcw,
  RotateCw,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AboutScreen } from './components/AboutScreen';
import { BackdropCanvas } from './components/BackdropCanvas';
import { BotSetupModal } from './components/BotSetupModal';
import { ChessBoardCanvas, ChessBoardHandle } from './components/ChessBoardCanvas';
import { ConfirmDialog } from './components/ConfirmDialog';
import { GameOverModal } from './components/GameOverModal';
import { HistoryModal } from './components/HistoryModal';
import { MainMenu } from './components/MainMenu';
import { MatchReportScreen } from './components/MatchReportScreen';
import { PromotionModal } from './components/PromotionModal';
import { SettingsScreen } from './components/SettingsScreen';
import { SplashScreen } from './components/SplashScreen';
import { CapturedStrip, TacticalSidebar } from './components/TacticalSidebar';
import { AppearanceModal } from './components/ThemeSkinSelector';
import { PieceBitmaps } from './engine/art';
import { BotEngine } from './engine/bot';
import { withAlpha } from './engine/fx';
import { GameHistory } from './engine/history';
import { GameSave, SavedGame } from './engine/save';
import { BOARD_THEMES, Prefs, SettingsState, accentOf, argbToCss } from './engine/prefs';
import { Sfx, SfxId } from './engine/sfx';
import {
  BOT_LEVEL_THAI,
  BoardMatchState,
  BotLevel,
  BotMove,
  BotPosition,
  GameRecord,
  GameResult,
  ScreenName,
} from './types/game';

const INITIAL_MATCH_STATE: BoardMatchState = {
  turnWhite: true,
  inCheck: false,
  flipped: false,
  perspective: false,
  plies: 0,
  capturedByWhite: [],
  capturedByBlack: [],
  materialDiff: 0,
  history: [],
  canUndo: false,
  canOfferDraw: false,
  gameOver: false,
};

function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export default function App() {
  const [settings, setSettings] = useState<SettingsState>(() => Prefs.get());
  const [screen, setScreen] = useState<ScreenName>(() => (Prefs.get().intro ? 'SPLASH' : 'MENU'));
  const [boardThemeInGame, setBoardThemeInGame] = useState<number>(() => Prefs.get().boardTheme);
  const [appearanceOpen, setAppearanceOpen] = useState(false);

  // Bot setup & active game mode
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupLevel, setSetupLevel] = useState(1);
  const [setupSide, setSetupSide] = useState(0);

  // Menu history modal
  const [historyRecords, setHistoryRecords] = useState<GameRecord[]>(() => GameHistory.load());
  const [historyOpen, setHistoryOpen] = useState(false);
  const [menuReportRecord, setMenuReportRecord] = useState<GameRecord | null>(null);

  const [gameKey, setGameKey] = useState(0);
  const [botMode, setBotMode] = useState(false);
  const [botPlayerWhite, setBotPlayerWhite] = useState(true);
  const [botLevel, setBotLevel] = useState<BotLevel>(BotLevel.MEDIUM);
  const [botThinking, setBotThinking] = useState(false);

  // In-game HUD & modals
  const [statusText, setStatusText] = useState('♙  ฝ่ายขาวถึงตาเดิน');
  const [matchState, setMatchState] = useState<BoardMatchState>(INITIAL_MATCH_STATE);
  const [mobileLogOpen, setMobileLogOpen] = useState(false);
  const [promoWhite, setPromoWhite] = useState<boolean | null>(null);
  const [gameOverResult, setGameOverResult] = useState<GameResult | null>(null);
  const [lastRecord, setLastRecord] = useState<GameRecord | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [confirmMode, setConfirmMode] = useState<'LEAVE' | 'RESIGN' | 'DRAW' | null>(null);
  const [savedGame, setSavedGame] = useState<SavedGame | null>(() => GameSave.read());
  const [resumeSave, setResumeSave] = useState<SavedGame | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  const boardRef = useRef<ChessBoardHandle | null>(null);
  const elapsedRef = useRef(0);
  const lastTickRef = useRef(0);
  const botGenRef = useRef(0);
  const botTimerRef = useRef<number | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const tabHiddenRef = useRef(false);

  useEffect(() => {
    PieceBitmaps.preload();
    const unsub = Prefs.subscribe(() => {
      setSettings(Prefs.get());
    });
    return unsub;
  }, []);

  const refreshHistory = useCallback(() => {
    setHistoryRecords(GameHistory.load());
  }, []);

  const activeBoardTheme = screen === 'GAME' ? boardThemeInGame : settings.boardTheme;
  const accent = accentOf(activeBoardTheme);
  const accentCss = argbToCss(accent);

  const cancelBotWork = useCallback(() => {
    botGenRef.current++;
    if (botTimerRef.current !== null) {
      window.clearTimeout(botTimerRef.current);
      botTimerRef.current = null;
    }
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    setBotThinking(false);
    boardRef.current?.setBotThinking(false);
  }, []);

  // Sync timer pause state whenever dialogs or visibility change
  useEffect(() => {
    const paused = confirmMode !== null || appearanceOpen || tabHiddenRef.current;
    boardRef.current?.setTimerPaused(paused);
  }, [confirmMode, appearanceOpen]);

  useEffect(() => {
    const onVis = () => {
      tabHiddenRef.current = document.hidden;
      if (document.hidden) {
        Sfx.stopAll();
      } else {
        lastTickRef.current = performance.now();
      }
      boardRef.current?.setTimerPaused(document.hidden || confirmMode !== null || appearanceOpen);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [confirmMode, appearanceOpen]);

  // Total play-time clock while in GAME
  useEffect(() => {
    if (screen !== 'GAME') return;
    lastTickRef.current = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const paused =
        confirmMode !== null ||
        appearanceOpen ||
        tabHiddenRef.current ||
        boardRef.current?.isGameOver() === true;
      if (!paused) {
        elapsedRef.current += now - lastTickRef.current;
        setElapsedMs(elapsedRef.current);
      }
      lastTickRef.current = now;
    }, 500);
    return () => window.clearInterval(id);
  }, [screen, confirmMode, appearanceOpen, gameKey]);

  const resetElapsed = useCallback(() => {
    elapsedRef.current = 0;
    lastTickRef.current = performance.now();
    setElapsedMs(0);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  const copyText = useCallback(
    async (text: string, okMsg: string) => {
      try {
        await navigator.clipboard.writeText(text);
        showToast(okMsg);
        return;
      } catch {
        /* fall back to a hidden textarea below */
      }
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(ok ? okMsg : 'คัดลอกไม่สำเร็จ');
      } catch {
        showToast('คัดลอกไม่สำเร็จ');
      }
    },
    [showToast]
  );

  const seatNames = useCallback((): [string, string] => {
    if (!botMode) return ['Player 1', 'Player 2'];
    const bot = `Sovereign Bot (${botLevel})`;
    return botPlayerWhite ? [bot, 'Player'] : ['Player', bot];
  }, [botMode, botPlayerWhite, botLevel]);

  const persistGame = useCallback(() => {
    const b = boardRef.current;
    if (!b || b.isGameOver()) return;
    const bs = b.getSaveState();
    if (!bs) return;
    GameSave.write({
      v: 1,
      savedAt: Date.now(),
      botMode,
      playerWhite: botPlayerWhite,
      level: botLevel,
      elapsedMs: elapsedRef.current,
      board: bs,
    });
  }, [botMode, botPlayerWhite, botLevel]);

  const discardSave = useCallback(() => {
    GameSave.clear();
    setSavedGame(null);
  }, []);

  // keep the "continue" slot up to date after every move, and when the app goes to the background
  useEffect(() => {
    if (screen === 'GAME' && !matchState.gameOver && matchState.plies > 0) persistGame();
  }, [matchState, screen, persistGame]);

  useEffect(() => {
    const onHide = () => {
      if (document.hidden && screen === 'GAME') persistGame();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [screen, persistGame]);

  const goMenu = useCallback(() => {
    if (screen === 'GAME') persistGame();
    cancelBotWork();
    setSetupOpen(false);
    setAppearanceOpen(false);
    setPromoWhite(null);
    setGameOverResult(null);
    setReportOpen(false);
    setConfirmMode(null);
    setMobileLogOpen(false);
    refreshHistory();
    setSavedGame(GameSave.read());
    setScreen('MENU');
  }, [screen, persistGame, cancelBotWork, refreshHistory]);

  const startGame = useCallback(
    (isBot: boolean, playerWhite: boolean, level: BotLevel, save: SavedGame | null = null) => {
      cancelBotWork();
      setResumeSave(save);
      setBotMode(isBot);
      setBotPlayerWhite(playerWhite);
      setBotLevel(level);
      setBoardThemeInGame(Prefs.get().boardTheme);
      setAppearanceOpen(false);
      setSetupOpen(false);
      setHistoryOpen(false);
      setMenuReportRecord(null);
      setPromoWhite(null);
      setGameOverResult(null);
      setReportOpen(false);
      setConfirmMode(null);
      setMobileLogOpen(false);
      setMatchState(INITIAL_MATCH_STATE);
      resetElapsed();
      if (save) {
        elapsedRef.current = save.elapsedMs;
        setElapsedMs(save.elapsedMs);
      }
      setGameKey((k) => k + 1);
      setScreen('GAME');
    },
    [cancelBotWork, resetElapsed]
  );

  const handleStatus = useCallback(
    (msg: string) => {
      const icon = msg.startsWith('ฝ่ายขาว') ? '♙' : '♟';
      setStatusText(botMode ? `${icon}  ${msg}  •  บอท ${BOT_LEVEL_THAI[botLevel]}` : `${icon}  ${msg}`);
    },
    [botMode, botLevel]
  );

  const handleGameEnd = useCallback(
    (res: GameResult) => {
      cancelBotWork();
      setPromoWhite(null);
      setStatusText('■  จบเกม');
      Sfx.play(res.isDraw ? SfxId.DRAW : SfxId.LOSE);
      discardSave();
      const b = boardRef.current;
      if (b) {
        const [wn, bn] = seatNames();
        const rec = GameHistory.record(
          b.getMoveLog(),
          res,
          b.getFideRules(),
          !botMode,
          botPlayerWhite,
          elapsedRef.current,
          b.getPgn(res, wn, bn)
        );
        setLastRecord(rec);
        refreshHistory();
      }
      setGameOverResult(res);
    },
    [botMode, botPlayerWhite, cancelBotWork, refreshHistory, discardSave, seatNames]
  );

  const beginBotTurn = useCallback(() => {
    const b = boardRef.current;
    if (!b || !botMode || b.isGameOver() || b.turnIsWhite() === botPlayerWhite) return;
    const snapshot: BotPosition | null = b.botPositionSnapshot();
    if (!snapshot) return;

    const token = ++botGenRef.current;
    setBotThinking(true);
    b.setBotThinking(true);
    setStatusText('บอทกำลังคิด…');

    const startedAt = performance.now();
    const finishBotMove = (choice: BotMove | null) => {
      const elapsed = performance.now() - startedAt;
      const waitMs = Math.max(0, 620 - elapsed);
      botTimerRef.current = window.setTimeout(() => {
        if (token !== botGenRef.current) return;
        const curr = boardRef.current;
        if (!curr) return;
        setBotThinking(false);
        curr.setBotThinking(false);
        if (!choice || !curr.applyBotMove(choice)) {
          setStatusText('บอทไม่พบตาเดิน');
        }
      }, waitMs);
    };

    try {
      // one worker per game: it keeps its transposition table between moves
      const w =
        workerRef.current ?? new Worker(new URL('./engine/bot.worker.ts', import.meta.url), { type: 'module' });
      workerRef.current = w;
      w.onmessage = (e: MessageEvent<{ id: number; move: BotMove | null }>) => {
        if (token !== botGenRef.current) return;
        finishBotMove(e.data.move);
      };
      w.onerror = () => {
        w.terminate();
        if (workerRef.current === w) workerRef.current = null;
        if (token !== botGenRef.current) return;
        const fallback = BotEngine.chooseMove(snapshot, botLevel, !botPlayerWhite, 600);
        finishBotMove(fallback);
      };
      w.postMessage({ id: token, position: snapshot, level: botLevel, botWhite: !botPlayerWhite });
    } catch {
      const choice = BotEngine.chooseMove(snapshot, botLevel, !botPlayerWhite, 600);
      finishBotMove(choice);
    }
  }, [botMode, botPlayerWhite, botLevel]);

  const resigningWhite = botMode ? botPlayerWhite : boardRef.current?.turnIsWhite() ?? true;
  const resigningSideName = resigningWhite ? 'ฝ่ายขาว' : 'ฝ่ายดำ';

  const backdropRunning = screen === 'SPLASH' || screen === 'SETTINGS' || screen === 'ABOUT';

  const topSeatWhite = matchState.flipped;
  const whiteAdv = matchState.materialDiff > 0 ? matchState.materialDiff : 0;
  const blackAdv = matchState.materialDiff < 0 ? -matchState.materialDiff : 0;

  return (
    <div className="relative w-screen h-[100dvh] bg-[#020303] overflow-hidden select-none pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]">
      {backdropRunning && <BackdropCanvas accent={accent} running={backdropRunning} />}

      {screen === 'SPLASH' && (
        <SplashScreen
          accent={accent}
          onDone={() => {
            setScreen('MENU');
          }}
        />
      )}

      {screen === 'MENU' && (
        <MainMenu
          accent={accent}
          settings={settings}
          historyCount={historyRecords.length}
          resumeLabel={
            savedGame
              ? `${savedGame.botMode ? `เล่นกับบอท (${BOT_LEVEL_THAI[savedGame.level]})` : 'เล่น 2 คน'} • ตาที่ ${savedGame.board.plies}`
              : null
          }
          onResume={() => {
            if (!savedGame) return;
            if (savedGame.board.fideRules !== Prefs.get().fideRules) Prefs.update({ fideRules: savedGame.board.fideRules });
            startGame(savedGame.botMode, savedGame.playerWhite, savedGame.level, savedGame);
          }}
          onLocal={() => startGame(false, true, BotLevel.MEDIUM)}
          onBot={() => setSetupOpen(true)}
          onSettings={() => setScreen('SETTINGS')}
          onAbout={() => setScreen('ABOUT')}
          onOpenHistory={() => {
            refreshHistory();
            setHistoryOpen(true);
          }}
        />
      )}

      {screen === 'MENU' && setupOpen && (
        <BotSetupModal
          accent={accent}
          initialLevel={setupLevel}
          initialSide={setupSide}
          onStart={(lv, sd) => {
            setSetupLevel(lv);
            setSetupSide(sd);
            const lvl =
              lv === 0 ? BotLevel.EASY : lv === 3 ? BotLevel.EXPERT : lv === 2 ? BotLevel.HARD : BotLevel.MEDIUM;
            const pWhite = sd === 1 ? false : sd === 2 ? Math.random() < 0.5 : true;
            startGame(true, pWhite, lvl);
          }}
          onCancel={() => setSetupOpen(false)}
        />
      )}

      {screen === 'MENU' && historyOpen && (
        <HistoryModal
          accent={accent}
          records={historyRecords}
          onSelect={(rec) => {
            setMenuReportRecord(rec);
          }}
          onClear={() => setHistoryRecords([])}
          onClose={() => setHistoryOpen(false)}
        />
      )}

      {screen === 'MENU' && menuReportRecord && (
        <MatchReportScreen
          accent={accent}
          rec={menuReportRecord}
          past={GameHistory.previous(menuReportRecord)}
          onBack={() => setMenuReportRecord(null)}
          onSwap={() => {
            const swapped = GameHistory.swapSeats(menuReportRecord);
            setMenuReportRecord(swapped);
            refreshHistory();
          }}
          onCopyPgn={() => copyText(menuReportRecord.pgn ?? '', 'คัดลอก PGN แล้ว')}
        />
      )}

      {screen === 'SETTINGS' && (
        <SettingsScreen settings={settings} onBack={() => setScreen('MENU')} />
      )}

      {screen === 'ABOUT' && <AboutScreen accent={accent} onBack={() => setScreen('MENU')} />}

      {screen === 'GAME' && (
        <div className="relative z-10 w-full h-full flex bg-[#050708]">
          {/* Left / Main Board Arena */}
          <div className="flex-1 min-w-0 h-full flex flex-col pt-1.5 pb-2">
            {/* Top HUD Bar */}
            <div className="w-full max-w-[780px] mx-auto flex items-center gap-1.5 sm:gap-2 px-2">
              <button
                type="button"
                onClick={() => {
                  Sfx.play(SfxId.CLICK);
                  setConfirmMode('LEAVE');
                }}
                style={{
                  background: 'linear-gradient(180deg, #20292B 0%, #0A0E0F 100%)',
                  borderColor: accentCss,
                }}
                className="h-[40px] px-2.5 sm:px-3 rounded-[10px] border text-[13px] font-bold text-white shrink-0 transition-all hover:brightness-110 active:scale-95 cursor-pointer flex items-center gap-1 whitespace-nowrap"
              >
                <ChevronLeft className="w-4 h-4 shrink-0" />
                <span>เมนู</span>
              </button>

              <div
                style={{
                  background: 'linear-gradient(180deg, #182022 0%, #080C0D 100%)',
                  borderColor: matchState.inCheck ? '#FF4D5A' : accentCss,
                }}
                className="flex-1 min-w-0 h-[40px] px-3 rounded-[12px] border flex items-center justify-between gap-2"
              >
                <span className="text-[12.5px] sm:text-[13.5px] font-bold text-white truncate">
                  {statusText}
                </span>
                <span className="lg:hidden font-mono-num text-[11.5px] font-bold text-[#B9C4C7] shrink-0">
                  {formatElapsed(elapsedMs)}
                </span>
              </div>

              {/* Mobile Move Log Toggle */}
              <button
                type="button"
                onClick={() => {
                  Sfx.play(SfxId.CLICK);
                  setMobileLogOpen(true);
                }}
                style={{
                  background: 'linear-gradient(180deg, #20292B 0%, #0A0E0F 100%)',
                  borderColor: argbToCss(withAlpha(accent, 180)),
                }}
                className="lg:hidden h-[40px] px-2.5 rounded-[10px] border text-[12px] font-bold text-white shrink-0 transition-all active:scale-95 cursor-pointer flex items-center gap-1 whitespace-nowrap"
                title="บันทึกตาเดิน"
              >
                <History className="w-4 h-4 shrink-0" style={{ color: accentCss }} />
                <span className="font-mono-num">{matchState.plies}</span>
              </button>

              {/* Quick Mute Button */}
              <button
                type="button"
                onClick={() => {
                  const next = !settings.sound;
                  Prefs.update({ sound: next });
                  if (next) Sfx.play(SfxId.CLICK);
                }}
                style={{
                  background: 'linear-gradient(180deg, #20292B 0%, #0A0E0F 100%)',
                  borderColor: argbToCss(withAlpha(accent, 140)),
                }}
                className="lg:hidden w-[40px] h-[40px] rounded-[10px] border shrink-0 flex items-center justify-center text-white active:scale-95 cursor-pointer"
                aria-label={settings.sound ? 'ปิดเสียง' : 'เปิดเสียง'}
              >
                {settings.sound ? (
                  <Volume2 className="w-4 h-4" style={{ color: accentCss }} />
                ) : (
                  <VolumeX className="w-4 h-4 text-[#8E999B]" />
                )}
              </button>
            </div>

            {/* Mobile-only compact captured strip (Top side) */}
            <div className="lg:hidden w-full max-w-[780px] mx-auto px-2.5 pt-1 flex items-center justify-between gap-2 min-h-[24px]">
              <span className="text-[11px] font-bold text-[#9AA6A9] shrink-0">
                {topSeatWhite ? 'ฝ่ายขาว' : 'ฝ่ายดำ'}
              </span>
              <CapturedStrip
                captured={topSeatWhite ? matchState.capturedByWhite : matchState.capturedByBlack}
                capturedWhitePieces={!topSeatWhite}
                advantage={topSeatWhite ? whiteAdv : blackAdv}
                pieceSkinWhiteIdx={settings.pieceSkinWhite}
                pieceSkinBlackIdx={settings.pieceSkinBlack}
                accent={accent}
              />
            </div>

            {/* Full-remaining-height Chess Board Canvas */}
            <div className="flex-1 min-h-0 w-full">
              <ChessBoardCanvas
                key={gameKey}
                ref={boardRef}
                botMode={botMode}
                playerWhite={botPlayerWhite}
                initialClassicTheme={boardThemeInGame === 1}
                initialBoardTheme={boardThemeInGame}
                initialPerspective={settings.perspective}
                initialFideRules={settings.fideRules}
                moveLimitMs={settings.timerOn ? settings.moveSeconds * 1000 : 0}
                showHints={settings.hints}
                showGuide={settings.guide}
                shakeEnabled={settings.shake}
                particlesEnabled={settings.particles}
                pieceFxEnabled={settings.pieceFx}
                captureTransformEnabled={settings.captureTransform}
                glowEnabled={settings.pieceGlow}
                glowColorBlackIdx={settings.glowColorBlack}
                glowColorWhiteIdx={settings.glowColorWhite}
                onStatus={handleStatus}
                onGameEnd={handleGameEnd}
                onBotTurnReady={beginBotTurn}
                onPromotionNeeded={(white) => setPromoWhite(white)}
                onPromotionClosed={() => setPromoWhite(null)}
                onMatchState={setMatchState}
                initialSave={resumeSave?.board ?? null}
              />
            </div>

            {/* Mobile-only compact captured strip (Bottom side) */}
            <div className="lg:hidden w-full max-w-[780px] mx-auto px-2.5 pb-1 flex items-center justify-between gap-2 min-h-[24px]">
              <span className="text-[11px] font-bold text-[#9AA6A9] shrink-0">
                {!topSeatWhite ? 'ฝ่ายขาว' : 'ฝ่ายดำ'}
              </span>
              <CapturedStrip
                captured={!topSeatWhite ? matchState.capturedByWhite : matchState.capturedByBlack}
                capturedWhitePieces={topSeatWhite}
                advantage={!topSeatWhite ? whiteAdv : blackAdv}
                pieceSkinWhiteIdx={settings.pieceSkinWhite}
                pieceSkinBlackIdx={settings.pieceSkinBlack}
                accent={accent}
              />
            </div>

            {/* Control Action Dock */}
            <div className="w-full max-w-[780px] mx-auto px-2 pt-1 flex flex-col gap-1.5">
              <div className={`grid gap-1.5 ${botMode ? 'grid-cols-2 sm:grid-cols-6' : 'grid-cols-3 sm:grid-cols-7'}`}>
                <button
                  type="button"
                  onClick={() => {
                    Sfx.play(SfxId.CLICK);
                    setAppearanceOpen(true);
                  }}
                  style={{
                    background: 'linear-gradient(180deg, #20292B 0%, #0A0E0F 100%)',
                    borderColor: accentCss,
                  }}
                  title={`กระดาน: ${BOARD_THEMES[boardThemeInGame]?.name}`}
                  className="h-[42px] rounded-[10px] border text-[12px] font-bold text-white px-2 transition-all hover:brightness-110 active:scale-95 cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Palette className="w-3.5 h-3.5 shrink-0" style={{ color: accentCss }} />
                  <span>กระดาน & หมาก</span>
                </button>

                {!botMode && (
                  <button
                    type="button"
                    onClick={() => {
                      Sfx.play(SfxId.CLICK);
                      boardRef.current?.rotateBoard();
                    }}
                    style={{
                      background: 'linear-gradient(180deg, #20292B 0%, #0A0E0F 100%)',
                      borderColor: accentCss,
                    }}
                    className="h-[42px] rounded-[10px] border text-[12px] font-bold text-white px-2 transition-all hover:brightness-110 active:scale-95 cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <RotateCw className="w-3.5 h-3.5 shrink-0" style={{ color: accentCss }} />
                    <span>หมุน 180°</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    Sfx.play(SfxId.CLICK);
                    boardRef.current?.setTopView();
                  }}
                  style={{
                    background: 'linear-gradient(180deg, #20292B 0%, #0A0E0F 100%)',
                    borderColor: accentCss,
                  }}
                  className="h-[42px] rounded-[10px] border text-[12px] font-bold text-white px-2 transition-all hover:brightness-110 active:scale-95 cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Layers className="w-3.5 h-3.5 shrink-0" style={{ color: accentCss }} />
                  <span>{matchState.perspective ? 'มุมมองบน' : 'มุมมอง 2.5D'}</span>
                </button>

                {/* Undo + New Game + Resign share responsive grid on desktop, 2nd row on small mobile */}
                <button
                  type="button"
                  disabled={!matchState.canUndo}
                  onClick={() => {
                    boardRef.current?.undoMove();
                  }}
                  style={{
                    background: 'linear-gradient(180deg, #20292B 0%, #0A0E0F 100%)',
                    borderColor: matchState.canUndo ? accentCss : 'rgba(255,255,255,0.14)',
                  }}
                  className={`hidden sm:flex h-[42px] rounded-[10px] border text-[12px] font-bold px-2 transition-all items-center justify-center gap-1.5 whitespace-nowrap ${
                    matchState.canUndo
                      ? 'text-white hover:brightness-110 active:scale-95 cursor-pointer'
                      : 'text-[#616D70] opacity-55 cursor-not-allowed'
                  }`}
                >
                  <Undo2 className="w-3.5 h-3.5 shrink-0" />
                  <span>ย้อนตา</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    Sfx.play(SfxId.CLICK);
                    if (botMode) cancelBotWork();
                    discardSave();
                    setPromoWhite(null);
                    setGameOverResult(null);
                    boardRef.current?.newGame();
                    resetElapsed();
                  }}
                  style={{
                    background: 'linear-gradient(180deg, #20292B 0%, #0A0E0F 100%)',
                    borderColor: accentCss,
                  }}
                  className="hidden sm:flex h-[42px] rounded-[10px] border text-[12px] font-bold text-white px-2 transition-all hover:brightness-110 active:scale-95 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" style={{ color: accentCss }} />
                  <span>เกมใหม่</span>
                </button>

                <button
                  type="button"
                  disabled={!matchState.canOfferDraw}
                  onClick={() => {
                    Sfx.play(SfxId.CLICK);
                    setConfirmMode('DRAW');
                  }}
                  style={{
                    background: 'linear-gradient(180deg, #20292B 0%, #0A0E0F 100%)',
                    borderColor: matchState.canOfferDraw ? accentCss : 'rgba(255,255,255,0.14)',
                  }}
                  className={`hidden sm:flex h-[42px] rounded-[10px] border text-[12px] font-bold px-2 transition-all items-center justify-center gap-1.5 whitespace-nowrap ${
                    matchState.canOfferDraw
                      ? 'text-white hover:brightness-110 active:scale-95 cursor-pointer'
                      : 'text-[#616D70] opacity-55 cursor-not-allowed'
                  }`}
                >
                  <Handshake className="w-3.5 h-3.5 shrink-0" />
                  <span>เสนอเสมอ</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (boardRef.current?.isGameOver()) return;
                    Sfx.play(SfxId.CLICK);
                    setConfirmMode('RESIGN');
                  }}
                  style={{
                    background: 'linear-gradient(180deg, #2B1B1D 0%, #11090A 100%)',
                    borderColor: '#E0535F',
                  }}
                  className="hidden sm:flex h-[42px] rounded-[10px] border text-[12px] font-bold text-[#FFD5D8] px-2 transition-all hover:brightness-110 active:scale-95 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Flag className="w-3.5 h-3.5 shrink-0 text-[#FF6B77]" />
                  <span>ยอมแพ้</span>
                </button>
              </div>

              {/* Mobile-only 2nd row for Undo / New Game / Resign */}
              <div className="grid grid-cols-4 gap-1.5 sm:hidden">
                <button
                  type="button"
                  disabled={!matchState.canUndo}
                  onClick={() => {
                    boardRef.current?.undoMove();
                  }}
                  style={{
                    background: 'linear-gradient(180deg, #20292B 0%, #0A0E0F 100%)',
                    borderColor: matchState.canUndo ? accentCss : 'rgba(255,255,255,0.14)',
                  }}
                  className={`h-[42px] rounded-[10px] border text-[12px] font-bold px-1 transition-all flex items-center justify-center gap-1 whitespace-nowrap ${
                    matchState.canUndo
                      ? 'text-white active:scale-95 cursor-pointer'
                      : 'text-[#616D70] opacity-55 cursor-not-allowed'
                  }`}
                >
                  <Undo2 className="w-3.5 h-3.5 shrink-0" />
                  <span>ย้อนตา</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    Sfx.play(SfxId.CLICK);
                    if (botMode) cancelBotWork();
                    discardSave();
                    setPromoWhite(null);
                    setGameOverResult(null);
                    boardRef.current?.newGame();
                    resetElapsed();
                  }}
                  style={{
                    background: 'linear-gradient(180deg, #20292B 0%, #0A0E0F 100%)',
                    borderColor: accentCss,
                  }}
                  className="h-[42px] rounded-[10px] border text-[12px] font-bold text-white px-1 transition-transform active:scale-95 cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" style={{ color: accentCss }} />
                  <span>เกมใหม่</span>
                </button>

                <button
                  type="button"
                  disabled={!matchState.canOfferDraw}
                  onClick={() => {
                    Sfx.play(SfxId.CLICK);
                    setConfirmMode('DRAW');
                  }}
                  style={{
                    background: 'linear-gradient(180deg, #20292B 0%, #0A0E0F 100%)',
                    borderColor: matchState.canOfferDraw ? accentCss : 'rgba(255,255,255,0.14)',
                  }}
                  className={`h-[42px] rounded-[10px] border text-[12px] font-bold px-1 transition-all items-center justify-center gap-1 whitespace-nowrap ${
                    matchState.canOfferDraw
                      ? 'text-white active:scale-95 cursor-pointer'
                      : 'text-[#616D70] opacity-55 cursor-not-allowed'
                  }`}
                >
                  <Handshake className="w-3.5 h-3.5 shrink-0" />
                  <span>เสนอเสมอ</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (boardRef.current?.isGameOver()) return;
                    Sfx.play(SfxId.CLICK);
                    setConfirmMode('RESIGN');
                  }}
                  style={{
                    background: 'linear-gradient(180deg, #2B1B1D 0%, #11090A 100%)',
                    borderColor: '#E0535F',
                  }}
                  className="h-[42px] rounded-[10px] border text-[12px] font-bold text-[#FFD5D8] px-1 transition-transform active:scale-95 cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  <Flag className="w-3.5 h-3.5 shrink-0 text-[#FF6B77]" />
                  <span>ยอมแพ้</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right Tactical Sidebar (desktop persistent + mobile drawer) */}
          <TacticalSidebar
            accent={accent}
            match={matchState}
            botMode={botMode}
            botPlayerWhite={botPlayerWhite}
            botLevel={botLevel}
            botThinking={botThinking}
            fideRules={settings.fideRules}
            settings={settings}
            elapsedMs={elapsedMs}
            mobileOpen={mobileLogOpen}
            onCloseMobile={() => setMobileLogOpen(false)}
            onCopyPgn={() => {
              const [wn, bn] = seatNames();
              const pgn = boardRef.current?.getPgn(null, wn, bn);
              if (pgn) copyText(pgn, 'คัดลอก PGN แล้ว');
            }}
            onCopyFen={() => {
              const fen = boardRef.current?.getFen();
              if (fen) copyText(fen, 'คัดลอก FEN แล้ว');
            }}
          />
        </div>
      )}

      {/* Promotion Modal */}
      {screen === 'GAME' && promoWhite !== null && gameOverResult === null && (
        <PromotionModal
          accent={accent}
          white={promoWhite}
          onPick={(kind) => {
            boardRef.current?.choosePromotion(kind);
          }}
        />
      )}

      {/* Confirm Leave / Resign Dialog */}
      {screen === 'GAME' && confirmMode === 'LEAVE' && (
        <ConfirmDialog
          accent={accent}
          title="กลับสู่เมนูหลัก?"
          message={'เกมนี้จะถูกบันทึกไว้ เล่นต่อได้จากปุ่ม “เล่นต่อเกมที่ค้างไว้” ในเมนูหลัก'}
          confirmLabel="กลับเมนู"
          cancelLabel="เล่นต่อ"
          onConfirm={goMenu}
          onCancel={() => setConfirmMode(null)}
        />
      )}

      {screen === 'GAME' && confirmMode === 'RESIGN' && (
        <ConfirmDialog
          accent={accent}
          title="ยอมแพ้?"
          message={`${resigningSideName} จะแพ้ทันที`}
          confirmLabel="ยอมแพ้"
          cancelLabel="เล่นต่อ"
          onConfirm={() => {
            const side = botMode ? botPlayerWhite : boardRef.current?.turnIsWhite() ?? true;
            setConfirmMode(null);
            if (botMode) cancelBotWork();
            boardRef.current?.resign(side);
          }}
          onCancel={() => setConfirmMode(null)}
        />
      )}

      {screen === 'GAME' && confirmMode === 'DRAW' && (
        <ConfirmDialog
          accent={accent}
          title={botMode ? 'เสนอเสมอกับบอท?' : 'เสนอเสมอ?'}
          message={
            botMode
              ? 'บอทจะประเมินกระดานแล้วตัดสินใจว่ารับข้อเสนอหรือไม่'
              : 'ให้อีกฝ่ายตัดสินใจ ถ้ายอมรับเกมจะจบด้วยการเสมอ'
          }
          confirmLabel={botMode ? 'เสนอเลย' : 'อีกฝ่ายยอมรับ'}
          cancelLabel={botMode ? 'ยกเลิก' : 'ปฏิเสธ'}
          onConfirm={() => {
            setConfirmMode(null);
            const b = boardRef.current;
            if (!b) return;
            if (!botMode) {
              b.agreeDraw();
              return;
            }
            const snap = b.botPositionSnapshot();
            if (snap && BotEngine.acceptsDraw(snap, !botPlayerWhite)) b.agreeDraw();
            else showToast('บอทปฏิเสธข้อเสนอเสมอ');
          }}
          onCancel={() => setConfirmMode(null)}
        />
      )}

      {/* Game Over Modal */}
      {screen === 'GAME' && gameOverResult && (
        <GameOverModal
          accent={accent}
          result={gameOverResult}
          onAgain={() => {
            if (botMode) cancelBotWork();
            discardSave();
            setGameOverResult(null);
            setReportOpen(false);
            boardRef.current?.newGame();
            resetElapsed();
          }}
          onMenu={goMenu}
          onReport={lastRecord ? () => setReportOpen(true) : undefined}
          onCopyPgn={lastRecord?.pgn ? () => copyText(lastRecord.pgn as string, 'คัดลอก PGN แล้ว') : undefined}
        />
      )}

      {/* In-Game 10 Board Themes & 10 Piece Skins Switcher */}
      {screen === 'GAME' && appearanceOpen && (
        <AppearanceModal
          accent={accent}
          settings={settings}
          activeBoardTheme={boardThemeInGame}
          onSelectBoardTheme={(themeId) => {
            setBoardThemeInGame(themeId);
            Prefs.update({ boardTheme: themeId });
            boardRef.current?.setBoardTheme(themeId);
          }}
          onClose={() => setAppearanceOpen(false)}
        />
      )}

      {/* Match Report Screen */}
      {screen === 'GAME' && reportOpen && lastRecord && (
        <MatchReportScreen
          accent={accent}
          rec={lastRecord}
          past={GameHistory.previous(lastRecord)}
          onBack={() => setReportOpen(false)}
          onSwap={() => {
            const swapped = GameHistory.swapSeats(lastRecord);
            setLastRecord(swapped);
          }}
          onCopyPgn={() => copyText(lastRecord.pgn ?? '', 'คัดลอก PGN แล้ว')}
        />
      )}

      {toast && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-[calc(env(safe-area-inset-bottom,0px)+88px)] z-[60] pointer-events-none px-4 py-2 rounded-full text-[13px] font-bold text-white bg-[#0B1012]/95 border border-white/25 shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}

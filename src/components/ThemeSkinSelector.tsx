import { useMemo, useState } from 'react';
import { Check, Shuffle, ArrowLeftRight, X } from 'lucide-react';
import { getPiecePreviewUrl } from '../engine/art';
import { withAlpha } from '../engine/fx';
import {
  BOARD_THEMES,
  BoardThemeDef,
  PIECE_SKINS,
  Prefs,
  SettingsState,
  argbToCss,
  argbToHex,
} from '../engine/prefs';
import { Sfx, SfxId } from '../engine/sfx';

type SkinTarget = 'both' | 'white' | 'black';

function MiniBoardPreview({ theme }: { theme: BoardThemeDef }) {
  const lightHex = argbToHex(theme.lightTile);
  const darkHex = argbToHex(theme.darkTile);
  const accHex = argbToHex(theme.accent);
  const cells = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

  return (
    <div
      className="relative w-full aspect-square max-w-[68px] mx-auto rounded-[8px] overflow-hidden border p-[2px]"
      style={{
        borderColor: accHex,
        backgroundColor: theme.frameMid,
        boxShadow: `0 0 12px ${argbToCss(withAlpha(theme.accent, 65))}`,
      }}
    >
      <div className="w-full h-full grid grid-cols-4 grid-rows-4 rounded-[5px] overflow-hidden">
        {cells.map((idx) => {
          const r = Math.floor(idx / 4);
          const c = idx % 4;
          const isLight = (r + c) % 2 === 0;
          return (
            <div
              key={idx}
              style={{ backgroundColor: isLight ? lightHex : darkHex }}
            />
          );
        })}
      </div>
      {/* Subtle diagonal sheen */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(135deg, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0) 52%)',
        }}
      />
    </div>
  );
}

export function BoardThemeGrid({
  selectedId,
  accent,
  onSelect,
}: {
  selectedId: number;
  accent: number;
  onSelect: (id: number) => void;
}) {
  const accentCss = argbToCss(accent);

  return (
    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
      {BOARD_THEMES.map((theme) => {
        const active = theme.id === selectedId;
        const themeAccCss = argbToCss(theme.accent);
        return (
          <button
            key={theme.key}
            type="button"
            onClick={() => {
              Sfx.play(SfxId.CLICK);
              onSelect(theme.id);
            }}
            className="relative rounded-[12px] border px-2 py-2.5 flex flex-col items-center text-center transition-all hover:brightness-110 active:scale-[0.97] cursor-pointer"
            style={{
              background: active
                ? `linear-gradient(180deg, ${argbToCss(withAlpha(theme.accent, 42))} 0%, #0A0E0F 100%)`
                : 'linear-gradient(180deg, #1B2325 0%, #090D0E 100%)',
              borderColor: active ? themeAccCss : 'rgba(255,255,255,0.12)',
              borderWidth: active ? '2px' : '1px',
              boxShadow: active ? `0 0 14px ${argbToCss(withAlpha(theme.accent, 55))}` : 'none',
            }}
          >
            {active && (
              <span
                className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full flex items-center justify-center"
                style={{ backgroundColor: themeAccCss, color: '#050809' }}
              >
                <Check className="w-2.5 h-2.5 stroke-[3]" />
              </span>
            )}
            <MiniBoardPreview theme={theme} />
            <span
              className="text-[12.5px] font-bold mt-2 leading-tight truncate w-full"
              style={{ color: active ? accentCss : '#FFFFFF' }}
            >
              {theme.id + 1}. {theme.name}
            </span>
            <span className="text-[10px] text-[#8E999B] mt-0.5 leading-tight line-clamp-1">
              {theme.enName}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function PieceSkinGrid({
  skinWhite,
  skinBlack,
  accent,
  onPickBoth,
  onPickWhite,
  onPickBlack,
}: {
  skinWhite: number;
  skinBlack: number;
  accent: number;
  onPickBoth: (id: number) => void;
  onPickWhite: (id: number) => void;
  onPickBlack: (id: number) => void;
}) {
  const [target, setTarget] = useState<SkinTarget>('both');
  const accentCss = argbToCss(accent);

  const previews = useMemo(
    () =>
      PIECE_SKINS.map((skin) => ({
        id: skin.id,
        whiteK: getPiecePreviewUrl(skin.id, true, 'K'),
        whiteN: getPiecePreviewUrl(skin.id, true, 'N'),
        blackK: getPiecePreviewUrl(skin.id, false, 'K'),
        blackN: getPiecePreviewUrl(skin.id, false, 'N'),
      })),
    []
  );

  const handlePick = (id: number) => {
    Sfx.play(SfxId.CLICK);
    if (target === 'both') onPickBoth(id);
    else if (target === 'white') onPickWhite(id);
    else onPickBlack(id);
  };

  return (
    <div>
      {/* Target selector tabs + quick swap */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-[10px] bg-[#0A0E0F] border border-white/10 flex-1 min-w-[230px]">
          {(
            [
              ['both', 'ใช้ทั้ง 2 ฝั่ง'],
              ['white', 'เฉพาะฝั่งขาว'],
              ['black', 'เฉพาะฝั่งดำ'],
            ] as const
          ).map(([key, label]) => {
            const on = target === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  Sfx.play(SfxId.CLICK);
                  setTarget(key);
                }}
                className="h-[34px] px-2 rounded-[7px] text-[12px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                style={
                  on
                    ? {
                        backgroundColor: accentCss,
                        color: '#070B0C',
                      }
                    : {
                        color: '#9AA6A9',
                      }
                }
              >
                {label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            Sfx.play(SfxId.CLICK);
            Prefs.swapPieceSkins();
          }}
          className="h-[42px] px-3 rounded-[10px] border text-[12px] font-bold text-white flex items-center gap-1.5 hover:brightness-110 active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
          style={{
            background: 'linear-gradient(180deg, #20292B 0%, #0A0E0F 100%)',
            borderColor: argbToCss(withAlpha(accent, 110)),
          }}
        >
          <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" style={{ color: accentCss }} />
          <span>สลับขาว-ดำ</span>
        </button>
      </div>

      {/* 10 Non-Duplicate Piece Skins */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {PIECE_SKINS.map((skin, idx) => {
          const prev = previews[idx];
          const isWhite = skin.id === skinWhite;
          const isBlack = skin.id === skinBlack;
          const active =
            target === 'both'
              ? isWhite && isBlack
              : target === 'white'
                ? isWhite
                : isBlack;
          const cardAccent = target === 'black' ? skin.blackAccent : skin.whiteAccent;
          const cardAccCss = argbToCss(cardAccent);

          const leftImg =
            target === 'both'
              ? prev.whiteK
              : target === 'white'
                ? prev.whiteK
                : prev.blackK;
          const rightImg =
            target === 'both'
              ? prev.blackK
              : target === 'white'
                ? prev.whiteN
                : prev.blackN;

          return (
            <button
              key={skin.key}
              type="button"
              onClick={() => handlePick(skin.id)}
              className="relative rounded-[12px] border px-2 py-2.5 flex flex-col items-center text-center transition-all hover:brightness-110 active:scale-[0.97] cursor-pointer"
              style={{
                background: active
                  ? `linear-gradient(180deg, ${argbToCss(withAlpha(cardAccent, 40))} 0%, #0A0E0F 100%)`
                  : 'linear-gradient(180deg, #1B2325 0%, #090D0E 100%)',
                borderColor: active ? accentCss : 'rgba(255,255,255,0.12)',
                borderWidth: active ? '2px' : '1px',
                boxShadow: active ? `0 0 14px ${argbToCss(withAlpha(accent, 50))}` : 'none',
              }}
            >
              {active && (
                <span
                  className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full flex items-center justify-center"
                  style={{ backgroundColor: accentCss, color: '#050809' }}
                >
                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                </span>
              )}

              <div className="flex items-center justify-center gap-0.5 h-[56px] w-full">
                <img
                  src={leftImg}
                  alt={`${skin.name} King`}
                  className="w-[46px] h-[52px] object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.85)]"
                />
                <img
                  src={rightImg}
                  alt={`${skin.name} Secondary`}
                  className="w-[42px] h-[48px] object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.85)]"
                />
              </div>

              <span
                className="text-[12.5px] font-bold mt-1.5 leading-tight truncate w-full"
                style={{ color: active ? accentCss : '#FFFFFF' }}
              >
                {skin.id + 1}. {skin.name}
              </span>
              <span
                className="text-[10.5px] mt-0.5 truncate w-full"
                style={{ color: active ? cardAccCss : '#8E999B' }}
              >
                {skin.tag}
                {target === 'both' && (isWhite !== isBlack)
                  ? isWhite
                    ? ' · ขาว'
                    : ' · ดำ'
                  : ''}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function AppearanceModal({
  accent,
  settings,
  activeBoardTheme,
  onSelectBoardTheme,
  onClose,
}: {
  accent: number;
  settings: SettingsState;
  activeBoardTheme: number;
  onSelectBoardTheme: (themeId: number) => void;
  onClose: () => void;
}) {
  const accentCss = argbToCss(accent);

  const handleRandomize = () => {
    Sfx.play(SfxId.SELECT);
    const nextBoard = Math.floor(Math.random() * BOARD_THEMES.length);
    const nextSkin = Math.floor(Math.random() * PIECE_SKINS.length);
    onSelectBoardTheme(nextBoard);
    Prefs.setBothPieceSkins(nextSkin);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#020303]/80 backdrop-blur-md flex items-center justify-center p-3 animate-[fadeIn_0.16s_ease-out]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[780px] max-h-[88dvh] rounded-[20px] border-[1.5px] flex flex-col overflow-hidden shadow-2xl animate-[modalPop_0.2s_ease-out]"
        style={{
          background: 'linear-gradient(180deg, rgba(22,30,33,0.98) 0%, rgba(6,9,10,0.99) 100%)',
          borderColor: accentCss,
          boxShadow: `0 24px 60px rgba(0,0,0,0.85), 0 0 28px ${argbToCss(withAlpha(accent, 45))}`,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10 shrink-0">
          <div className="min-w-0">
            <h2
              className="text-[17px] sm:text-[19px] font-black text-white truncate"
              style={{ textShadow: `0 0 10px ${argbToCss(withAlpha(accent, 140))}` }}
            >
              ปรับแต่งกระดานและตัวหมาก
            </h2>
            <p className="text-[11.5px] text-[#8E999B] mt-0.5 truncate">
              เลือกเปลี่ยนได้ทันที 10 รูปแบบกระดาน และ 10 สกินตัวหมากไม่ซ้ำแบบ
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRandomize}
              className="h-[38px] px-3 rounded-[10px] border text-[12px] font-bold text-white flex items-center gap-1.5 hover:brightness-110 active:scale-95 cursor-pointer whitespace-nowrap"
              style={{
                background: 'linear-gradient(180deg, #20292B 0%, #0A0E0F 100%)',
                borderColor: argbToCss(withAlpha(accent, 140)),
              }}
            >
              <Shuffle className="w-3.5 h-3.5 shrink-0" style={{ color: accentCss }} />
              <span>สุ่มชุด</span>
            </button>
            <button
              type="button"
              onClick={() => {
                Sfx.play(SfxId.CLICK);
                onClose();
              }}
              className="w-[38px] h-[38px] rounded-[10px] border border-white/15 bg-white/5 flex items-center justify-center text-white hover:bg-white/10 active:scale-95 cursor-pointer"
              aria-label="ปิดหน้าต่าง"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-[14px] font-bold text-white">รูปแบบกระดาน (10 แบบ)</h3>
              <span className="text-[11.5px] font-medium text-[#8E999B]">
                กำลังใช้: {BOARD_THEMES[activeBoardTheme]?.name}
              </span>
            </div>
            <BoardThemeGrid
              selectedId={activeBoardTheme}
              accent={accent}
              onSelect={onSelectBoardTheme}
            />
          </div>

          <div className="h-px bg-white/10" />

          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-[14px] font-bold text-white">สกินตัวหมาก (10 แบบไม่ซ้ำ)</h3>
              <span className="text-[11.5px] font-medium text-[#8E999B]">
                ขาว: {PIECE_SKINS[settings.pieceSkinWhite]?.name} · ดำ: {PIECE_SKINS[settings.pieceSkinBlack]?.name}
              </span>
            </div>
            <PieceSkinGrid
              skinWhite={settings.pieceSkinWhite}
              skinBlack={settings.pieceSkinBlack}
              accent={accent}
              onPickBoth={(id) => Prefs.setBothPieceSkins(id)}
              onPickWhite={(id) => Prefs.update({ pieceSkinWhite: id })}
              onPickBlack={(id) => Prefs.update({ pieceSkinBlack: id })}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

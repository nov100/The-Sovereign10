import {
  BOARD_THEMES,
  GLOW_COLORS,
  GLOW_COLOR_NAMES,
  PIECE_SKINS,
  Prefs,
  SettingsState,
  TIME_STEPS,
  accentOf,
  argbToCss,
  formatSeconds,
} from '../engine/prefs';
import { lerpColor, withAlpha } from '../engine/fx';
import { Sfx, SfxId } from '../engine/sfx';
import { NeonButton } from './MainMenu';
import { BoardThemeGrid, PieceSkinGrid } from './ThemeSkinSelector';

function SectionTitle({ text, accent }: { text: string; accent: number }) {
  return (
    <div className="flex items-center gap-2.5 pt-4.5 pb-2 px-1">
      <div
        className="w-1 h-[18px] rounded-sm"
        style={{
          background: argbToCss(accent),
          boxShadow: `0 0 8px ${argbToCss(withAlpha(accent, 160))}`,
        }}
      />
      <h3
        className="text-[14px] font-bold tracking-[0.08em]"
        style={{
          color: argbToCss(accent),
          textShadow: `0 0 8px ${argbToCss(withAlpha(accent, 160))}`,
        }}
      >
        {text}
      </h3>
    </div>
  );
}

function Card({ accent, children }: { accent: number; children: React.ReactNode }) {
  return (
    <div
      className="rounded-[14px] border px-4 py-3"
      style={{
        background: 'linear-gradient(180deg, #182022 0%, #080C0D 100%)',
        borderColor: argbToCss(withAlpha(accent, 120)),
      }}
    >
      {children}
    </div>
  );
}

function Divider() {
  return <div className="h-px bg-white/15 my-2.5" />;
}

function SwitchRow({
  accent,
  title,
  sub,
  checked,
  onChange,
}: {
  accent: number;
  title: string;
  sub: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-0.5">
      <div>
        <div className="text-[15px] font-bold text-white">{title}</div>
        <div className="text-[11.5px] text-[#8E999B] mt-0.5 leading-snug">{sub}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => {
          Sfx.play(SfxId.CLICK);
          onChange(!checked);
        }}
        className="relative w-[48px] h-[26px] rounded-full shrink-0 transition-colors cursor-pointer"
        style={{
          backgroundColor: checked ? argbToCss(withAlpha(accent, 110)) : '#2A3134',
        }}
      >
        <span
          className="block w-[20px] h-[20px] rounded-full transition-transform duration-150"
          style={{
            backgroundColor: checked ? argbToCss(accent) : '#8E999B',
            transform: checked ? 'translateX(25px)' : 'translateX(3px)',
          }}
        />
      </button>
    </div>
  );
}

function SegmentedRow({
  accent,
  title,
  sub,
  options,
  selected,
  onPick,
}: {
  accent: number;
  title: string;
  sub: string;
  options: [string, string];
  selected: number;
  onPick: (i: number) => void;
}) {
  return (
    <div>
      <div className="text-[15px] font-bold text-white">{title}</div>
      <div className="text-[11.5px] text-[#8E999B] mt-0.5 mb-2.5">{sub}</div>
      <div className="grid grid-cols-2 gap-1.5">
        {options.map((name, i) => {
          const on = i === selected;
          return (
            <button
              key={name}
              type="button"
              onClick={() => {
                Sfx.play(SfxId.CLICK);
                onPick(i);
              }}
              style={
                on
                  ? {
                      background: `linear-gradient(180deg, ${argbToCss(accent)} 0%, ${argbToCss(lerpColor(accent, 0xff000000, 0.4))} 100%)`,
                      borderColor: argbToCss(lerpColor(accent, 0xffffffff, 0.5)),
                      color: '#0A0E0F',
                    }
                  : {
                      background: 'linear-gradient(180deg, #20292B 0%, #0A0E0F 100%)',
                      borderColor: argbToCss(withAlpha(accent, 90)),
                      color: '#FFFFFF',
                    }
              }
              className="h-[42px] rounded-[10px] border text-[14px] font-bold transition-transform active:scale-[0.96] cursor-pointer"
            >
              {name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// (Old 4-color PieceColorRow replaced by PieceSkinGrid in ThemeSkinSelector.tsx)

function ColorPickerRow({
  title,
  sub,
  selected,
  onPick,
}: {
  title: string;
  sub: string;
  selected: number;
  onPick: (i: number) => void;
}) {
  return (
    <div>
      <div className="text-[15px] font-bold text-white">{title}</div>
      <div className="text-[11.5px] text-[#8E999B] mt-0.5 mb-2">{sub}</div>
      <div className="flex items-center gap-2.5 pb-0.5">
        {GLOW_COLORS.map((col, i) => {
          const on = i === selected;
          return (
            <button
              key={GLOW_COLOR_NAMES[i]}
              type="button"
              title={GLOW_COLOR_NAMES[i]}
              onClick={() => {
                Sfx.play(SfxId.CLICK);
                onPick(i);
              }}
              className="w-[34px] h-[34px] rounded-full transition-transform active:scale-90 cursor-pointer"
              style={{
                backgroundColor: argbToCss(col),
                border: `${on ? 3 : 1}px solid ${on ? '#FFFFFF' : argbToCss(withAlpha(col, 150))}`,
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

const RULE_ROWS: [string, boolean][] = [
  ['กินคิง = จบเกมทันที', true],
  ['ระบบรุก / รุกจน', false],
  ['คิงห้ามเดินเข้าช่องที่ถูกโจมตี', false],
  ['เข้าป้อม (Castling)', false],
  ['เก็บเบี้ยผ่าน (En passant)', false],
];

export function SettingsScreen({
  settings,
  onBack,
}: {
  settings: SettingsState;
  onBack: () => void;
}) {
  const accent = accentOf(settings.boardTheme);

  let stepIdx = 1;
  let bestDiff = Infinity;
  for (let i = 0; i < TIME_STEPS.length; i++) {
    const d = Math.abs(TIME_STEPS[i] - settings.moveSeconds);
    if (d < bestDiff) {
      bestDiff = d;
      stepIdx = i;
    }
  }

  return (
    <div className="relative z-10 w-full h-full flex flex-col">
      {/* Header */}
      <div className="w-full max-w-[760px] mx-auto flex items-center px-3 pt-2.5 pb-1.5">
        <button
          type="button"
          onClick={() => {
            Sfx.play(SfxId.CLICK);
            onBack();
          }}
          style={{
            background: 'linear-gradient(180deg, #20292B 0%, #0A0E0F 100%)',
            borderColor: argbToCss(accent),
          }}
          className="h-[40px] px-3.5 rounded-[12px] border text-[14px] font-bold text-white transition-all hover:brightness-110 active:scale-95 cursor-pointer whitespace-nowrap"
        >
          ‹  กลับ
        </button>
        <h2
          className="flex-1 text-center text-[20px] font-black tracking-[0.06em] text-white"
          style={{ textShadow: `0 0 10px ${argbToCss(accent)}` }}
        >
          ตั้งค่า
        </h2>
        <div className="w-[70px]" />
      </div>

      {/* Scroll Body */}
      <div className="flex-1 overflow-y-auto px-4 pb-8">
        <div className="w-full max-w-[760px] mx-auto">
          <SectionTitle text="กติกาเกม" accent={accent} />
          <Card accent={accent}>
            <SegmentedRow
              accent={accent}
              title="เลือกกติกา"
              sub="สลับกติกาทั้งเกมได้ทันที มีผลตอนเริ่มเกมใหม่"
              options={['กติกาเดิม', 'หมากรุกสากล']}
              selected={settings.fideRules ? 1 : 0}
              onPick={(i) => Prefs.update({ fideRules: i === 1 })}
            />
            <Divider />
            {RULE_ROWS.map(([title, inOriginal]) => {
              const has = settings.fideRules ? !inOriginal : inOriginal;
              return (
                <div key={title} className="flex items-center justify-between py-[6px]">
                  <span className="text-[14px] text-white">{title}</span>
                  <span
                    className="text-[14px]"
                    style={{
                      color: has ? argbToCss(accent) : '#8E999B',
                      fontWeight: has ? 700 : 400,
                    }}
                  >
                    {has ? 'มี' : 'ไม่มี'}
                  </span>
                </div>
              );
            })}
          </Card>

          <SectionTitle text="กระดาน 10 รูปแบบและมุมมอง" accent={accent} />
          <Card accent={accent}>
            <div className="flex items-center justify-between mb-1">
              <div className="text-[15px] font-bold text-white">รูปแบบกระดานหมากรุก (10 แบบ)</div>
              <span className="text-[12px] font-bold" style={{ color: argbToCss(accent) }}>
                {BOARD_THEMES[settings.boardTheme]?.name}
              </span>
            </div>
            <div className="text-[11.5px] text-[#8E999B] mb-2.5">
              {BOARD_THEMES[settings.boardTheme]?.desc ?? 'เปลี่ยนธีมสี ลวดลาย และแสงกรอบกระดานได้ถึง 10 แบบ'}
            </div>
            <BoardThemeGrid
              selectedId={settings.boardTheme}
              accent={accent}
              onSelect={(id) => Prefs.update({ boardTheme: id })}
            />
            <Divider />
            <SegmentedRow
              accent={accent}
              title="มุมมองกระดานตอนเริ่มเกม"
              sub="ปรับสลับได้ระหว่างเล่นด้วยปุ่มในเกม"
              options={['มองจากด้านบน', '2.5D เอียง']}
              selected={settings.perspective ? 1 : 0}
              onPick={(i) => Prefs.update({ perspective: i === 1 })}
            />
          </Card>

          <SectionTitle text="เวลา" accent={accent} />
          <Card accent={accent}>
            <SwitchRow
              accent={accent}
              title="จำกัดเวลาต่อตา"
              sub="เปิดนาฬิกานับถอยหลังให้ผู้เล่นแต่ละตา (มีผลตอนเริ่มเกมใหม่)"
              checked={settings.timerOn}
              onChange={(v) => Prefs.update({ timerOn: v })}
            />
            <Divider />
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[15px] font-bold text-white">เวลาต่อตา</span>
                <span className="font-mono-num text-[15px] font-bold" style={{ color: argbToCss(accent) }}>
                  {formatSeconds(settings.moveSeconds)}
                </span>
              </div>
              <div className="text-[11.5px] text-[#8E999B] mt-0.5 mb-2">
                ตั้งได้ตั้งแต่ 10 วินาทีถึง 30 นาที  •  หมดเวลาแล้วระบบจะเดินหมากให้เอง
              </div>
              <input
                type="range"
                min={0}
                max={TIME_STEPS.length - 1}
                value={stepIdx}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  Prefs.update({ moveSeconds: TIME_STEPS[idx] });
                }}
                onMouseUp={() => Sfx.play(SfxId.SELECT)}
                onTouchEnd={() => Sfx.play(SfxId.SELECT)}
                className="w-full cursor-pointer"
                style={{ accentColor: argbToCss(accent) }}
              />
            </div>
          </Card>

          <SectionTitle text="เอฟเฟกต์" accent={accent} />
          <Card accent={accent}>
            <SwitchRow
              accent={accent}
              title="แสดงช่องที่เดินได้"
              sub="จุดเรืองแสง และกรอบสีบอกช่องที่กินหมากได้"
              checked={settings.hints}
              onChange={(v) => Prefs.update({ hints: v })}
            />
            <Divider />
            <SwitchRow
              accent={accent}
              title="ระบบนำทางการเล่น"
              sub="เส้นลูกศรชี้ทางที่ตัวหมากเดินได้จนสุดในแต่ละทิศ"
              checked={settings.guide}
              onChange={(v) => Prefs.update({ guide: v })}
            />
            <Divider />
            <SwitchRow
              accent={accent}
              title="กล้องสั่น"
              sub="สั่นเบา ๆ ตอนลงจอดและตอนกินหมาก"
              checked={settings.shake}
              onChange={(v) => Prefs.update({ shake: v })}
            />
            <Divider />
            <SwitchRow
              accent={accent}
              title="ประกายและเศษอนุภาค"
              sub="ปิดเพื่อให้เครื่องช้าลื่นขึ้น"
              checked={settings.particles}
              onChange={(v) => Prefs.update({ particles: v })}
            />
            <Divider />
            <SwitchRow
              accent={accent}
              title="เอฟเฟกต์สกิลตัวหมาก"
              sub="ออร่าประจำตัว เลเซอร์บิชอป คลื่นกระแทกเรือ ดาวกระจายม้า และท่าปิดเกม"
              checked={settings.pieceFx}
              onChange={(v) => Prefs.update({ pieceFx: v })}
            />
            <Divider />
            <SegmentedRow
              accent={accent}
              title="ระบบการกินหมาก"
              sub="สลับระหว่างระบบเดิม กับโหมดตัวหมากแปลงร่างโจมตีทำลายตัวหมากฝ่ายตรงข้าม"
              options={['ระบบเดิม', 'แปลงร่างโจมตี']}
              selected={settings.captureTransform ? 1 : 0}
              onPick={(i) => Prefs.update({ captureTransform: i === 1 })}
            />
          </Card>

          <SectionTitle text="สกินตัวหมาก 10 แบบและไฟเรืองแสง" accent={accent} />
          <Card accent={accent}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <div className="text-[15px] font-bold text-white">สกินตัวหมาก (10 แบบไม่ซ้ำ)</div>
              <span className="text-[12px] text-[#B9C4C7]">
                ขาว: <strong style={{ color: argbToCss(accent) }}>{PIECE_SKINS[settings.pieceSkinWhite]?.name}</strong>
                {' · '}
                ดำ: <strong style={{ color: argbToCss(accent) }}>{PIECE_SKINS[settings.pieceSkinBlack]?.name}</strong>
              </span>
            </div>
            <div className="text-[11.5px] text-[#8E999B] mb-2.5">
              เลือกเปลี่ยนทั้ง 2 ฝั่งพร้อมกัน หรือแยกสกินเฉพาะฝั่งขาวและฝั่งดำได้อิสระ
            </div>
            <PieceSkinGrid
              skinWhite={settings.pieceSkinWhite}
              skinBlack={settings.pieceSkinBlack}
              accent={accent}
              onPickBoth={(id) => Prefs.setBothPieceSkins(id)}
              onPickWhite={(id) => Prefs.update({ pieceSkinWhite: id })}
              onPickBlack={(id) => Prefs.update({ pieceSkinBlack: id })}
            />
            <Divider />
            <SwitchRow
              accent={accent}
              title="ไฟไล่ตัวหมาก"
              sub="ไล่แสงทีละตัวของฝั่งที่ถึงตาเดิน จากซ้ายไปขวาแล้ววนกลับ"
              checked={settings.pieceGlow}
              onChange={(v) => Prefs.update({ pieceGlow: v })}
            />
            <Divider />
            <ColorPickerRow
              title="สีไฟฝั่งดำ"
              sub="สีไฟไล่สำหรับตัวหมากฝั่งดำ"
              selected={settings.glowColorBlack}
              onPick={(i) => Prefs.update({ glowColorBlack: i })}
            />
            <Divider />
            <ColorPickerRow
              title="สีไฟฝั่งขาว"
              sub="สีไฟไล่สำหรับตัวหมากฝั่งขาว"
              selected={settings.glowColorWhite}
              onPick={(i) => Prefs.update({ glowColorWhite: i })}
            />
          </Card>

          <SectionTitle text="เสียง" accent={accent} />
          <Card accent={accent}>
            <SwitchRow
              accent={accent}
              title="เสียงเอฟเฟกต์"
              sub="เสียงเมนู เดินหมาก กินหมาก และจบเกม"
              checked={settings.sound}
              onChange={(v) => Prefs.update({ sound: v })}
            />
            <Divider />
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[15px] font-bold text-white">ความดังเสียง</span>
                <span className="font-mono-num text-[14px] font-bold" style={{ color: argbToCss(accent) }}>
                  {settings.volume}%
                </span>
              </div>
              <div className="text-[11.5px] text-[#8E999B] mt-0.5 mb-2">
                ปรับระดับความดังเสียงสังเคราะห์ภายในเกม
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={settings.volume}
                onChange={(e) => Prefs.update({ volume: Number(e.target.value) })}
                onMouseUp={() => Sfx.play(SfxId.SELECT)}
                onTouchEnd={() => Sfx.play(SfxId.SELECT)}
                className="w-full cursor-pointer"
                style={{ accentColor: argbToCss(accent) }}
              />
            </div>
          </Card>

          <SectionTitle text="ทั่วไป" accent={accent} />
          <Card accent={accent}>
            <SwitchRow
              accent={accent}
              title="แสดงอินโทรตอนเปิดแอพ"
              sub="โลโก้และชื่อผู้พัฒนาตอนเริ่มแอพ (แตะข้ามได้)"
              checked={settings.intro}
              onChange={(v) => Prefs.update({ intro: v })}
            />
          </Card>

          <div className="mt-5">
            <NeonButton
              label="คืนค่าเริ่มต้นทั้งหมด"
              accent={accent}
              onClick={() => Prefs.reset()}
              className="!h-[48px] !text-[14px]"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useRef } from 'react';
import { LogoArt, PartnerMarkKind, PartnerMarks, PieceBitmaps } from '../engine/art';
import { Ease, lerp, withAlpha } from '../engine/fx';
import { argbToCss } from '../engine/prefs';
import { Sfx, SfxId } from '../engine/sfx';

export function SplashScreen({ accent, onDone }: { accent: number; onDone: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const doneRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const finish = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    Sfx.stop(SfxId.INTRO);
    onDoneRef.current();
  };

  useEffect(() => {
    PieceBitmaps.preload();
    Sfx.play(SfxId.INTRO);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const startMs = performance.now();
    let rafId = 0;

    const drawCenteredText = (
      s: string,
      x: number,
      y: number,
      size: number,
      color: number,
      alpha: number,
      spacingPx: number,
      maxW: number,
      bold: boolean,
      glow: boolean,
      displayFont = false
    ) => {
      if (alpha <= 0) return;
      const fontFamily = displayFont ? '"Orbitron", sans-serif' : '"Noto Sans Thai", system-ui, sans-serif';
      ctx.save();
      ctx.font = `${bold ? '900' : '700'} ${size}px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      const measured = ctx.measureText(s).width;
      const finalSize = measured > maxW ? (size * maxW) / measured : size;
      ctx.font = `${bold ? '900' : '700'} ${finalSize}px ${fontFamily}`;
      if ('letterSpacing' in ctx) {
        (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${spacingPx}px`;
      }
      ctx.fillStyle = argbToCss(withAlpha(color, 255 * alpha));
      if (glow) {
        ctx.shadowColor = argbToCss(withAlpha(accent, 230 * alpha));
        ctx.shadowBlur = finalSize * 0.35;
      }
      ctx.fillText(s, x, y);
      ctx.restore();
    };

    const render = (now: number) => {
      const parent = canvas.parentElement;
      const cssW = parent ? parent.clientWidth : window.innerWidth;
      const cssH = parent ? parent.clientHeight : window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pw = Math.round(cssW * dpr);
      const ph = Math.round(cssH * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      const ms = now - startMs;
      const t = now / 1000;
      const r = Math.min(cssW * 0.27, cssH * 0.17);
      const cx = cssW / 2;
      const cy = cssH * 0.34;

      // Logo
      LogoArt.draw(ctx, cx, cy, r, accent, t, Ease.clamp01(ms / 1600));

      // Shock ring
      const rp = (ms - 1500) / 700;
      if (rp >= 0 && rp <= 1) {
        ctx.strokeStyle = argbToCss(withAlpha(accent, 200 * (1 - rp)));
        ctx.lineWidth = r * 0.06 * (1 - rp) + 1;
        ctx.beginPath();
        ctx.arc(cx, cy, r * (1 + 1.4 * Ease.outCubic(rp)), 0, Math.PI * 2);
        ctx.stroke();
      }

      // Game title
      const ta = Ease.clamp01((ms - 1400) / 700);
      const tsp = lerp(18, 3.5, Ease.outCubic((ms - 1400) / 1200));
      const ty = cy + r * 1.75 + (1 - ta) * r * 0.2;
      drawCenteredText(
        'THE SOVEREIGN',
        cx,
        ty,
        Math.min(cssW * 0.085, 42),
        0xffffffff,
        ta,
        tsp,
        cssW * 0.88,
        true,
        true,
        true
      );

      // Tagline
      const ga = Ease.clamp01((ms - 1900) / 600);
      drawCenteredText(
        'กระดานหมากรุก 2.5D  •  สองพลัง หนึ่งกระดาน',
        cx,
        ty + Math.min(cssW * 0.075, 34),
        Math.min(cssW * 0.036, 17),
        0xffb9c4c7,
        ga,
        0.5,
        cssW * 0.88,
        false,
        false
      );

      // Growing divider
      const dpx = Ease.outCubic((ms - 2200) / 600);
      const dy = cssH * 0.74;
      if (dpx > 0) {
        const half = Math.min(cssW * 0.3, 180) * dpx;
        const dg = ctx.createLinearGradient(cx - half, dy, cx + half, dy);
        dg.addColorStop(0, argbToCss(withAlpha(accent, 0)));
        dg.addColorStop(0.5, argbToCss(accent));
        dg.addColorStop(1, argbToCss(withAlpha(accent, 0)));
        ctx.strokeStyle = dg;
        ctx.lineWidth = Math.max(1, cssW * 0.004);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - half, dy);
        ctx.lineTo(cx + half, dy);
        ctx.stroke();
      }

      // Developer credit
      const ca = Ease.clamp01((ms - 2450) / 450);
      drawCenteredText(
        'พัฒนาโดย',
        cx,
        dy + Math.min(cssW * 0.085, 36),
        Math.min(cssW * 0.036, 16),
        0xff8e999b,
        ca,
        2,
        cssW * 0.8,
        false,
        false
      );

      const rowY = cssH * 0.845;
      const markRadius = Math.min(cssW * 0.055, cssH * 0.03, 24);
      const gap = Math.min(cssW * 0.19, 96);
      const marks: PartnerMarkKind[] = ['TUM', 'CLAUDE', 'GITHUB'];
      for (let i = 0; i < marks.length; i++) {
        const alpha = Ease.clamp01((ms - (2850 + i * 330)) / 480);
        if (alpha > 0) {
          ctx.save();
          ctx.globalAlpha = alpha;
          PartnerMarks.draw(ctx, marks[i], cx + (i - 1) * gap, rowY, markRadius);
          ctx.restore();
        }
      }

      if (ms >= 5000) {
        finish();
      } else if (!doneRef.current) {
        rafId = requestAnimationFrame(render);
      }
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      Sfx.stop(SfxId.INTRO);
    };
  }, [accent]);

  return (
    <div
      onClick={() => {
        Sfx.unlock();
        finish();
      }}
      className="fixed inset-0 z-30 cursor-pointer flex items-end justify-center"
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
      <span className="absolute bottom-3 text-[11px] text-white/35 tracking-wider pointer-events-none">
        แตะเพื่อข้าม
      </span>
    </div>
  );
}

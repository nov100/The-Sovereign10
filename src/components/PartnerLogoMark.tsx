import { useEffect, useRef } from 'react';
import { LogoArt, PartnerMarkKind, PartnerMarks, PieceBitmaps } from '../engine/art';

export function PartnerMarkCanvas({
  mark,
  width,
  height,
}: {
  mark: PartnerMarkKind;
  width: number;
  height: number;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    PieceBitmaps.preload();
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    let rafId = 0;
    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const radius = Math.min(width, height) * 0.34;
      PartnerMarks.draw(ctx, mark, width / 2, height / 2, radius);
      if (mark === 'TUM' && !PieceBitmaps.getTum()) {
        rafId = requestAnimationFrame(draw);
      }
    };
    draw();
    return () => cancelAnimationFrame(rafId);
  }, [mark, width, height]);

  return <canvas ref={ref} style={{ width, height }} className="shrink-0" />;
}

export function LogoCanvas({ accent, height = 170 }: { accent: number; height?: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const accentRef = useRef(accent);
  accentRef.current = accent;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const render = (now: number) => {
      const parent = canvas.parentElement;
      const cssW = parent ? parent.clientWidth : 300;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(cssW * dpr);
      const h = Math.round(height * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, height);
      const r = Math.min(cssW, height) * 0.36;
      LogoArt.draw(ctx, cssW / 2, height / 2, r, accentRef.current, now / 1000, 1);
      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [height]);

  return <canvas ref={ref} style={{ width: '100%', height }} className="block" />;
}

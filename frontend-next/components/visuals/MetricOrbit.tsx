'use client';

import { useEffect, useRef } from 'react';

type OrbitType = 'sphere' | 'ring' | 'wave' | 'cube';

// A decorative, procedural mesh. No dataset values are represented by the artwork.
export function MetricOrbit({ color, variant = 'ring' }: { color: string; variant?: OrbitType }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const size = 180;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size, size);
    const point = (u: number, v: number) => {
      let x: number, y: number, z: number;
      if (variant === 'sphere' || variant === 'cube') {
        const power = variant === 'cube' ? .45 : 1;
        const sp = (n: number) => Math.sign(n) * Math.pow(Math.abs(n), power);
        x = 49 * sp(Math.sin(u)) * sp(Math.cos(v));
        y = 49 * sp(Math.sin(u)) * sp(Math.sin(v));
        z = 49 * sp(Math.cos(u));
      } else {
        const twist = variant === 'wave' ? .23 * Math.sin(3 * u) : 0;
        const major = 44 + 5 * Math.cos(3 * u);
        const minor = 19 + 4 * Math.sin(2 * u);
        x = (major + minor * Math.cos(v + twist)) * Math.cos(u);
        y = (major + minor * Math.cos(v + twist)) * Math.sin(u);
        z = minor * Math.sin(v + twist) + (variant === 'wave' ? 15 * Math.sin(2 * u) : 0);
      }
      const tilt = variant === 'ring' ? .76 : 1.05;
      const ya = y * Math.cos(tilt) - z * Math.sin(tilt);
      const za = y * Math.sin(tilt) + z * Math.cos(tilt);
      const rotation = variant === 'cube' ? -.45 : .28;
      const xa = x * Math.cos(rotation) - ya * Math.sin(rotation);
      const yb = x * Math.sin(rotation) + ya * Math.cos(rotation);
      const perspective = 230 / (230 - za);
      return [size / 2 + xa * perspective, size / 2 + yb * perspective];
    };
    const sphere = variant === 'sphere' || variant === 'cube';
    const uMax = sphere ? Math.PI : Math.PI * 2;
    const draw = (constant: number, fixedU: boolean) => {
      ctx.beginPath();
      for (let j = 0; j <= 90; j++) {
        const variable = j / 90 * (fixedU ? Math.PI * 2 : uMax);
        const [x, y] = point(fixedU ? constant : variable, fixedU ? variable : constant);
        if (j === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    ctx.lineWidth = .46;
    ctx.strokeStyle = color;
    ctx.globalAlpha = .69;
    for (let i = 0; i < 30; i++) draw(i / 29 * uMax, true);
    ctx.globalAlpha = .37;
    for (let i = 0; i < 34; i++) draw(i / 34 * Math.PI * 2, false);
  }, [color, variant]);

  return <canvas ref={ref} className="diq-orbit" aria-hidden="true" />;
}

'use client';

import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useWorkspace } from '@/providers/workspace';

interface QualityDimension {
  dimension: string;
  score: number | null;
  measurement_type?: string;
}

export function QualityBarChart({ dimensions, height = 260 }: { dimensions: QualityDimension[]; height?: number }) {
  const { theme } = useWorkspace();
  const [reducedMotion, setReducedMotion] = useState(true);
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  const dark = theme === 'dark';
  const fg = dark ? '#B2B6B7' : '#55585C';
  const grid = dark ? '#2C3032' : '#D6D5CF';
  const measured = dark ? '#A6E7D4' : '#146B57';
  const inferred = dark ? '#F5BE98' : '#98542D';
  const data = dimensions
    .filter((d) => d.score != null)
    .map((d) => ({
      name: d.dimension.replace(/_/g, ' '),
      score: Number(d.score),
      inferred: d.measurement_type === 'inferred_proxy',
    }));

  if (!data.length) return null;
  return (
    <div>
      <div className="flex gap-4 text-body-sm text-light-on-surface-variant mb-2">
        <span className="flex items-center gap-2"><i className="w-3 h-2 rounded-sm" style={{background: measured}} />Measured</span>
        <span className="flex items-center gap-2"><i className="w-3 h-2 rounded-sm" style={{background: inferred}} />Inferred proxy</span>
      </div>
      <div style={{ width: '100%', height }} role="img" aria-label="Data quality score by dimension, from zero to one hundred percent">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ left: 0, right: 16, top: 6, bottom: 6 }}>
            <CartesianGrid horizontal={false} strokeDasharray="3 5" stroke={grid} />
            <XAxis type="number" domain={[0, 100]} tickFormatter={(value) => `${value}%`} tick={{ fontSize: 11, fill: fg }} axisLine={false} tickLine={false} />
            <YAxis type="category" dataKey="name" width={108} tick={{ fontSize: 11, fill: fg }} axisLine={false} tickLine={false} />
            <Tooltip cursor={{ fill: dark ? '#FFFFFF08' : '#00000008' }} contentStyle={{ background: dark ? '#17191B' : '#FFFFFF', border: `1px solid ${grid}`, borderRadius: 10, color: fg }} itemStyle={{ color: dark ? '#F1F2F0' : '#1C1D20' }} formatter={(value, name, item) => [`${value}%`, item.payload.inferred ? 'Inferred proxy' : 'Measured score']} />
            <Bar dataKey="score" radius={[0, 5, 5, 0]} barSize={16} isAnimationActive={!reducedMotion} animationDuration={650}>
              {data.map((entry) => <Cell key={entry.name} fill={entry.inferred ? inferred : measured} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

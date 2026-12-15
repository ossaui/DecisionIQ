'use client';

import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

interface QualityDimension {
  dimension: string;
  score: number | null;
  measurement_type?: string;
}

export function QualityBarChart({ dimensions, height = 260 }: { dimensions: QualityDimension[]; height?: number }) {
  const data = dimensions
    .filter((d) => d.score !== null && d.score !== undefined)
    .map((d) => ({
      name: d.dimension.replace(/_/g, ' '),
      score: Number(d.score),
      inferred: d.measurement_type === 'inferred_proxy',
    }));

  if (data.length === 0) return null;

  return (
    <div style={{ width: '100%', height }} role="img" aria-label="Data quality score by dimension">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ left: 8, right: 24, top: 8, bottom: 8 }}>
          <CartesianGrid horizontal={false} strokeDasharray="3 3" stroke="currentColor" opacity={0.15} />
          <XAxis type="number" domain={[0, 100]} tickFormatter={(value) => `${value}%`} tick={{ fontSize: 11 }} />
          <YAxis type="category" dataKey="name" width={118} tick={{ fontSize: 11 }} />
          <Tooltip formatter={(value) => [`${value}%`, 'Score']} />
          <Bar dataKey="score" radius={[0, 4, 4, 0]} barSize={16} isAnimationActive={false}>
            {data.map((entry) => (
              <Cell
                key={entry.name}
                fill={entry.inferred ? '#B45309' : entry.score >= 90 ? '#006A61' : '#0032C7'}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

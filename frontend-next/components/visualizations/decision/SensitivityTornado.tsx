'use client';

import React, { useMemo, useState } from 'react';
import type { ChartExportBundle, ChartTable, SensitivityData } from '@/types/visualization';
import { ChartContainer } from '@/components/visualizations/core/ChartContainer';
import { TooltipCard } from '@/components/visualizations/core/ChartTooltip';
import { ChartLegend } from '@/components/visualizations/core/ChartLegend';
import { formatChartValue, formatNumeric } from '@/lib/visualizations/formatters';
import { vizColor } from '@/lib/visualizations/theme';
import { makeChartTable, makeExportBundle } from '@/lib/visualizations/export';
import type { ChartShellProps } from '@/components/visualizations/statistical/HorizontalBarChart';

export function SensitivityTornado({
  data,
  title,
  chartId,
  datasetId,
  description,
  measurement,
  interpretation,
  importance,
  threshold,
  sourceEndpoint,
  loading,
  error,
  onRetry,
  height,
}: ChartShellProps & {
  data: SensitivityData;
  title: string;
  chartId: string;
  height?: number | string;
}) {
  const [active, setActive] = useState<string | null>(null);
  const domain = useMemo(() => {
    const values: number[] = [];
    for (const lever of data.levers) values.push(lever.low, lever.high);
    if (data.proposedOutcome !== null) values.push(data.proposedOutcome);
    let min = values.length ? Math.min(...values) : 0;
    let max = values.length ? Math.max(...values) : 1;
    if (min === max) {
      const pad = Math.max(1, Math.abs(min) * 0.1);
      min -= pad;
      max += pad;
    }
    const pad = (max - min) * 0.04;
    return { min: min - pad, max: max + pad, span: max - min + pad * 2 };
  }, [data.levers, data.proposedOutcome]);

  const proposedPct = data.proposedOutcome !== null ? Math.max(0, Math.min(100, ((data.proposedOutcome - domain.min) / domain.span) * 100)) : null;
  const table: ChartTable = useMemo(
    () =>
      makeChartTable(
        [
          { key: 'lever', label: 'Lever' },
          { key: 'low', label: 'Outcome at −10pp', align: 'right' },
          { key: 'high', label: 'Outcome at +10pp', align: 'right' },
          { key: 'swing', label: 'Swing |high − low|', align: 'right' },
        ],
        data.levers.map((lever) => ({ lever: lever.lever, low: lever.low, high: lever.high, swing: lever.swing })),
      ),
    [data.levers],
  );

  const exportBundle: ChartExportBundle = useMemo(
    () =>
      makeExportBundle({
        chartId,
        datasetId,
        title,
        sourceEndpoint,
        table,
        extra: {
          metric_name: data.metricName,
          scenario_type: data.scenarioType,
          baseline_outcome: data.baselineOutcome,
          proposed_outcome: data.proposedOutcome,
          swing_definition: data.swingDefinition,
          disclaimer: data.disclaimer,
        },
      }),
    [chartId, datasetId, title, sourceEndpoint, table, data],
  );

  const hasData = data.levers.length > 0;
  const activeLever = data.levers.find((lever) => lever.lever === active) ?? null;
  const baselineText = data.baselineOutcome !== null ? `Baseline outcome: ${formatChartValue(data.baselineOutcome, 'outcome_value')}. ` : '';
  const proposedText = data.proposedOutcome !== null ? `Proposed scenario outcome: ${formatChartValue(data.proposedOutcome, 'outcome_value')}. ` : '';
  return (
    <ChartContainer
      title={title}
      description={description}
      chartId={chartId}
      datasetId={datasetId}
      loading={loading}
      error={error}
      onRetry={onRetry}
      empty={!hasData}
      emptyMessage="No sensitivity levers are available for this simulation."
      table={table}
      exportBundle={exportBundle}
      measurement={measurement ?? `Sensitivity of ${data.metricName} to a ±10 percentage-point change in each lever.`}
      interpretation={interpretation ?? `${baselineText}${proposedText}${data.swingDefinition} Larger swings identify the levers that most affect the projected outcome.`}
      importance={importance ?? 'Use the ranking to decide which assumption needs the strongest evidence before acting.'}
      threshold={threshold ?? 'The vertical marker shows the proposed scenario outcome. A lever with a wide swing deserves scrutiny or a controlled test.'}
      minHeight={typeof height === 'number' ? height : 210}
    >
      <div className="flex flex-col gap-2">
        <ChartLegend
          items={[
            { label: 'Outcome range from −10pp to +10pp', color: vizColor('primary'), style: 'band' },
            { label: 'Proposed scenario outcome (marker)', color: vizColor('warning'), style: 'diamond' },
          ]}
        />
        <div role="list" aria-label={title} className="flex flex-col gap-2">
          {data.levers.map((lever) => {
            const barLeft = ((lever.low - domain.min) / domain.span) * 100;
            const barWidth = ((lever.high - lever.low) / domain.span) * 100;
            return (
              <div
                key={lever.lever}
                role="listitem"
                tabIndex={0}
                aria-label={`${lever.lever}: outcome from ${formatNumeric(lever.low, { maximumFractionDigits: 2 })} at minus 10 percentage points to ${formatNumeric(lever.high, { maximumFractionDigits: 2 })} at plus 10 percentage points; swing ${formatNumeric(lever.swing, { maximumFractionDigits: 2 })}`}
                onMouseEnter={() => setActive(lever.lever)}
                onMouseLeave={() => setActive((current) => (current === lever.lever ? null : current))}
                onFocus={() => setActive(lever.lever)}
                onBlur={() => setActive((current) => (current === lever.lever ? null : current))}
                className="relative grid grid-cols-1 sm:grid-cols-[minmax(120px,200px)_1fr_auto] items-center gap-x-2 gap-y-0.5 rounded px-1 py-0.5 hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container focus-visible:bg-light-surface-container-low"
              >
                <span className="text-body-sm text-light-on-surface dark:text-dark-on-surface break-words leading-tight">{lever.lever}</span>
                <div className="relative h-6 rounded-sm" style={{ background: 'var(--viz-track)' }} aria-hidden="true">
                  {proposedPct !== null && (
                    <span className="absolute top-0 bottom-0 w-0.5 -translate-x-1/2" style={{ left: `${proposedPct}%`, background: vizColor('warning') }} />
                  )}
                  <span
                    className="absolute top-1.5 bottom-1.5 rounded-sm"
                    style={{
                      left: `${Math.max(0, Math.min(100, barLeft))}%`,
                      width: `${Math.max(0.5, Math.min(100, barWidth))}%`,
                      background: vizColor('primary'),
                    }}
                  />
                </div>
                <span className="font-mono text-mono-sm tabular-nums text-light-on-surface dark:text-dark-on-surface whitespace-nowrap">
                  Swing {formatChartValue(lever.swing, 'outcome_value')}
                </span>
                {active === lever.lever && activeLever && (
                  <div className="absolute z-30 top-full left-2 mt-1">
                    <TooltipCard
                      title={activeLever.lever}
                      rows={[
                        { label: 'Outcome at −10pp', value: formatChartValue(activeLever.low, 'outcome_value') },
                        { label: 'Outcome at +10pp', value: formatChartValue(activeLever.high, 'outcome_value') },
                        { label: 'Swing', value: formatChartValue(activeLever.swing, 'outcome_value') },
                        { label: 'Proposed outcome', value: data.proposedOutcome !== null ? formatChartValue(data.proposedOutcome, 'outcome_value') : 'Not available' },
                        { label: 'Baseline outcome', value: data.baselineOutcome !== null ? formatChartValue(data.baselineOutcome, 'outcome_value') : 'Not available' },
                      ]}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <p className="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Proposed scenario outcome: {data.proposedOutcome !== null ? formatChartValue(data.proposedOutcome, 'outcome_value') : 'Not available'}
          {data.disclaimer ? ` · ${data.disclaimer}` : ''}
        </p>
      </div>
    </ChartContainer>
  );
}

'use client';

import React, { useMemo, useRef, useState } from 'react';
import type { ChartExportBundle, ChartTable, NetworkEdge, NetworkNode, RelationshipNetworkData } from '@/types/visualization';
import { ChartContainer } from '@/components/visualizations/core/ChartContainer';
import { ChartLegend } from '@/components/visualizations/core/ChartLegend';
import { formatCoefficient, formatCount, formatNumeric, formatPValue } from '@/lib/visualizations/formatters';
import { vizColor } from '@/lib/visualizations/theme';
import { makeChartTable, makeExportBundle } from '@/lib/visualizations/export';
import type { ChartShellProps } from './HorizontalBarChart';

const VIEW_WIDTH = 720;
const VIEW_HEIGHT = 380;

interface PositionedNode extends NetworkNode {
  x: number;
  y: number;
}

/** Deterministic force layout. No random values, no external graph library. */
function computeLayout(nodes: NetworkNode[], edges: NetworkEdge[]): PositionedNode[] {
  const count = nodes.length;
  if (count === 0) return [];
  const positioned: PositionedNode[] = nodes.map((node, index) => {
    const angle = (2 * Math.PI * index) / Math.max(1, count);
    const radius = Math.min(VIEW_WIDTH, VIEW_HEIGHT) * 0.33;
    return {
      ...node,
      x: VIEW_WIDTH / 2 + Math.cos(angle) * radius,
      y: VIEW_HEIGHT / 2 + Math.sin(angle) * radius,
    };
  });
  const byId = new Map(positioned.map((node) => [node.id, node]));
  const edgePairs = edges
    .map((edge) => ({ a: byId.get(edge.source), b: byId.get(edge.target) }))
    .filter((pair): pair is { a: PositionedNode; b: PositionedNode } => Boolean(pair.a && pair.b));
  const iterations = 120;
  for (let iter = 0; iter < iterations; iter += 1) {
    const dx = new Float64Array(count);
    const dy = new Float64Array(count);
    for (let i = 0; i < count; i += 1) {
      for (let j = i + 1; j < count; j += 1) {
        let vx = positioned[i].x - positioned[j].x;
        let vy = positioned[i].y - positioned[j].y;
        let distanceSq = vx * vx + vy * vy;
        if (distanceSq < 1) {
          vx = (i + 1) * 0.1;
          vy = (j + 1) * 0.1;
          distanceSq = vx * vx + vy * vy;
        }
        const distance = Math.sqrt(distanceSq);
        const force = 1900 / distanceSq;
        const fx = (vx / distance) * force;
        const fy = (vy / distance) * force;
        dx[i] += fx;
        dy[i] += fy;
        dx[j] -= fx;
        dy[j] -= fy;
      }
    }
    for (const pair of edgePairs) {
      const i = positioned.indexOf(pair.a);
      const j = positioned.indexOf(pair.b);
      if (i < 0 || j < 0) continue;
      const vx = pair.b.x - pair.a.x;
      const vy = pair.b.y - pair.a.y;
      const distance = Math.max(1, Math.hypot(vx, vy));
      const pull = (distance - 92) * 0.018;
      dx[i] += (vx / distance) * pull;
      dy[i] += (vy / distance) * pull;
      dx[j] -= (vx / distance) * pull;
      dy[j] -= (vy / distance) * pull;
    }
    for (let i = 0; i < count; i += 1) {
      const node = positioned[i];
      dx[i] += (VIEW_WIDTH / 2 - node.x) * 0.0025;
      dy[i] += (VIEW_HEIGHT / 2 - node.y) * 0.0025;
      node.x = Math.max(42, Math.min(VIEW_WIDTH - 42, node.x + Math.max(-18, Math.min(18, dx[i]))));
      node.y = Math.max(34, Math.min(VIEW_HEIGHT - 34, node.y + Math.max(-18, Math.min(18, dy[i]))));
    }
  }
  return positioned;
}

function edgeColor(edge: NetworkEdge): string {
  if (edge.edgeType.startsWith('numeric_pearson')) return edge.signedValue >= 0 ? vizColor('primary') : vizColor('secondary');
  if (edge.edgeType.startsWith('categorical')) return vizColor('muted');
  return vizColor('tertiary');
}

export function RelationshipNetworkChart({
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
  height = 340,
}: ChartShellProps & {
  data: RelationshipNetworkData;
  title: string;
  chartId: string;
  height?: number | string;
}) {
  const numericHeight = typeof height === 'number' ? height : 340;
  const [view, setView] = useState({ scale: 1, tx: 0, ty: 0 });
  const [activeNode, setActiveNode] = useState<string | null>(null);
  const [activeEdge, setActiveEdge] = useState<number | null>(null);
  const dragState = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);
  const positioned = useMemo(() => computeLayout(data.nodes, data.edges), [data.nodes, data.edges]);
  const nodeById = useMemo(() => new Map(positioned.map((node) => [node.id, node])), [positioned]);

  const table: ChartTable = useMemo(
    () =>
      makeChartTable(
        [
          { key: 'source', label: 'Source' },
          { key: 'target', label: 'Target' },
          { key: 'signed_value', label: 'Signed value', align: 'right' },
          { key: 'weight', label: 'Weight', align: 'right' },
          { key: 'p_value', label: 'p-value', align: 'right' },
          { key: 'edge_type', label: 'Edge type' },
        ],
        data.edges.map((edge) => ({
          source: edge.source,
          target: edge.target,
          signed_value: edge.signedValue,
          weight: edge.weight,
          p_value: edge.pValue,
          edge_type: edge.edgeType,
        })),
      ),
    [data.edges],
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
          nodes: data.nodes,
          edges: data.edges,
          total_edges_before_limit: data.totalEdgesBeforeLimit,
          legend: {
            numeric_node: 'circle',
            categorical_node: 'rounded square',
            positive_numeric_edge: 'blue solid',
            negative_numeric_edge: 'teal solid',
            categorical_edge: 'grey dashed',
            mixed_edge: 'terracotta dashed',
          },
        },
      }),
    [chartId, datasetId, title, sourceEndpoint, table, data],
  );

  const empty = data.nodes.length < 2 || data.edges.length === 0;
  const selectedEdge = activeEdge !== null ? data.edges[activeEdge] ?? null : null;
  const selectedNode = activeNode ? nodeById.get(activeNode) ?? null : null;
  const connectedEdges = selectedNode
    ? data.edges.filter((edge) => edge.source === selectedNode.id || edge.target === selectedNode.id)
    : [];

  const clampZoom = (scale: number) => Math.max(0.6, Math.min(3, scale));

  return (
    <ChartContainer
      title={title}
      description={description}
      chartId={chartId}
      datasetId={datasetId}
      loading={loading}
      error={error}
      onRetry={onRetry}
      empty={empty}
      emptyMessage="No relationship edges pass the backend reporting threshold."
      table={table}
      exportBundle={exportBundle}
      measurement={measurement}
      interpretation={interpretation}
      importance={importance}
      threshold={threshold}
      minHeight={numericHeight}
    >
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ChartLegend
            items={[
              { label: 'Numeric node', color: vizColor('primary'), style: 'dot' },
              { label: 'Categorical node', color: vizColor('secondary'), style: 'diamond' },
              { label: 'Positive numeric edge', color: vizColor('primary'), style: 'solid' },
              { label: 'Negative numeric edge', color: vizColor('secondary'), style: 'solid' },
              { label: 'Categorical / mixed edge (dashed)', color: vizColor('muted'), style: 'dashed' },
            ]}
          />
          <div className="flex items-center gap-1" role="group" aria-label="Network zoom controls">
            <button type="button" className="diq-btn-secondary py-1 px-2 text-label-sm" onClick={() => setView((current) => ({ ...current, scale: clampZoom(current.scale + 0.2) }))} aria-label="Zoom in">
              Zoom +
            </button>
            <button type="button" className="diq-btn-secondary py-1 px-2 text-label-sm" onClick={() => setView((current) => ({ ...current, scale: clampZoom(current.scale - 0.2) }))} aria-label="Zoom out">
              Zoom −
            </button>
            <button type="button" className="diq-btn-secondary py-1 px-2 text-label-sm" onClick={() => setView({ scale: 1, tx: 0, ty: 0 })}>
              Reset
            </button>
          </div>
        </div>
        <div className="overflow-hidden rounded border border-light-outline-variant dark:border-dark-outline-variant" style={{ height: numericHeight, background: 'var(--viz-surface)' }}>
          <svg
            viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
            className="w-full h-full select-none touch-none"
            style={{ cursor: dragState.current ? 'grabbing' : 'grab' }}
            role="img"
            aria-label={`Feature relationship network with ${data.nodes.length} nodes and ${data.edges.length} edges. Use the data table for full edge details.`}
            onPointerDown={(event) => {
              dragState.current = { x: event.clientX, y: event.clientY, tx: view.tx, ty: view.ty };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (!dragState.current) return;
              const dx = event.clientX - dragState.current.x;
              const dy = event.clientY - dragState.current.y;
              setView((current) => ({ ...current, tx: dragState.current!.tx + dx, ty: dragState.current!.ty + dy }));
            }}
            onPointerUp={(event) => {
              dragState.current = null;
              try {
                event.currentTarget.releasePointerCapture(event.pointerId);
              } catch {
                // Pointer capture may already be released.
              }
            }}
            onPointerCancel={() => {
              dragState.current = null;
            }}
            onWheel={(event) => {
              event.preventDefault();
              setView((current) => ({ ...current, scale: clampZoom(current.scale + (event.deltaY < 0 ? 0.12 : -0.12)) }));
            }}
          >
            <title>{title}</title>
            <desc>Drag to pan. Use the zoom buttons or mouse wheel to zoom. Hover or focus a node to see its edges.</desc>
            <g transform={`translate(${view.tx} ${view.ty}) scale(${view.scale})`}>
              {data.edges.map((edge, index) => {
                const source = nodeById.get(edge.source);
                const target = nodeById.get(edge.target);
                if (!source || !target) return null;
                const color = edgeColor(edge);
                const dashed = !edge.edgeType.startsWith('numeric_pearson');
                const isActive = activeEdge === index || (activeNode !== null && (edge.source === activeNode || edge.target === activeNode));
                return (
                  <g key={`${edge.source}-${edge.target}-${index}`}>
                    <line
                      x1={source.x}
                      y1={source.y}
                      x2={target.x}
                      y2={target.y}
                      stroke="transparent"
                      strokeWidth={12}
                      onPointerEnter={() => setActiveEdge(index)}
                      onPointerLeave={() => setActiveEdge((current) => (current === index ? null : current))}
                    />
                    <line
                      x1={source.x}
                      y1={source.y}
                      x2={target.x}
                      y2={target.y}
                      stroke={color}
                      strokeWidth={Math.max(1, edge.weight * 4)}
                      strokeOpacity={isActive ? 0.95 : 0.55}
                      strokeDasharray={dashed ? '5 4' : undefined}
                      pointerEvents="none"
                    />
                  </g>
                );
              })}
              {positioned.map((node) => {
                const isSelected = activeNode === node.id;
                const color = node.group === 'numeric' ? vizColor('primary') : vizColor('secondary');
                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x} ${node.y})`}
                    tabIndex={0}
                    role="button"
                    aria-label={`${node.group} feature ${node.id}`}
                    onPointerEnter={() => setActiveNode(node.id)}
                    onPointerLeave={() => setActiveNode((current) => (current === node.id ? null : current))}
                    onFocus={() => setActiveNode(node.id)}
                    onBlur={() => setActiveNode((current) => (current === node.id ? null : current))}
                    style={{ cursor: 'pointer', outline: 'none' }}
                  >
                    {node.group === 'numeric' ? (
                      <circle r={11} fill={color} stroke={isSelected ? 'var(--viz-axis)' : 'var(--viz-surface)'} strokeWidth={isSelected ? 2.5 : 1.5} />
                    ) : (
                      <rect x={-10} y={-10} width={20} height={20} rx={4} fill={color} stroke={isSelected ? 'var(--viz-axis)' : 'var(--viz-surface)'} strokeWidth={isSelected ? 2.5 : 1.5} />
                    )}
                    <text x={0} y={24} textAnchor="middle" fontSize="11" fill="var(--viz-axis)" style={{ paintOrder: 'stroke', stroke: 'var(--viz-surface)', strokeWidth: 3, strokeLinejoin: 'round' }}>
                      {node.id}
                    </text>
                    <title>{`${node.id} (${node.group})`}</title>
                  </g>
                );
              })}
            </g>
          </svg>
        </div>
        <div aria-live="polite" className="min-h-[52px] rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container px-3 py-2 text-body-sm">
          {selectedEdge ? (
            <div className="flex flex-col gap-0.5">
              <span className="font-mono text-mono-md">
                {selectedEdge.source} × {selectedEdge.target}: {selectedEdge.edgeType.startsWith('numeric') ? `r = ${formatCoefficient(selectedEdge.signedValue)}` : `value = ${formatCoefficient(selectedEdge.signedValue)}`}
              </span>
              <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Edge type: {selectedEdge.edgeType.replace(/_/g, ' ')} · weight {formatNumeric(selectedEdge.weight, { maximumFractionDigits: 3 })} · p = {formatPValue(selectedEdge.pValue)}
              </span>
            </div>
          ) : selectedNode ? (
            <div className="flex flex-col gap-0.5">
              <span className="font-mono text-mono-md">
                {selectedNode.id} · {selectedNode.group} · {connectedEdges.length} connection{connectedEdges.length === 1 ? '' : 's'}
              </span>
              <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {connectedEdges.length === 0
                  ? 'No retained edges connect to this feature.'
                  : connectedEdges
                      .slice(0, 4)
                      .map((edge) => `${edge.source === selectedNode.id ? edge.target : edge.source} (${formatCoefficient(edge.signedValue)})`)
                      .join(' · ') + (connectedEdges.length > 4 ? ` · +${connectedEdges.length - 4} more` : '')}
              </span>
            </div>
          ) : (
            <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Hover or focus a node or edge to inspect associations. Edge width follows association strength; drag to pan.
            </span>
          )}
        </div>
        {data.totalEdgesBeforeLimit > data.edges.length && (
          <p className="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Showing the first {data.edges.length} of {formatCount(data.totalEdgesBeforeLimit)} network edges. The data table contains the displayed edges.
          </p>
        )}
      </div>
    </ChartContainer>
  );
}

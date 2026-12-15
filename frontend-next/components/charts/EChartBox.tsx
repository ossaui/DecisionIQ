'use client';

import React, { useEffect, useRef } from 'react';
import type { ECharts, EChartsCoreOption } from 'echarts';

interface EChartBoxProps {
  option: EChartsCoreOption;
  height?: number | string;
  onEvents?: Record<string, (params: any) => void>;
  className?: string;
  title?: string;
}

/**
 * Temporary Phase 2 chart wrapper.
 *
 * ECharts stays until Phase 3 so every existing visualization keeps working.
 * The library is imported inside the effect, so it never runs during server rendering.
 */
export const EChartBox: React.FC<EChartBoxProps> = ({ option, height = 320, onEvents, className = '', title }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<ECharts | null>(null);
  const optionRef = useRef(option);
  const eventsRef = useRef(onEvents);
  optionRef.current = option;
  eventsRef.current = onEvents;

  useEffect(() => {
    let cancelled = false;
    let chart: ECharts | null = null;
    let observer: ResizeObserver | null = null;

    (async () => {
      const echarts = await import('echarts');
      if (cancelled || !ref.current) return;
      chart = echarts.init(ref.current);
      instanceRef.current = chart;
      observer = new ResizeObserver(() => chart?.resize());
      observer.observe(ref.current);
      chart.setOption(optionRef.current, true);
      if (eventsRef.current) {
        Object.entries(eventsRef.current).forEach(([evt, handler]) => {
          chart?.off(evt);
          chart?.on(evt, handler);
        });
      }
    })();

    return () => {
      cancelled = true;
      observer?.disconnect();
      chart?.dispose();
      instanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = instanceRef.current;
    if (!chart) return;
    chart.setOption(option, true);
    if (onEvents) {
      Object.entries(onEvents).forEach(([evt, handler]) => {
        chart.off(evt);
        chart.on(evt, handler);
      });
    }
  }, [option, onEvents]);

  const exportPng = () => {
    if (!instanceRef.current) return;
    const url = instanceRef.current.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#FFFFFF' });
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(title || 'chart').toLowerCase().replace(/\s+/g, '_')}.png`;
    a.click();
  };

  return (
    <div className={`relative group ${className}`}>
      <button
        type="button"
        onClick={exportPng}
        title="Export chart PNG"
        aria-label={`Export ${title || 'chart'} as PNG`}
        className="opacity-0 group-hover:opacity-100 focus:opacity-100 absolute top-1 right-1 z-10 px-2 py-1 rounded text-label-sm bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary transition-opacity duration-state-change"
      >
        PNG
      </button>
      <div ref={ref} style={{ width: '100%', height }} role="img" aria-label={title || 'Analytical chart'} />
    </div>
  );
};

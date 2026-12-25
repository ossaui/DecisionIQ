'use client';

import React, { useEffect, useRef } from 'react';
import type { ECharts, EChartsCoreOption } from 'echarts';
import { useWorkspace } from '@/providers/workspace';

interface EChartBoxProps {
  option: EChartsCoreOption;
  height?: number | string;
  onEvents?: Record<string, (params: any) => void>;
  className?: string;
  title?: string;
}

// Retheme legacy explicit chart colors without modifying series, values, or axes.
function themeOption(option: EChartsCoreOption, dark: boolean): EChartsCoreOption {
  const palette: Record<string, string> = {
    '#0032C7': dark ? '#A6E7D4' : '#146B57',
    '#006A61': dark ? '#C9B7F6' : '#725B8F',
    '#B45309': dark ? '#F5BE98' : '#98542D',
    '#892100': dark ? '#FCA5A5' : '#A42F34',
    '#F7F9FC': dark ? '#25292B' : '#F6F5F2',
    '#C4C5D9': dark ? '#626B70' : '#B0B4B5',
    '#747688': dark ? '#969B9D' : '#6D7176',
    '#86F2E4': dark ? '#A9C9E9' : '#3B6794',
  };
  function remap(value: any, key = ''): any {
    if (typeof value === 'string' && /color/i.test(key)) return palette[value.toUpperCase()] || value;
    if (Array.isArray(value)) return value.map((item) => remap(item, key));
    if (value && Object.getPrototypeOf(value) === Object.prototype) {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, remap(v, k)]));
    }
    return value;
  }
  const themed = remap(option);
  const foreground = dark ? '#B2B6B7' : '#55585C';
  const border = dark ? '#2C3032' : '#D6D5CF';
  const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    color: [palette['#0032C7'], palette['#006A61'], palette['#B45309'], palette['#86F2E4']],
    animationDuration: reduce ? 0 : 500,
    animationDurationUpdate: reduce ? 0 : 250,
    ...themed,
    animation: reduce ? false : themed.animation ?? true,
    textStyle: {color: foreground, fontFamily: 'Instrument Sans Variable, system-ui, sans-serif', ...themed.textStyle},
    tooltip: { backgroundColor: dark ? '#17191B' : '#FFFFFF', borderColor: border, textStyle: {color: dark ? '#F1F2F0' : '#1C1D20'}, ...themed.tooltip, renderMode: 'richText' },
  };
}

export const EChartBox: React.FC<EChartBoxProps> = ({ option, height = 320, onEvents, className = '', title }) => {
  const { theme } = useWorkspace();
  const dark = theme === 'dark';
  const ref = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<ECharts | null>(null);
  const optionRef = useRef(option);
  const darkRef = useRef(dark);
  darkRef.current = dark;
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
      chart.setOption(themeOption(optionRef.current, darkRef.current), true);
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
    chart.setOption(themeOption(option, dark), true);
    if (onEvents) {
      Object.entries(onEvents).forEach(([evt, handler]) => {
        chart.off(evt);
        chart.on(evt, handler);
      });
    }
  }, [option, onEvents, dark]);

  const exportPng = () => {
    if (!instanceRef.current) return;
    const url = instanceRef.current.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: dark ? '#121415' : '#FFFFFF' });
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

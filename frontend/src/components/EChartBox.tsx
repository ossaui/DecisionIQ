import React, { useEffect, useRef } from 'react';
import * as echarts from 'echarts';

interface EChartBoxProps {
  option: echarts.EChartsCoreOption;
  height?: number | string;
  onEvents?: Record<string, (params: any) => void>;
  className?: string;
  title?: string;
}

export const EChartBox: React.FC<EChartBoxProps> = ({ option, height = 320, onEvents, className = '', title }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    const chart = echarts.init(ref.current);
    instanceRef.current = chart;
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(ref.current);
    return () => {
      observer.disconnect();
      chart.dispose();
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
        className="opacity-0 group-hover:opacity-100 absolute top-1 right-1 z-10 px-2 py-1 rounded text-label-sm bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary transition-opacity duration-state-change"
      >
        PNG
      </button>
      <div ref={ref} style={{ width: '100%', height }} />
    </div>
  );
};

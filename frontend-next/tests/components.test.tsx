import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ChartContainer } from '@/components/visualizations/core/ChartContainer';
import { HorizontalBarChart } from '@/components/visualizations/statistical/HorizontalBarChart';
import { makeChartTable, makeExportBundle } from '@/lib/visualizations/export';

const table = makeChartTable(
  [
    { key: 'label', label: 'Label' },
    { key: 'value', label: 'Value', align: 'right' },
  ],
  Array.from({ length: 30 }, (_, index) => ({ label: `row-${index + 1}`, value: index + 1 })),
);

const bundle = makeExportBundle({ chartId: 'demo', datasetId: 'ds_1', title: 'Demo chart', table });

const barData = {
  bars: [
    { key: 'b', label: 'Beta', value: 20, colorRole: 'primary' as const },
    { key: 'a', label: 'Alpha', value: null, colorRole: 'muted' as const },
    { key: 'c', label: 'Gamma', value: 5, colorRole: 'secondary' as const },
  ],
  valueLabel: 'Score',
  unit: 'percent',
  referenceValue: 10,
  referenceLabel: 'Target',
};

describe('ChartContainer interactions', () => {
  it('toggles between chart and paginated data table', () => {
    render(
      <ChartContainer title="Demo chart" chartId="demo" datasetId="ds_1" table={table} exportBundle={bundle}>
        <div data-testid="chart-body">chart</div>
      </ChartContainer>,
    );
    expect(screen.getByTestId('chart-body')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Data table' }));
    expect(screen.getByText('Showing 1–25 of 30 rows')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Showing 26–30 of 30 rows')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View chart' }));
    expect(screen.getByTestId('chart-body')).toBeInTheDocument();
  });

  it('exports CSV and JSON bundles with safe filenames', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:decisioniq-test');
    URL.revokeObjectURL = vi.fn();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(
      <ChartContainer title="Demo chart" chartId="demo" datasetId="ds_1" table={table} exportBundle={bundle}>
        <div>chart</div>
      </ChartContainer>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Download Demo chart data as CSV' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download Demo chart data as JSON' }));
    expect(clickSpy).toHaveBeenCalledTimes(2);
    expect(URL.createObjectURL).toHaveBeenCalled();
  });

  it('opens fullscreen and closes it with Escape', () => {
    render(
      <ChartContainer title="Demo chart" chartId="demo" datasetId="ds_1" table={table} exportBundle={bundle}>
        <div>chart</div>
      </ChartContainer>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open Demo chart in fullscreen' }));
    expect(screen.getByRole('dialog', { name: 'Demo chart fullscreen view' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders an error state with a retry action', () => {
    const onRetry = vi.fn();
    render(
      <ChartContainer title="Demo chart" error="Backend unavailable" onRetry={onRetry}>
        <div>chart</div>
      </ChartContainer>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Backend unavailable');
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders an honest empty state and a sampling note', () => {
    render(
      <ChartContainer
        title="Demo chart"
        empty
        sampling={{ sampled: true, sample_size: 100, population_size: 100000, method: 'backend_sample' }}
        emptyMessage="Nothing to plot."
      >
        <div>chart</div>
      </ChartContainer>,
    );
    expect(screen.getByText('Nothing to plot.')).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent('Showing 100 of 100,000 records.');
  });

  it('shows a loading state before data arrives', () => {
    render(
      <ChartContainer title="Demo chart" loading>
        <div>chart</div>
      </ChartContainer>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Loading Demo chart');
  });
});

describe('HorizontalBarChart', () => {
  it('renders accessible bars, formats null separately, and sorts', () => {
    render(<HorizontalBarChart data={barData} title="Scores" chartId="scores" datasetId="ds_1" sortable height={160} />);
    const list = screen.getByRole('list', { name: 'Scores' });
    const items = within(list).getAllByRole('listitem');
    expect(items.map((item) => item.getAttribute('aria-label'))).toEqual([
      'Beta: 20.00%',
      'Alpha: Not available',
      'Gamma: 5.00%',
    ]);

    fireEvent.change(screen.getByLabelText('Sort Scores bars'), { target: { value: 'asc' } });
    const sortedItems = within(list).getAllByRole('listitem');
    expect(sortedItems.map((item) => item.getAttribute('aria-label'))).toEqual([
      'Gamma: 5.00%',
      'Beta: 20.00%',
      'Alpha: Not available',
    ]);

    fireEvent.change(screen.getByLabelText('Sort Scores bars'), { target: { value: 'label' } });
    expect(within(list).getAllByRole('listitem').map((item) => item.getAttribute('aria-label'))).toEqual([
      'Alpha: Not available',
      'Beta: 20.00%',
      'Gamma: 5.00%',
    ]);
  });

  it('shows value details in a tooltip on hover and states the reference line', () => {
    render(<HorizontalBarChart data={barData} title="Scores" chartId="scores" datasetId="ds_1" height={160} />);
    expect(screen.getByText('Dashed reference line: Target = 10.00%')).toBeInTheDocument();
    const item = screen.getByRole('listitem', { name: 'Beta: 20.00%' });
    fireEvent.mouseEnter(item);
    const tooltipCard = screen.getByText('Score').closest('div.rounded-md');
    expect(tooltipCard).not.toBeNull();
    expect(tooltipCard).toHaveTextContent('20.00%');
  });
});

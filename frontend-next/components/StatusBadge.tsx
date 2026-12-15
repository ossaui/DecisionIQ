'use client';
import React from 'react';

const STATUS_MAP: Record<string, { label: string; cls: string }> = {
  completed: { label: 'Completed', cls: 'bg-success-container text-on-success-container' },
  passed: { label: 'Passed', cls: 'bg-success-container text-on-success-container' },
  trusted: { label: 'Trusted', cls: 'bg-success-container text-on-success-container' },
  feasible: { label: 'Feasible', cls: 'bg-success-container text-on-success-container' },
  ready: { label: 'Ready', cls: 'bg-success-container text-on-success-container' },
  consistent: { label: 'Consistent', cls: 'bg-success-container text-on-success-container' },
  computed: { label: 'Computed', cls: 'bg-success-container text-on-success-container' },
  evaluated: { label: 'Evaluated', cls: 'bg-success-container text-on-success-container' },
  completed_with_warnings: { label: 'Completed w/ Warnings', cls: 'bg-warning-container text-on-warning-container' },
  caution: { label: 'Caution', cls: 'bg-warning-container text-on-warning-container' },
  partial: { label: 'Partial', cls: 'bg-warning-container text-on-warning-container' },
  warning: { label: 'Warning', cls: 'bg-warning-container text-on-warning-container' },
  limited: { label: 'Limited', cls: 'bg-warning-container text-on-warning-container' },
  issues_detected: { label: 'Issues Detected', cls: 'bg-warning-container text-on-warning-container' },
  failed: { label: 'Failed', cls: 'bg-light-error-container text-light-on-error-container' },
  blocked: { label: 'Blocked', cls: 'bg-light-error-container text-light-on-error-container' },
  not_feasible: { label: 'Not Feasible', cls: 'bg-light-error-container text-light-on-error-container' },
  critical: { label: 'Critical', cls: 'bg-light-error-container text-light-on-error-container' },
  high: { label: 'High', cls: 'bg-light-error-container text-light-on-error-container' },
  not_applicable: { label: 'Not Applicable', cls: 'bg-light-surface-container text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant' },
  insufficient_data: { label: 'Insufficient Data', cls: 'bg-light-surface-container text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant' },
  skipped: { label: 'Skipped', cls: 'bg-light-surface-container text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant' },
  running: { label: 'Running', cls: 'bg-light-primary text-light-on-primary' },
  pending: { label: 'Pending', cls: 'bg-light-surface-container text-light-on-surface-variant' },
  cancelled: { label: 'Cancelled', cls: 'bg-light-surface-container text-light-on-surface-variant' },
};

export const StatusBadge: React.FC<{ status?: string | null; text?: string }> = ({ status, text }) => {
  const key = String(status || 'pending').toLowerCase();
  const cfg = STATUS_MAP[key] || {
    label: String(status || 'Unknown').replace(/_/g, ' '),
    cls: 'bg-light-surface-container text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant',
  };
  return (
    <span className={`inline-flex items-center px-gutter-sm py-gutter-xs rounded-full font-label text-label-md whitespace-nowrap ${cfg.cls}`}>
      {text || cfg.label}
    </span>
  );
};

export const HonestStateCard: React.FC<{
  title: string;
  status: string;
  reason?: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, status, reason, actionLabel, onAction }) => (
  <div className="diq-card flex flex-col items-start gap-gutter-md">
    <div className="flex items-center justify-between w-full gap-gutter-md">
      <h3 className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">{title}</h3>
      <StatusBadge status={status} />
    </div>
    <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
      {reason || 'This analytical module is not applicable or lacks sufficient evidence for the active dataset.'}
    </p>
    {actionLabel && onAction && (
      <button type="button" onClick={onAction} className="diq-btn-secondary">
        {actionLabel}
      </button>
    )}
  </div>
);

'use client';
import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { HonestStateCard, StatusBadge } from '@/components/StatusBadge';
import { HorizontalBarChart } from '@/components/visualizations/statistical/HorizontalBarChart';
import { adaptQualityBars, adaptValidationBars } from '@/lib/visualizations/adapters';
import { api } from '@/lib/api/client';
import { useWorkspace } from '@/providers/workspace';

export const QualityPage: React.FC = () => {
  const { activeDatasetId, activeVersionId, setPage } = useWorkspace();
  const q = useQuery({
    queryKey: ['quality', activeDatasetId, activeVersionId],
    queryFn: () => api.getQuality(activeDatasetId!, activeVersionId),
    enabled: !!activeDatasetId,
  });

  if (!activeDatasetId) return <HonestStateCard title="Data Quality" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;
  if (q.isError) return <HonestStateCard title="Data Quality" status="error" reason={`Could not load quality: ${q.error instanceof Error ? q.error.message : 'request failed'}`} actionLabel="Retry" onAction={() => q.refetch()} />;
  const data = q.data;
  if (!data) return <div className="diq-card">Loading 7-dimension quality assessment...</div>;
  let chart: { data: ReturnType<typeof adaptQualityBars> | null; error: string | null };
  try {
    chart = { data: adaptQualityBars(data), error: null };
  } catch (error) {
    chart = { data: null, error: error instanceof Error ? error.message : 'Quality data could not be read.' };
  }

  return (
    <div className="flex flex-col gap-gutter-xl">
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg">7-Dimension Data Quality</h1>
          <p className="text-body-md text-light-on-surface-variant">{data.disclaimer}</p>
        </div>
        <div className="flex items-center gap-gutter-md">
          <span className="font-headline text-headline-lg tabular-nums">{data.overall_measured_quality_score ?? 'N/A'}%</span>
          <StatusBadge status={(data.overall_measured_quality_score ?? 0) >= 85 ? 'passed' : 'warning'} text={`Grade ${data.quality_grade}`} />
        </div>
      </section>

      <HorizontalBarChart
        data={chart.data ?? { bars: [], valueLabel: 'Quality score', unit: 'percent' }}
        title="Quality Scores by Dimension"
        chartId="quality-dimensions"
        datasetId={`${activeDatasetId}:${activeVersionId ?? 'active'}`}
        sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/quality`}
        description="Measured structural quality scores and inferred accuracy proxies."
        measurement="Score from 0 to 100% for each of the seven quality dimensions."
        interpretation="The dashed line marks the 90% target. Amber bars are inferred proxies. Hover or focus a bar to read the evidence."
        importance="Identifies strengths and weak points before analysis or modeling."
        threshold="Scores below 90% need review; inferred proxies are flags, not measured facts."
        error={chart.error}
        sortable
        height={220}
      />

      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-lg">
        {(data.dimensions || []).map((d: any) => (
          <article key={d.dimension} className="diq-card flex flex-col justify-between gap-gutter-sm">
            <div className="flex items-center justify-between">
              <h2 className="font-title text-title-md capitalize">{d.dimension.replace(/_/g, ' ')}</h2>
              <StatusBadge
                status={d.status === 'not_applicable' ? 'not_applicable' : d.measurement_type === 'inferred_proxy' ? 'warning' : 'passed'}
                text={d.measurement_type.replace(/_/g, ' ')}
              />
            </div>
            <div className="font-headline text-headline-lg tabular-nums">
              {d.score !== null && d.score !== undefined ? `${d.score}%` : 'Not Applicable'}
            </div>
            <p className="text-body-sm text-light-on-surface-variant">{d.evidence}</p>
          </article>
        ))}
      </section>
    </div>
  );
};

export const ContractsPage: React.FC = () => {
  const { activeDatasetId, activeVersionId, pushToast, setPage } = useWorkspace();
  const contractQ = useQuery({
    queryKey: ['contract', activeDatasetId],
    queryFn: () => api.getContract(activeDatasetId!),
    enabled: !!activeDatasetId,
  });
  const valQ = useQuery({
    queryKey: ['validation', activeDatasetId, activeVersionId],
    queryFn: () => api.getValidation(activeDatasetId!, activeVersionId),
    enabled: !!activeDatasetId,
  });

  const [draftContract, setDraftContract] = useState<any>(null);
  const [excCol, setExcCol] = useState('Description');
  const [excPattern, setExcPattern] = useState('damag|missing|lost|broken|charity|adjust');
  const [excJust, setExcJust] = useState('Verified warehouse stock adjustment / write-off event');

  useEffect(() => {
    if (contractQ.data?.contract) setDraftContract(JSON.parse(JSON.stringify(contractQ.data.contract)));
  }, [contractQ.data]);

  if (!activeDatasetId) return <HonestStateCard title="Contracts & Validation" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;

  const saveContract = async () => {
    try {
      await api.saveContract(activeDatasetId, draftContract);
      await valQ.refetch();
      pushToast('success', 'Data contract updated and re-validated.');
    } catch (err: any) {
      pushToast('error', err.message);
    }
  };

  const registerException = async (ruleId: string) => {
    try {
      await api.addRuleException(activeDatasetId, {
        rule_id: ruleId,
        industry: valQ.data?.business_rules?.industry || 'generic',
        scope: 'predicate',
        predicate_column: excCol,
        predicate_pattern: excPattern,
        disposition: 'accepted_exception',
        justification: excJust,
        approved_by: 'analyst',
      });
      await valQ.refetch();
      pushToast('success', `Registered auditable exception for ${ruleId}.`);
    } catch (err: any) {
      pushToast('error', err.message);
    }
  };

  const br = valQ.data?.business_rules;
  const schema = valQ.data?.schema;
  const constraints = valQ.data?.constraints;
  let validationChart: { data: ReturnType<typeof adaptValidationBars> | null; error: string | null } = { data: null, error: null };
  if (valQ.data) {
    try {
      validationChart = { data: adaptValidationBars(valQ.data), error: null };
    } catch (error) {
      validationChart = { data: null, error: error instanceof Error ? error.message : 'Validation data could not be read.' };
    }
  }

  return (
    <div className="flex flex-col gap-gutter-xl">
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg">Visual Data Contract Builder & Contextual Validation</h1>
          <p className="text-body-md text-light-on-surface-variant">
            Configure column contracts visually, inspect schema/constraint violations, and classify business-rule exceptions with audit trail.
          </p>
        </div>
        {draftContract && (
          <button type="button" onClick={saveContract} className="diq-btn-primary">
            Save Contract & Re-Validate
          </button>
        )}
      </section>

      {/* Summary Cards */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-gutter-lg">
        <article className="diq-card">
          <div className="flex justify-between items-center mb-2">
            <span className="font-label text-label-md">Schema Validation</span>
            <StatusBadge status={schema?.status} />
          </div>
          <div className="font-mono text-mono-lg tabular-nums">{schema?.summary?.affected_rows?.toLocaleString() ?? 0} flagged rows</div>
          <div className="text-body-sm text-light-on-surface-variant mt-1">{schema?.summary?.total_issues ?? 0} schema issue(s)</div>
        </article>
        <article className="diq-card">
          <div className="flex justify-between items-center mb-2">
            <span className="font-label text-label-md">Constraint Validation</span>
            <StatusBadge status={constraints?.status} />
          </div>
          <div className="font-mono text-mono-lg tabular-nums">{constraints?.summary?.affected_rows?.toLocaleString() ?? 0} flagged rows</div>
          <div className="text-body-sm text-light-on-surface-variant mt-1">{constraints?.summary?.failed_checks ?? 0} failed check(s)</div>
        </article>
        <article className="diq-card">
          <div className="flex justify-between items-center mb-2">
            <span className="font-label text-label-md">Contextual Business Rules</span>
            <StatusBadge status={br?.status} />
          </div>
          <div className="font-mono text-mono-lg tabular-nums">{br?.summary?.affected_rows?.toLocaleString() ?? 0} flagged rows</div>
          <div className="text-body-sm text-light-on-surface-variant mt-1">{br?.exceptions?.length ?? 0} active exception(s)</div>
        </article>
      </section>

      <HorizontalBarChart
        data={validationChart.data ?? { bars: [], valueLabel: 'Affected rows', unit: 'rows' }}
        title="Validation Flags by Layer"
        chartId="validation-flag-counts"
        datasetId={`${activeDatasetId}:${activeVersionId ?? 'active'}`}
        sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/validation`}
        description="Rows flagged by schema, constraint, and contextual business-rule validation."
        measurement="Number of affected rows for each validation layer or business rule, as counted by the backend."
        interpretation="Longer bars mean more rows are flagged. Business-rule bars are colored by severity. Hover or focus a bar for the rule impact and exception count."
        importance="Shows where data contract violations concentrate so remediation can be prioritized."
        threshold="Flagged rows are not automatically invalid; contextual rules may reflect legitimate business events. Review exceptions before cleaning."
        error={validationChart.error}
        emptyMessage={valQ.isLoading ? 'Loading validation report...' : 'No validation counts are available.'}
        sortable
        height={200}
      />

      {/* Contextual Validation Triage & Subgroup Dispositions */}
      {br && (br.issues?.length > 0 || br.contextual_events?.length > 0) && (
        <section className="diq-card flex flex-col gap-gutter-lg">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-title text-title-md">Contextual Rule Triage & Business Events</h2>
              <p className="text-body-sm text-light-on-surface-variant">{br.interpretation}</p>
            </div>
            {br.disposition_summary && (
              <div className="flex flex-wrap gap-2">
                {Object.entries(br.disposition_summary).map(([k, v]: any) =>
                  v > 0 ? (
                    <span key={k} className="diq-pill bg-light-surface-container text-light-on-surface font-mono">
                      {k.replace(/_/g, ' ')}: {Number(v).toLocaleString()}
                    </span>
                  ) : null,
                )}
              </div>
            )}
          </div>

          {(br.issues || []).map((iss: any) => (
            <div key={iss.rule_id} className="p-gutter-lg rounded border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-gutter-md">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-mono-md font-semibold">{iss.rule_id}</span> — <span className="font-title text-title-md">{iss.name}</span>
                  <div className="text-body-sm text-light-on-surface-variant">{iss.business_impact}</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-mono-sm tabular-nums">{iss.affected_rows.toLocaleString()} rows ({iss.excepted_rows || 0} excepted)</span>
                  <StatusBadge status={iss.severity} />
                </div>
              </div>

              {(iss.subgroups || []).map((sg: any, idx: number) => (
                <div key={idx} className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="font-label text-label-md">{sg.category.replace(/_/g, ' ')}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-mono-sm tabular-nums">{sg.count.toLocaleString()} rows</span>
                      <StatusBadge status={sg.disposition === 'legitimate_business_event' || sg.disposition === 'accepted_exception' ? 'passed' : sg.disposition === 'confirmed_invalid' ? 'failed' : 'warning'} text={sg.disposition.replace(/_/g, ' ')} />
                    </div>
                  </div>
                  <p className="text-body-sm text-light-on-surface-variant">{sg.evidence}</p>
                  <p className="text-body-sm text-light-primary dark:text-dark-primary">Action: {sg.recommended_action}</p>
                </div>
              ))}

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-light-outline-variant/60">
                <input
                  value={excCol}
                  onChange={(e) => setExcCol(e.target.value)}
                  placeholder="Predicate column"
                  className="px-2 py-1 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm w-36"
                />
                <input
                  value={excPattern}
                  onChange={(e) => setExcPattern(e.target.value)}
                  placeholder="Regex pattern"
                  className="px-2 py-1 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm w-56"
                />
                <input
                  value={excJust}
                  onChange={(e) => setExcJust(e.target.value)}
                  placeholder="Audit justification"
                  className="px-2 py-1 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm flex-1 min-w-[200px]"
                />
                <button type="button" onClick={() => registerException(iss.rule_id)} className="diq-btn-secondary py-1 px-3 text-label-md">
                  Register Exception
                </button>
              </div>
            </div>
          ))}

          {(br.contextual_events || []).map((ev: any, idx: number) => (
            <div key={idx} className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container flex items-center justify-between gap-4">
              <div>
                <div className="font-label text-label-md">{ev.event_type.replace(/_/g, ' ')}</div>
                <p className="text-body-sm text-light-on-surface-variant">{ev.evidence}</p>
              </div>
              <div className="text-right shrink-0">
                <div className="font-mono text-mono-md tabular-nums">{ev.affected_rows.toLocaleString()} rows</div>
                <StatusBadge status={ev.disposition === 'legitimate_business_event' ? 'passed' : 'warning'} text={ev.disposition.replace(/_/g, ' ')} />
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Visual Contract Builder Table */}
      {draftContract && (
        <section className="diq-card flex flex-col gap-gutter-md">
          <h2 className="font-title text-title-md">Visual Data Contract Builder ({draftContract.name})</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-light-surface-container-low dark:bg-dark-surface-container border-b border-light-outline-variant">
                <tr>
                  <th className="px-3 py-2 font-label text-label-md">Column</th>
                  <th className="px-3 py-2 font-label text-label-md">Type</th>
                  <th className="px-3 py-2 font-label text-label-md">Required</th>
                  <th className="px-3 py-2 font-label text-label-md">Nullable</th>
                  <th className="px-3 py-2 font-label text-label-md">Min</th>
                  <th className="px-3 py-2 font-label text-label-md">Max</th>
                  <th className="px-3 py-2 font-label text-label-md">Severity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant/60">
                {Object.entries(draftContract.columns).map(([colName, def]: [string, any]) => (
                  <tr key={colName}>
                    <td className="px-3 py-2 font-mono text-mono-sm">{colName}</td>
                    <td className="px-3 py-2">
                      <select
                        value={def.dtype}
                        onChange={(e) =>
                          setDraftContract((prev: any) => ({
                            ...prev,
                            columns: { ...prev.columns, [colName]: { ...def, dtype: e.target.value } },
                          }))
                        }
                        className="px-2 py-1 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm"
                      >
                        {['integer', 'float', 'numeric', 'string', 'datetime', 'boolean', 'category'].map((dt) => (
                          <option key={dt} value={dt}>{dt}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={!!def.required}
                        onChange={(e) =>
                          setDraftContract((prev: any) => ({
                            ...prev,
                            columns: { ...prev.columns, [colName]: { ...def, required: e.target.checked } },
                          }))
                        }
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={!!def.nullable}
                        onChange={(e) =>
                          setDraftContract((prev: any) => ({
                            ...prev,
                            columns: { ...prev.columns, [colName]: { ...def, nullable: e.target.checked } },
                          }))
                        }
                      />
                    </td>
                    <td className="px-3 py-2">
                      {['integer', 'float', 'numeric'].includes(def.dtype) ? (
                        <input
                          type="number"
                          value={def.minimum ?? ''}
                          onChange={(e) =>
                            setDraftContract((prev: any) => ({
                              ...prev,
                              columns: { ...prev.columns, [colName]: { ...def, minimum: e.target.value === '' ? null : Number(e.target.value) } },
                            }))
                          }
                          className="w-20 px-2 py-1 rounded bg-light-surface-container-low border border-light-outline-variant font-mono text-mono-sm"
                        />
                      ) : (
                        <span className="text-light-outline">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {['integer', 'float', 'numeric'].includes(def.dtype) ? (
                        <input
                          type="number"
                          value={def.maximum ?? ''}
                          onChange={(e) =>
                            setDraftContract((prev: any) => ({
                              ...prev,
                              columns: { ...prev.columns, [colName]: { ...def, maximum: e.target.value === '' ? null : Number(e.target.value) } },
                            }))
                          }
                          className="w-20 px-2 py-1 rounded bg-light-surface-container-low border border-light-outline-variant font-mono text-mono-sm"
                        />
                      ) : (
                        <span className="text-light-outline">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <select
                        value={def.severity}
                        onChange={(e) =>
                          setDraftContract((prev: any) => ({
                            ...prev,
                            columns: { ...prev.columns, [colName]: { ...def, severity: e.target.value } },
                          }))
                        }
                        className="px-2 py-1 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm"
                      >
                        {['critical', 'high', 'medium', 'low'].map((sv) => (
                          <option key={sv} value={sv}>{sv}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};

export const ConsistencyPage: React.FC = () => {
  const { activeDatasetId, activeDataset, activeVersionId, refreshWorkspace, pushToast, setPage } = useWorkspace();
  const consQ = useQuery({
    queryKey: ['consistency', activeDatasetId, activeVersionId],
    queryFn: () => api.getConsistency(activeDatasetId!, activeVersionId),
    enabled: !!activeDatasetId,
  });

  const [op, setOp] = useState('trim_whitespace');
  const [selectedCols, setSelectedCols] = useState<string[]>([]);
  const [reason, setReason] = useState('Standardize formatting');
  const [previewRes, setPreviewRes] = useState<any>(null);

  if (!activeDatasetId) return <HonestStateCard title="Data Consistency" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;

  const handlePreview = async () => {
    try {
      const res = await api.previewTransform(activeDatasetId, { operation: op, columns: selectedCols, params: {}, reason });
      setPreviewRes(res);
    } catch (err: any) {
      pushToast('error', err.message);
    }
  };

  const handleApply = async () => {
    try {
      await api.applyTransform(activeDatasetId, { operation: op, columns: selectedCols, params: {}, reason });
      setPreviewRes(null);
      await refreshWorkspace();
      await consQ.refetch();
      pushToast('success', 'Transformation applied to new dataset version (raw snapshot preserved).');
    } catch (err: any) {
      pushToast('error', err.message);
    }
  };

  const handleRollback = async (verId: string) => {
    try {
      await api.rollbackVersion(activeDatasetId, verId);
      await refreshWorkspace();
      await consQ.refetch();
      pushToast('success', 'Rolled back active dataset version.');
    } catch (err: any) {
      pushToast('error', err.message);
    }
  };

  const data = consQ.data;

  return (
    <div className="flex flex-col gap-gutter-xl">
      <section className="flex items-end justify-between">
        <div>
          <h1 className="font-headline text-headline-lg">Data Consistency & Reversible Cleaning</h1>
          <p className="text-body-md text-light-on-surface-variant">
            Detect cross-column contradictions, entity attribute conflicts, and naming drift. Preview every change before creating a versioned snapshot.
          </p>
        </div>
        {data && <StatusBadge status={data.status} text={`Score ${data.consistency_score}%`} />}
      </section>

      {/* Consistency Issues */}
      <section className="diq-card flex flex-col gap-gutter-md">
        <h2 className="font-title text-title-md">Detected Consistency Issues ({data?.issues?.length ?? 0})</h2>
        {(!data?.issues || data.issues.length === 0) ? (
          <p className="text-body-sm text-light-on-surface-variant">No cross-column, naming, or entity conflicts detected.</p>
        ) : (
          <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
            {data.issues.map((iss: any, idx: number) => (
              <div key={idx} className="py-gutter-md flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-md">{iss.issue_type.replace(/_/g, ' ')} · [{iss.columns.join(', ')}]</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-mono-sm tabular-nums">{iss.affected_rows.toLocaleString()} rows ({iss.affected_percentage}%)</span>
                    <StatusBadge status={iss.severity} />
                  </div>
                </div>
                <p className="text-body-sm text-light-on-surface-variant">Remediation: {iss.suggested_remediation}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Reversible Transformation Pipeline */}
      <section className="diq-card flex flex-col gap-gutter-md">
        <h2 className="font-title text-title-md">Reversible Transformation Pipeline</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
          <select value={op} onChange={(e) => setOp(e.target.value)} className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
            <option value="trim_whitespace">Trim Whitespace</option>
            <option value="normalize_case">Normalize Case (lowercase)</option>
            <option value="fill_missing">Fill Missing (median/mode)</option>
            <option value="drop_duplicates">Drop Exact Duplicates</option>
            <option value="clip_outliers">Winsorize Outliers (P1–P99)</option>
          </select>
          <input
            value={selectedCols.join(',')}
            onChange={(e) => setSelectedCols(e.target.value.split(',').map((s) => s.trim()).filter(Boolean))}
            placeholder="Target columns (comma-separated, or blank for all)"
            className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm"
          />
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Audit reason..."
            className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm"
          />
        </div>
        <div className="flex gap-gutter-sm">
          <button type="button" onClick={handlePreview} className="diq-btn-secondary">Preview Impact</button>
          <button type="button" onClick={handleApply} className="diq-btn-primary">Apply & Save Version</button>
        </div>

        {previewRes && (
          <div className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant">
            <div className="font-label text-label-md mb-2">
              Dry-Run Preview: {previewRes.summary.rows_before} → {previewRes.summary.rows_after} rows · ~{previewRes.summary.cells_modified_estimate} cells modified
            </div>
            <pre className="font-mono text-mono-sm overflow-x-auto">{JSON.stringify(previewRes.after_sample, null, 2)}</pre>
          </div>
        )}

        {/* Version History & Rollback */}
        {activeDataset?.versions && activeDataset.versions.length > 0 && (
          <div className="pt-gutter-md border-t border-light-outline-variant">
            <h3 className="font-label text-label-md mb-2">Dataset Version History (Undo / Rollback)</h3>
            <div className="flex flex-col gap-2">
              {activeDataset.versions.map((v) => (
                <div key={v.id} className="flex items-center justify-between p-2 rounded bg-light-surface-container-low dark:bg-dark-surface-container text-body-sm">
                  <div>
                    <span className="font-mono font-semibold">v{v.version_number}</span> · {v.row_count.toLocaleString()} rows · {v.notes}
                  </div>
                  {v.id === activeDataset.active_version_id ? (
                    <StatusBadge status="passed" text="Active" />
                  ) : (
                    <button type="button" onClick={() => handleRollback(v.id)} className="diq-btn-secondary py-1 px-2.5 text-label-sm">
                      Rollback
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};

export const AnomaliesPage: React.FC = () => {
  const { activeDatasetId, activeVersionId, setPage } = useWorkspace();
  const [minScore, setMinScore] = useState(0);
  const anomQ = useQuery({
    queryKey: ['anomalies', activeDatasetId, activeVersionId],
    queryFn: () => api.getAnomalies(activeDatasetId!, activeVersionId),
    enabled: !!activeDatasetId,
  });

  if (!activeDatasetId) return <HonestStateCard title="Anomaly Intelligence" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;
  const data = anomQ.data;
  if (!data) return <div className="diq-card">Running multi-method anomaly detection...</div>;

  const list = (data.multivariate?.anomalies || []).filter((a: any) => a.anomaly_score >= minScore);
  const mc = data.method_comparison || {};

  return (
    <div className="flex flex-col gap-gutter-xl">
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg">Anomaly & Outlier Intelligence</h1>
          <p className="text-body-md text-light-on-surface-variant">{data.disclaimer}</p>
        </div>
        <div className="flex items-center gap-gutter-sm">
          <span className="font-label text-label-md text-light-on-surface-variant">Min Score Filter:</span>
          {[0, 0.5, 0.75].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setMinScore(s)}
              className={`diq-pill border font-mono ${minScore === s ? 'bg-light-primary text-light-on-primary border-light-primary' : 'bg-light-surface-container-lowest border-light-outline-variant'}`}
            >
              ≥ {s.toFixed(2)}
            </button>
          ))}
        </div>
      </section>

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-gutter-lg">
        <div className="diq-card"><div className="text-label-md text-light-on-surface-variant">Isolation Forest</div><div className="font-mono text-mono-lg mt-1 tabular-nums">{mc.isolation_forest_flagged ?? '—'}</div></div>
        <div className="diq-card"><div className="text-label-md text-light-on-surface-variant">Local Outlier Factor</div><div className="font-mono text-mono-lg mt-1 tabular-nums">{mc.lof_flagged ?? '—'}</div></div>
        <div className="diq-card"><div className="text-label-md text-light-on-surface-variant">Robust Distance</div><div className="font-mono text-mono-lg mt-1 tabular-nums">{mc.robust_distance_flagged ?? '—'}</div></div>
        <div className="diq-card"><div className="text-label-md text-light-on-surface-variant">2+ Method Consensus</div><div className="font-mono text-mono-lg text-warning mt-1 tabular-nums">{mc.consensus_flagged_2plus ?? '—'}</div></div>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-gutter-lg">
        {list.slice(0, 12).map((a: any, idx: number) => (
          <article key={idx} className="diq-card flex flex-col justify-between gap-gutter-md">
            <header className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-title text-title-md">Row #{a.row_index} · {a.affected_features.join(', ')}</h3>
                <p className="font-mono text-mono-sm text-light-on-surface-variant">Score: {a.anomaly_score} · {a.methods_flagged.join(', ')}</p>
              </div>
              <StatusBadge status={a.classification === 'potential_business_risk' || a.classification === 'potential_data_error' ? 'high' : 'warning'} text={a.classification.replace(/_/g, ' ')} />
            </header>
            <p className="text-body-sm text-light-on-surface-variant">{a.business_context}</p>
            <div className="p-2 rounded bg-light-surface-container-low dark:bg-dark-surface-container font-mono text-mono-sm">
              {JSON.stringify(a.feature_values)}
            </div>
          </article>
        ))}
      </section>
    </div>
  );
};

export const DriftPage: React.FC = () => {
  const { activeDatasetId, activeVersionId, setPage } = useWorkspace();
  const driftQ = useQuery({
    queryKey: ['drift', activeDatasetId, activeVersionId],
    queryFn: () => api.getDrift(activeDatasetId!),
    enabled: !!activeDatasetId,
  });

  if (!activeDatasetId) return <HonestStateCard title="Drift Monitoring" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;
  const data = driftQ.data;
  if (!data) return <div className="diq-card">Checking version drift...</div>;
  if (data.status === 'not_applicable') {
    return <HonestStateCard title="Drift Monitoring" status="not_applicable" reason={data.reason} actionLabel="Create Version via Consistency" onAction={() => setPage('consistency')} />;
  }

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-headline text-headline-lg">Version & Distribution Drift</h1>
          <p className="text-body-md text-light-on-surface-variant">Baseline vs current version comparison using PSI, KS-test, Wasserstein, and Jensen-Shannon divergence.</p>
        </div>
        <StatusBadge status={data.drift_summary?.overall_status === 'stable' ? 'passed' : 'warning'} text={data.drift_summary?.overall_status} />
      </div>

      <section className="diq-card overflow-x-auto">
        <h2 className="font-title text-title-md mb-3">Numeric Distribution Drift</h2>
        <table className="w-full text-left border-collapse">
          <thead className="bg-light-surface-container-low border-b border-light-outline-variant">
            <tr>
              <th className="px-3 py-2 text-label-md">Column</th>
              <th className="px-3 py-2 text-label-md text-right">PSI</th>
              <th className="px-3 py-2 text-label-md text-right">KS Stat</th>
              <th className="px-3 py-2 text-label-md text-right">Wasserstein</th>
              <th className="px-3 py-2 text-label-md">Severity</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-light-outline-variant/60 font-mono text-mono-sm">
            {(data.numeric_drift || []).map((r: any) => (
              <tr key={r.column}>
                <td className="px-3 py-2">{r.column}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.psi ?? '—'}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.ks_statistic} (p={r.ks_p_value})</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.wasserstein_distance}</td>
                <td className="px-3 py-2"><StatusBadge status={r.severity} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
};

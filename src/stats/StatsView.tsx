import { Dialog, showDialog } from '@jupyterlab/apputils';
import * as React from 'react';

import { HelpButton } from '../help';
import { ErrorBlock } from '../errors';
import { Elapsed } from '../elapsed';
import { labels } from '../labels';
import { StatsController, sampleError } from './controller';
import { statsModel, usedMetricIndexes } from '../table/models';
import {
  ColumnFilter,
  FilterBar,
  FilterToggle,
  SortButton
} from '../table/TableControls';
import { METRIC_COLUMNS, classifyColumn, highlightHint } from './format';

export function StatsView(props: {
  controller: StatsController;
  getMaxSampleRows(): number;
  /** Enregistre ce tableau en CSV (EXG-L9-02). */
  onExportCsv?: () => void;
}): JSX.Element {
  const { controller, getMaxSampleRows, onExportCsv } = props;
  React.useSyncExternalStore(controller.subscribe, controller.getVersion);
  const [text, setText] = React.useState(String(controller.sampleRows));
  const max = getMaxSampleRows();
  const invalid = sampleError(text, max);
  const running = controller.status === 'running';
  const { schema, object, connection } = controller.target;
  const label = controller.target.label ?? `${schema}.${object}`;
  const result = controller.result;
  const full = controller.mode === 'full';
  React.useSyncExternalStore(
    controller.table.subscribe,
    controller.table.getVersion
  );
  const columns = result?.columns;
  const model = React.useMemo(() => statsModel(columns ?? []), [columns]);
  const metrics = React.useMemo(
    () => usedMetricIndexes(columns ?? []),
    [columns]
  );
  const shown = controller.table.indices(model);

  const rerun = (): void => {
    if (!invalid && !running) {
      void controller.run('sample', Number(text.trim()));
    }
  };

  return (
    <div className="jp-VerticaExplorer-preview">
      <div className="jp-VerticaExplorer-previewBar">
        <span className="jp-VerticaExplorer-previewInfo">
          <strong>{labels.previewObject}</strong> {label} ·{' '}
          <strong>{labels.previewConnection}</strong> {connection}
          {result && controller.status === 'done' && (
            <>
              {' '}
              ·{' '}
              {result.mode === 'full'
                ? labels.statsFullMode
                : `${labels.statsSampleMode} : ${labels.statsMethodLimit}`}
              {result.mode !== 'full' && (
                <span
                  className="jp-VerticaExplorer-hint"
                  role="img"
                  tabIndex={0}
                  title={labels.statsBiasHint}
                  aria-label={labels.statsBiasHint}
                >
                  ⓘ
                </span>
              )}{' '}
              · {result.sampleRows} {labels.statsRowsRead} ·{' '}
              {labels.previewDuration}{' '}
              {`${result.elapsedMs} ${labels.previewMs}`} · {result.queries}{' '}
              {labels.statsQueries}
            </>
          )}
        </span>
        <span className="jp-VerticaExplorer-previewControls">
          <HelpButton topic="stats" />
          {controller.status === 'done' && result && (
            <FilterToggle state={controller.table} />
          )}
          {onExportCsv && (
            <button
              type="button"
              className="jp-mod-styled jp-VerticaExplorer-btn"
              title={labels.exportStatsCsvTitle}
              disabled={controller.status !== 'done' || !result}
              onClick={onExportCsv}
            >
              {labels.exportCsv}
            </button>
          )}
          {!full && (
            <label className="jp-VerticaExplorer-checkRow">
              {labels.statsSampleRows}
              <input
                type="number"
                min={1}
                max={max}
                step={1}
                className="jp-VerticaExplorer-select jp-VerticaExplorer-sampleInput"
                value={text}
                aria-label={labels.statsSampleRows}
                aria-invalid={invalid !== null}
                onChange={e => setText(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    rerun();
                  }
                }}
              />
            </label>
          )}
          <button
            type="button"
            className="jp-mod-styled jp-VerticaExplorer-btn"
            disabled={(!full && invalid !== null) || running}
            onClick={() => (full ? void controller.run('full') : rerun())}
          >
            {labels.statsRerun}
          </button>
          {!full ? (
            <button
              type="button"
              className="jp-mod-styled jp-VerticaExplorer-btn"
              disabled={running}
              onClick={() => void controller.requestFull()}
            >
              {labels.statsFull}
            </button>
          ) : (
            <button
              type="button"
              className="jp-mod-styled jp-VerticaExplorer-btn"
              disabled={running}
              onClick={() => {
                setText(String(controller.sampleRows));
                void controller.run('sample', controller.sampleRows);
              }}
            >
              {labels.statsBackToSample}
            </button>
          )}
          {running && (
            <button
              type="button"
              className="jp-mod-styled jp-VerticaExplorer-btn"
              onClick={() => void controller.cancel()}
            >
              {labels.previewCancel}
            </button>
          )}
        </span>
      </div>
      {!full && invalid !== null && (
        <div className="jp-VerticaExplorer-fieldError" role="alert">
          {`${labels.statsMinSample} ${invalid}.`}
        </div>
      )}
      {!full && controller.status === 'done' && result && (
        <div className="jp-VerticaExplorer-banner" role="note">
          {labels.statsBanner}
          {result.exact ? ` (${labels.statsBannerExact})` : ''}
        </div>
      )}
      {controller.status === 'done' && result && (
        <div
          className="jp-VerticaExplorer-legend"
          role="group"
          aria-label={labels.statsLegend}
        >
          <span className="jp-VerticaExplorer-legendTitle">
            {labels.statsLegend} :
          </span>
          <span className="jp-VerticaExplorer-swatch jp-mod-null-none">
            {labels.statsLegendNone}
          </span>
          <span className="jp-VerticaExplorer-swatch jp-mod-null-low">
            {labels.statsLegendLow}
          </span>
          <span className="jp-VerticaExplorer-swatch jp-mod-null-warn">
            {labels.statsLegendWarn}
          </span>
          <span className="jp-VerticaExplorer-swatch jp-mod-null-all">
            {labels.statsLegendAllNull}
          </span>
          <span className="jp-VerticaExplorer-swatch jp-mod-unique">
            {labels.statsLegendUnique}
          </span>
          <span className="jp-VerticaExplorer-swatch jp-mod-constant">
            {labels.statsLegendConstant}
          </span>
        </div>
      )}

      <div className="jp-VerticaExplorer-statsBody">
        {running && (
          <div
            className="jp-VerticaExplorer-status"
            role="status"
            aria-live="polite"
          >
            <span className="jp-VerticaExplorer-spinner" aria-hidden="true" />
            {labels.previewRunning} <Elapsed />
          </div>
        )}
        {controller.status === 'cancelled' && (
          <div className="jp-VerticaExplorer-empty" role="status">
            {labels.previewCancelled}
          </div>
        )}
        {controller.status === 'error' && controller.error && (
          <ErrorBlock
            error={controller.error}
            onRetry={() => void controller.run()}
          />
        )}
        {controller.status === 'done' && result && (
          <FilterBar
            state={controller.table}
            shown={shown.length}
            total={result.columns.length}
          />
        )}
        {controller.status === 'done' && result && (
          <table className="jp-VerticaExplorer-statsTable">
            <thead>
              <tr>
                {[
                  { label: labels.statsColumn, number: false },
                  { label: labels.statsType, number: false },
                  ...metrics.map(i => ({
                    label: METRIC_COLUMNS[i].label,
                    number: true
                  }))
                ].map((head, position) => {
                  const index =
                    position < 2 ? position : metrics[position - 2] + 2;
                  return (
                    <th
                      key={index}
                      scope="col"
                      className={head.number ? 'jp-mod-number' : undefined}
                      aria-sort={
                        controller.table.sort?.column === index
                          ? controller.table.sort.direction === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : undefined
                      }
                    >
                      <SortButton
                        state={controller.table}
                        column={index}
                        name={head.label}
                      />
                    </th>
                  );
                })}
              </tr>
              {controller.table.filtersVisible && (
                <tr className="jp-VerticaExplorer-filterRow">
                  {[0, 1, ...metrics.map(i => i + 2)].map(index => (
                    <th key={index} scope="col">
                      <ColumnFilter
                        state={controller.table}
                        model={model}
                        column={index}
                        name={
                          index === 0
                            ? labels.statsColumn
                            : index === 1
                              ? labels.statsType
                              : METRIC_COLUMNS[index - 2].label
                        }
                      />
                    </th>
                  ))}
                </tr>
              )}
            </thead>
            <tbody>
              {shown.map(row => {
                const column = result.columns[row];
                const h = classifyColumn(column);
                const rowClass = h.allNull ? 'jp-mod-allNull' : undefined;
                return (
                  <tr key={column.name} className={rowClass}>
                    <th scope="row">
                      <span className="jp-VerticaExplorer-colName">
                        {column.name}
                      </span>
                      {h.allNull && (
                        <span
                          className="jp-VerticaExplorer-badge jp-mod-error"
                          title={labels.statsHintAllNull}
                        >
                          {labels.statsBadgeAllNull}
                        </span>
                      )}
                      {h.unique && (
                        <span
                          className="jp-VerticaExplorer-badge jp-mod-key"
                          title={labels.statsHintUnique}
                        >
                          {labels.statsBadgeUnique}
                        </span>
                      )}
                      {h.constant && (
                        <span
                          className="jp-VerticaExplorer-badge jp-mod-warn"
                          title={labels.statsHintConstant}
                        >
                          {labels.statsBadgeConstant}
                        </span>
                      )}
                    </th>
                    <td className="jp-VerticaExplorer-secondary">
                      <span
                        className={`jp-VerticaExplorer-typeChip jp-mod-${column.family}`}
                      >
                        {column.type}
                      </span>
                    </td>
                    {metrics
                      .map(i => METRIC_COLUMNS[i])
                      .map(m => {
                        const text = m.value(column);
                        const classes: string[] = [];
                        if (m.numeric) {
                          classes.push('jp-mod-number');
                        }
                        let style: React.CSSProperties | undefined;
                        if (m.key === 'nullRate' || m.key === 'nulls') {
                          classes.push(`jp-mod-null-${h.nullLevel}`);
                          if (m.key === 'nullRate' && h.rate > 0) {
                            style = {
                              '--vexp-rate': `${(h.rate * 100).toFixed(1)}%`
                            } as React.CSSProperties;
                            classes.push('jp-mod-bar');
                          }
                        } else if (m.key === 'distinct') {
                          if (h.unique) {
                            classes.push('jp-mod-unique');
                          } else if (h.constant) {
                            classes.push('jp-mod-constant');
                          }
                        }
                        const hint = highlightHint(m.key, h);
                        return (
                          <td
                            key={m.key}
                            className={classes.join(' ') || undefined}
                            style={style}
                            title={hint ? `${text} — ${hint}` : text}
                          >
                            {text}
                          </td>
                        );
                      })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/**
 * Corps de la confirmation : la taille n'est estimee qu'a la demande (P-15), jamais
 * automatiquement : la requete sur les projections peut etre longue.
 */
function ConfirmBody(props: {
  estimate: () => Promise<number | null>;
}): JSX.Element {
  const [state, setState] = React.useState<{
    status: 'idle' | 'busy' | 'done' | 'failed';
    value: number | null;
  }>({ status: 'idle', value: null });
  const run = async (): Promise<void> => {
    setState({ status: 'busy', value: null });
    try {
      const value = await props.estimate();
      setState(
        value === null ? { status: 'failed', value } : { status: 'done', value }
      );
    } catch {
      setState({ status: 'failed', value: null });
    }
  };
  return (
    <div className="jp-VerticaExplorer-confirm">
      <p>{labels.statsConfirmBody}</p>
      {state.status === 'idle' && (
        <button
          type="button"
          className="jp-mod-styled jp-VerticaExplorer-btn"
          onClick={() => void run()}
        >
          {labels.statsEstimateButton}
        </button>
      )}
      {state.status === 'busy' && (
        <p role="status" aria-live="polite">
          {labels.statsEstimating}
        </p>
      )}
      {state.status === 'done' && state.value !== null && (
        <p>{`${labels.statsConfirmEstimate} : ${state.value.toLocaleString('fr-FR')}.`}</p>
      )}
      {state.status === 'failed' && <p>{labels.statsConfirmNoEstimate}</p>}
    </div>
  );
}

/** Confirmation explicite du calcul sur la table complete (EXG-L7-05, P-15). */
export async function confirmFullDialog(
  estimate: () => Promise<number | null>
): Promise<boolean> {
  const result = await showDialog({
    title: labels.statsConfirmTitle,
    body: <ConfirmBody estimate={estimate} />,
    buttons: [
      Dialog.cancelButton({ label: labels.selectCancel }),
      Dialog.warnButton({ label: labels.statsConfirmRun })
    ],
    defaultButton: 0
  });
  return result.button.accept;
}

import * as React from 'react';

import { RunStatus } from '../run-status';
import { HelpButton } from '../help';
import { labels } from '../labels';
import { VirtualGrid } from '../table/Grid';
import { FilterToggle } from '../table/TableControls';
import { PreviewController, rowsError } from './controller';
import { formatCreated, formatRowCount, formatObjectType } from './format';

/** Fiche de l'objet : type, date de creation, lignes disponibles (EXG-L6-11). */
function ObjectCard(props: { controller: PreviewController }): JSX.Element {
  const { controller } = props;
  const info = controller.info;
  const loading = controller.infoStatus !== 'done';
  const item = (label: string, value: React.ReactNode, title?: string) => (
    <span className="jp-VerticaExplorer-infoItem" title={title}>
      <span className="jp-VerticaExplorer-infoLabel">{label}</span>
      <span className="jp-VerticaExplorer-infoValue">{value}</span>
    </span>
  );
  return (
    <div
      className="jp-VerticaExplorer-infoCard"
      role="group"
      aria-label={labels.previewObject}
      aria-busy={loading}
    >
      {loading ? (
        <span className="jp-VerticaExplorer-secondary">
          {labels.infoLoading}
        </span>
      ) : (
        <>
          <span
            className={`jp-VerticaExplorer-kindChip jp-mod-${
              info?.kind === 'view'
                ? 'view'
                : info?.temporary
                  ? 'temp'
                  : 'table'
            }`}
          >
            {formatObjectType(info)}
          </span>
          {info?.kind === 'view' && (
            <button
              type="button"
              className="jp-mod-styled jp-VerticaExplorer-btn"
              title={labels.viewCodeHint}
              aria-expanded={controller.definitionOpen}
              onClick={() => void controller.toggleDefinition()}
            >
              {controller.definitionOpen
                ? labels.viewCodeHide
                : labels.viewCode}
            </button>
          )}
          {item(labels.infoCreated, formatCreated(info?.createdAt))}
          {item(
            labels.infoRows,
            controller.estimateStatus === 'loading' ? (
              labels.infoEstimating
            ) : info?.kind === 'view' &&
              controller.estimateStatus === 'idle' ? (
              <button
                type="button"
                className="jp-mod-styled jp-VerticaExplorer-btn"
                title={labels.infoCountViewHint}
                onClick={() => void controller.estimate(true)}
              >
                {labels.infoCount}
              </button>
            ) : (
              formatRowCount(controller.estimatedRows)
            )
          )}
        </>
      )}
    </div>
  );
}

/** Code (DDL) de la vue, sous la fiche, a la demande (D-137). */
function ViewCode(props: {
  controller: PreviewController;
}): JSX.Element | null {
  const { controller } = props;
  if (!controller.definitionOpen || controller.info?.kind !== 'view') {
    return null;
  }
  const text = controller.definitionText();
  return (
    <div
      className="jp-VerticaExplorer-viewCode"
      role="region"
      aria-label={labels.viewCode}
    >
      {controller.definitionStatus === 'loading' && (
        <div role="status">{labels.viewCodeLoading}</div>
      )}
      {controller.definitionStatus === 'error' && (
        <div className="jp-VerticaExplorer-fieldError" role="alert">
          {labels.viewCodeError}
        </div>
      )}
      {controller.definitionStatus === 'done' && (
        <>
          <div className="jp-VerticaExplorer-viewCodeBar">
            <button
              type="button"
              className="jp-mod-styled jp-VerticaExplorer-btn"
              onClick={() => void navigator.clipboard?.writeText(text)}
            >
              {labels.viewCodeCopy}
            </button>
            {controller.definition?.truncated && (
              <span className="jp-VerticaExplorer-secondary">
                {labels.viewCodeTruncated}
              </span>
            )}
          </div>
          <pre className="jp-VerticaExplorer-viewCodeText">{text}</pre>
        </>
      )}
    </div>
  );
}

export function PreviewView(props: {
  controller: PreviewController;
  getMaxRows(): number;
  /** Enregistre les lignes affichees en CSV (EXG-L9-02). */
  onExportCsv?: () => void;
}): JSX.Element {
  const { controller, getMaxRows, onExportCsv } = props;
  React.useSyncExternalStore(controller.subscribe, controller.getVersion);
  const [text, setText] = React.useState(String(controller.rows));
  const max = getMaxRows();
  const invalid = rowsError(text, max);
  const running = controller.status === 'running' || controller.loadingMore;
  const { schema, object, connection } = controller.target;
  const result = controller.result;

  const rerun = (): void => {
    if (!invalid && !running) {
      void controller.run(Number(text.trim()));
    }
  };

  return (
    <div className="jp-VerticaExplorer-preview">
      <div className="jp-VerticaExplorer-previewBar">
        <span className="jp-VerticaExplorer-previewInfo">
          <strong>{labels.previewObject}</strong> {schema}.{object} ·{' '}
          <strong>{labels.previewConnection}</strong> {connection}
          {result && controller.status === 'done' && (
            <>
              {' '}
              · {result.rowCount} {labels.previewRowCount} ·{' '}
              {labels.previewDuration}{' '}
              {`${result.elapsedMs} ${labels.previewMs}`} ·{' '}
              {labels.previewLimit} {result.limit}
            </>
          )}
        </span>
        <span className="jp-VerticaExplorer-previewControls">
          <HelpButton topic="preview" />
          {controller.status === 'done' && result && result.rowCount > 0 && (
            <FilterToggle state={controller.table} />
          )}
          {onExportCsv && (
            <button
              type="button"
              className="jp-mod-styled jp-VerticaExplorer-btn"
              title={labels.exportCsvTitle}
              disabled={controller.status !== 'done' || !result?.rowCount}
              onClick={onExportCsv}
            >
              {labels.exportCsv}
            </button>
          )}
          <label className="jp-VerticaExplorer-checkRow">
            {labels.previewRows}
            <input
              type="number"
              min={1}
              max={max}
              step={1}
              className="jp-VerticaExplorer-select jp-VerticaExplorer-rowsInput"
              value={text}
              aria-label={labels.previewRows}
              title={labels.previewRowsHint}
              aria-invalid={invalid !== null}
              onChange={e => setText(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  rerun();
                }
              }}
            />
          </label>
          <button
            type="button"
            className="jp-mod-styled jp-VerticaExplorer-btn"
            disabled={invalid !== null || running}
            onClick={rerun}
          >
            {labels.previewRerun}
          </button>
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
      <ObjectCard controller={controller} />
      <ViewCode controller={controller} />
      {invalid !== null && (
        <div className="jp-VerticaExplorer-fieldError" role="alert">
          {`${labels.previewRowsInvalid} ${invalid}.`}
        </div>
      )}

      <div className="jp-VerticaExplorer-previewBody">
        <RunStatus
          status={controller.status}
          error={controller.error}
          onRetry={() => void controller.run()}
        />
        {controller.status === 'done' && result && result.rowCount === 0 && (
          <div className="jp-VerticaExplorer-empty" role="status">
            {labels.previewEmpty}
          </div>
        )}
        {controller.status === 'done' && result && result.rowCount > 0 && (
          <VirtualGrid
            columns={result.columns}
            result={result}
            table={controller.table}
          />
        )}
      </div>
      {controller.status === 'done' && result && result.rowCount > 0 && (
        <div className="jp-VerticaExplorer-previewFooter">
          {controller.hasMore && (
            <button
              type="button"
              className="jp-mod-styled jp-VerticaExplorer-btn"
              disabled={controller.loadingMore}
              onClick={() => void controller.loadMore()}
            >
              {labels.previewNext}
            </button>
          )}
          {controller.loadingMore && (
            <span className="jp-VerticaExplorer-status" role="status">
              <span className="jp-VerticaExplorer-spinner" aria-hidden="true" />
              {labels.previewRunning}
            </span>
          )}
          {controller.moreError && (
            <span className="jp-VerticaExplorer-fieldError" role="alert">
              {labels.errorPrefix} : {controller.moreError.message}
            </span>
          )}
          {controller.capped ? (
            <span className="jp-VerticaExplorer-secondary" role="status">
              {labels.previewCapReached}
            </span>
          ) : controller.exhausted ? (
            <span className="jp-VerticaExplorer-secondary" role="status">
              {labels.previewEnd}
            </span>
          ) : (
            controller.hasMore && (
              <span className="jp-VerticaExplorer-secondary">
                {labels.previewOrderNote}
              </span>
            )
          )}
        </div>
      )}
    </div>
  );
}

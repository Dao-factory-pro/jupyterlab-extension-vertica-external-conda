import { Dialog, ReactWidget } from '@jupyterlab/apputils';
import { Message } from '@lumino/messaging';
import * as React from 'react';

import {
  ILoadAnalysis,
  ILoadApi,
  ILoadPlan,
  ILoadResult,
  IExplorerApi,
  toApiError
} from '../api';
import { labels } from '../labels';
import {
  DELIMITER_CHOICES,
  ILoadForm,
  TYPE_CHOICES,
  buildRequest,
  formatBytes,
  initialForm,
  loadBlocker,
  rejectError,
  suggestTable,
  tableNameError
} from './form';

export interface ILoadDialogOptions {
  api: ILoadApi & Pick<IExplorerApi, 'listColumns'>;
  connection: string;
  /** Schémas proposés (épinglés d'abord). */
  schemas: string[];
  /** Chemin du fichier choisi, relatif à la racine de Jupyter. */
  path: string;
  /** Appelée après un chargement réussi (actualise le schéma). */
  onLoaded(result: ILoadResult): void;
}

type Step =
  | { name: 'form' }
  | { name: 'confirm'; plan: ILoadPlan }
  | { name: 'running'; id: string }
  | { name: 'done'; result: ILoadResult };

function newId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return (
    'ld' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  );
}

/** Libellé d'un code d'avertissement du serveur (`code` ou `code:colonne`). */
function warningText(code: string): string {
  const [key, column] = code.split(':');
  const map: Record<string, string> = {
    ragged: labels.loadWarnRagged,
    bom: labels.loadWarnBom,
    sample_partial: labels.loadWarnPartial,
    empty_column: labels.loadWarnEmpty,
    number_too_wide: labels.loadWarnWide
  };
  const text = map[key] ?? key;
  return column ? `${text} (${column})` : text;
}

function delimiterLabel(key: string): string {
  const map: Record<string, string> = {
    comma: labels.loadDelimComma,
    semicolon: labels.loadDelimSemicolon,
    tab: labels.loadDelimTab,
    pipe: labels.loadDelimPipe,
    colon: labels.loadDelimColon
  };
  return map[key] ?? key;
}

function LoadForm(props: {
  options: ILoadDialogOptions;
  close(): void;
}): JSX.Element {
  const { options, close } = props;
  const { api, connection, path } = options;
  const [schema, setSchema] = React.useState(options.schemas[0] ?? '');
  const fileName = path.split('/').pop() ?? path;
  const [form, setForm] = React.useState<ILoadForm | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [step, setStep] = React.useState<Step>({ name: 'form' });
  const [busy, setBusy] = React.useState(false);

  const analyze = React.useCallback(
    (previous: ILoadForm | null, overrides: Partial<ILoadForm> = {}) => {
      const merged = { ...previous, ...overrides } as Partial<ILoadForm>;
      setBusy(true);
      api
        .loadAnalyze(path, {
          delimiter: previous ? merged.delimiter : undefined,
          header: previous ? merged.header : undefined,
          null: merged.nullText ?? ''
        })
        .then((analysis: ILoadAnalysis) => {
          const fresh = initialForm(analysis, suggestTable(fileName));
          setForm(
            previous
              ? {
                  ...fresh,
                  mode: previous.mode,
                  table: previous.table,
                  nullText: previous.nullText,
                  rejectMax: previous.rejectMax,
                  targetColumns: previous.targetColumns
                }
              : fresh
          );
          setError(null);
        })
        .catch(e => setError(toApiError(e).message))
        .finally(() => setBusy(false));
    },
    [api, path, fileName]
  );
  React.useEffect(() => analyze(null), [analyze]);

  // Mode « ajouter » : lit les colonnes de la table existante (appariement par position).
  const appendTable = form?.mode === 'append' ? form.table.trim() : '';
  const isCsv = form?.analysis.format === 'csv';
  React.useEffect(() => {
    if (!isCsv || appendTable === '') {
      return;
    }
    let live = true;
    api
      .listColumns(connection, schema, appendTable)
      .then(cols => {
        if (live) {
          setForm(f =>
            f ? { ...f, targetColumns: cols.map(c => c.name) } : f
          );
        }
      })
      .catch(() => {
        if (live) {
          setForm(f => (f ? { ...f, targetColumns: null } : f));
        }
      });
    return () => {
      live = false;
    };
  }, [api, connection, schema, appendTable, isCsv]);

  if (form === null) {
    return (
      <div className="jp-VerticaExplorer-dialog" role="status">
        {error ? (
          <div className="jp-VerticaExplorer-error" role="alert">
            {labels.errorPrefix} : {error}
          </div>
        ) : (
          labels.loadAnalyzing
        )}
        <div className="jp-VerticaExplorer-dialogFooter">
          <button
            type="button"
            className="jp-VerticaExplorer-btn jp-VerticaExplorer-ghostBtn"
            onClick={close}
          >
            {labels.selectCancel}
          </button>
        </div>
      </div>
    );
  }

  const update = (patch: Partial<ILoadForm>): void =>
    setForm({ ...form, ...patch });
  const blocker = loadBlocker(form);

  if (step.name === 'running') {
    return (
      <div className="jp-VerticaExplorer-dialog" role="status">
        <span className="jp-VerticaExplorer-spinner" aria-hidden="true" />{' '}
        {labels.loadRunning}
        <div className="jp-VerticaExplorer-dialogFooter">
          <button
            type="button"
            className="jp-mod-styled jp-VerticaExplorer-btn"
            onClick={() => void api.cancelExecution(step.id)}
          >
            {labels.selectCancel}
          </button>
        </div>
      </div>
    );
  }
  if (step.name === 'done') {
    const { result } = step;
    return (
      <div className="jp-VerticaExplorer-dialog" role="status">
        <p>
          {labels.loadDone
            .replace('{loaded}', String(result.loaded))
            .replace('{rejected}', String(result.rejected))
            .replace('{table}', `${result.schema}.${result.table}`)}
        </p>
        {result.rejected > 0 && (
          <div className="jp-VerticaExplorer-fieldError">
            {labels.loadRejectedNote}
          </div>
        )}
        <div className="jp-VerticaExplorer-dialogFooter">
          <button
            type="button"
            className="jp-mod-styled jp-mod-accept jp-VerticaExplorer-btn jp-VerticaExplorer-primaryBtn"
            onClick={close}
          >
            {labels.helpClose}
          </button>
        </div>
      </div>
    );
  }

  const request = buildRequest(form, connection, schema, path);

  if (step.name === 'confirm') {
    const { plan } = step;
    const run = (): void => {
      const id = newId();
      setStep({ name: 'running', id });
      options.api
        .loadFile(request, id)
        .then(result => {
          options.onLoaded(result);
          setStep({ name: 'done', result });
        })
        .catch(e => {
          setError(toApiError(e).message);
          setStep({ name: 'form' });
        });
    };
    return (
      <div className="jp-VerticaExplorer-dialog">
        <p className="jp-VerticaExplorer-fieldError">
          {labels.loadConfirm
            .replace('{file}', fileName)
            .replace('{size}', formatBytes(plan.sizeBytes))
            .replace('{table}', `${schema}.${form.table.trim()}`)}
        </p>
        <pre className="jp-VerticaExplorer-loadSql">
          {[plan.createSql, plan.copySql].filter(Boolean).join(';\n\n')}
        </pre>
        <div className="jp-VerticaExplorer-dialogFooter">
          <button
            type="button"
            className="jp-VerticaExplorer-btn jp-VerticaExplorer-ghostBtn"
            onClick={() => setStep({ name: 'form' })}
          >
            {labels.loadBack}
          </button>
          <button
            type="button"
            className="jp-mod-styled jp-mod-accept jp-VerticaExplorer-btn jp-VerticaExplorer-primaryBtn"
            onClick={run}
          >
            {labels.loadConfirmButton}
          </button>
        </div>
      </div>
    );
  }

  const review = (): void => {
    setBusy(true);
    setError(null);
    options.api
      .loadPlan(request)
      .then(plan => setStep({ name: 'confirm', plan }))
      .catch(e => setError(toApiError(e).message))
      .finally(() => setBusy(false));
  };
  const nameProblem = tableNameError(form.table);
  const setColumn = (
    i: number,
    patch: Partial<{ name: string; type: string }>
  ) =>
    update({
      columns: form.columns.map((c, k) => (k === i ? { ...c, ...patch } : c))
    });

  return (
    <div className="jp-VerticaExplorer-dialog jp-VerticaExplorer-loadDialog">
      <div className="jp-VerticaExplorer-secondary">
        {fileName} — {formatBytes(form.analysis.sizeBytes)}
        {form.analysis.compression ? ` — ${form.analysis.compression}` : ''}
      </div>
      {error && (
        <div className="jp-VerticaExplorer-error" role="alert">
          {labels.errorPrefix} : {error}
        </div>
      )}
      {form.analysis.warnings.length > 0 && (
        <ul className="jp-VerticaExplorer-loadWarnings">
          {form.analysis.warnings.map(w => (
            <li key={w}>{warningText(w)}</li>
          ))}
        </ul>
      )}

      <div className="jp-VerticaExplorer-loadOptions">
        <label className="jp-VerticaExplorer-field">
          <span className="jp-VerticaExplorer-fieldLabel">
            {labels.csvDelimiter}
          </span>
          <select
            className="jp-VerticaExplorer-select"
            value={form.delimiter}
            disabled={busy}
            onChange={e => analyze(form, { delimiter: e.target.value })}
          >
            {DELIMITER_CHOICES.map(d => (
              <option key={d.key} value={d.value}>
                {delimiterLabel(d.key)}
              </option>
            ))}
          </select>
        </label>
        <label className="jp-VerticaExplorer-checkRow">
          <input
            type="checkbox"
            checked={form.header}
            disabled={busy}
            onChange={e => analyze(form, { header: e.target.checked })}
          />
          {labels.loadHeader}
        </label>
        <label className="jp-VerticaExplorer-field">
          <span className="jp-VerticaExplorer-fieldLabel">
            {labels.loadNull}
          </span>
          <input
            className="jp-VerticaExplorer-select"
            value={form.nullText}
            maxLength={20}
            onChange={e => update({ nullText: e.target.value })}
            onBlur={() => analyze(form)}
          />
        </label>
      </div>

      {form.analysis.rows.length > 0 && (
        <div className="jp-VerticaExplorer-loadPreview">
          <table>
            <thead>
              <tr>
                {form.columns.map((c, i) => (
                  <th key={i}>{c.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {form.analysis.rows.slice(0, 8).map((row, r) => (
                <tr key={r}>
                  {form.columns.map((_c, i) => (
                    <td key={i}>{row[i] ?? ''}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <fieldset className="jp-VerticaExplorer-loadTarget">
        <legend>{labels.loadTarget}</legend>
        <label className="jp-VerticaExplorer-checkRow">
          <input
            type="radio"
            name="mode"
            checked={form.mode === 'create'}
            onChange={() => update({ mode: 'create' })}
          />
          {labels.loadModeCreate}
        </label>
        <label className="jp-VerticaExplorer-checkRow">
          <input
            type="radio"
            name="mode"
            checked={form.mode === 'append'}
            onChange={() => update({ mode: 'append' })}
          />
          {labels.loadModeAppend}
        </label>
        <label className="jp-VerticaExplorer-field">
          <span className="jp-VerticaExplorer-fieldLabel">
            {labels.loadSchema}
          </span>
          <select
            className="jp-VerticaExplorer-select"
            value={schema}
            aria-label={labels.loadSchema}
            onChange={e => setSchema(e.target.value)}
          >
            {options.schemas.map(name => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="jp-VerticaExplorer-field">
          <span className="jp-VerticaExplorer-fieldLabel">{schema}.</span>
          <input
            className="jp-VerticaExplorer-select"
            value={form.table}
            aria-label={labels.loadTableName}
            aria-invalid={nameProblem !== null}
            onChange={e => update({ table: e.target.value })}
          />
        </label>
        {form.mode === 'append' && blocker === 'mapping' && (
          <div className="jp-VerticaExplorer-fieldError" role="alert">
            {labels.loadMappingError
              .replace('{file}', String(form.columns.length))
              .replace('{table}', String(form.targetColumns?.length ?? '?'))}
          </div>
        )}
      </fieldset>

      {form.mode === 'create' && (
        <div className="jp-VerticaExplorer-loadColumns">
          {form.columns.map((c, i) => (
            <div key={i} className="jp-VerticaExplorer-loadColumn">
              <input
                className="jp-VerticaExplorer-select"
                value={c.name}
                aria-label={labels.loadColumnName}
                onChange={e => setColumn(i, { name: e.target.value })}
              />
              <select
                className="jp-VerticaExplorer-select"
                value={c.type}
                aria-label={labels.loadColumnType}
                onChange={e => setColumn(i, { type: e.target.value })}
              >
                {[...new Set([c.type, ...TYPE_CHOICES])].map(t => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      )}

      <label className="jp-VerticaExplorer-field">
        <span className="jp-VerticaExplorer-fieldLabel">
          {labels.loadRejectMax}
        </span>
        <input
          type="number"
          min={0}
          max={100000}
          className="jp-VerticaExplorer-select"
          value={form.rejectMax}
          aria-invalid={rejectError(form.rejectMax)}
          title={labels.loadRejectHint}
          onChange={e => update({ rejectMax: e.target.value })}
        />
      </label>

      <div className="jp-VerticaExplorer-dialogFooter">
        <button
          type="button"
          className="jp-VerticaExplorer-btn jp-VerticaExplorer-ghostBtn"
          onClick={close}
        >
          {labels.selectCancel}
        </button>
        <button
          type="button"
          className="jp-mod-styled jp-mod-accept jp-VerticaExplorer-btn jp-VerticaExplorer-primaryBtn"
          disabled={blocker !== null || busy}
          onClick={review}
        >
          {labels.loadReview}
        </button>
      </div>
    </div>
  );
}

class LoadBody extends ReactWidget {
  constructor(
    private readonly _options: ILoadDialogOptions,
    private readonly _close: () => void
  ) {
    super();
  }

  protected render(): JSX.Element {
    return <LoadForm options={this._options} close={this._close} />;
  }

  protected onAfterAttach(msg: Message): void {
    super.onAfterAttach(msg);
    this.node.tabIndex = -1;
    this.node.focus();
  }
}

/** Ouvre la boîte « Charger un fichier » ; tout se passe dans la boîte (pas de boîte imbriquée). */
export function openLoadDialog(options: ILoadDialogOptions): Dialog<unknown> {
  // eslint-disable-next-line prefer-const
  let dialog: Dialog<unknown>;
  const body = new LoadBody(options, () => dialog.dispose());
  dialog = new Dialog({
    title: labels.loadTitle,
    body,
    buttons: [Dialog.cancelButton({ label: labels.selectCancel })],
    hasClose: true
  });
  dialog.addClass('jp-VerticaExplorer-selectDialog');
  dialog.addClass('jp-VerticaExplorer-loadDialogHost');
  void dialog.launch();
  return dialog;
}

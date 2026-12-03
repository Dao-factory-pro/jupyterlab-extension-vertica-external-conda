import { Dialog, ReactWidget } from '@jupyterlab/apputils';
import { Message } from '@lumino/messaging';
import * as React from 'react';

import { IColumn, toApiError } from '../api';
import { labels } from '../labels';
import {
  ISelectForm,
  canSubmit,
  initialForm,
  limitError,
  limitValue,
  selectedColumns,
  setAll,
  toggleColumn
} from './select-form';

export type SelectMode = 'insert' | 'copy';

export interface ISelectDialogOptions {
  title: string;
  loadColumns(): Promise<IColumn[]>;
  defaultLimit: number;
  /** Appelee avec les colonnes cochees, la limite (null = sans) et le mode choisi. */
  onSubmit(
    columns: string[],
    limit: number | null,
    mode: SelectMode
  ): Promise<unknown>;
}

function SelectForm(props: {
  options: ISelectDialogOptions;
  close(): void;
}): JSX.Element {
  const { options, close } = props;
  const [state, setState] = React.useState<
    | { status: 'loading' }
    | { status: 'error'; message: string }
    | { status: 'ready'; form: ISelectForm }
  >({ status: 'loading' });
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(() => {
    setState({ status: 'loading' });
    options
      .loadColumns()
      .then(cols =>
        setState({
          status: 'ready',
          form: initialForm(cols, options.defaultLimit)
        })
      )
      .catch(e =>
        setState({ status: 'error', message: toApiError(e).message })
      );
  }, [options]);
  React.useEffect(load, [load]);

  if (state.status === 'loading') {
    return (
      <div className="jp-VerticaExplorer-dialog" role="status">
        {labels.selectLoadingColumns}
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="jp-VerticaExplorer-dialog">
        <div className="jp-VerticaExplorer-error" role="alert">
          <span>
            {labels.errorPrefix} : {state.message}
          </span>
          <button
            type="button"
            className="jp-mod-styled jp-VerticaExplorer-btn"
            onClick={load}
          >
            {labels.retry}
          </button>
        </div>
      </div>
    );
  }

  const { form } = state;
  const update = (next: ISelectForm): void =>
    setState({ status: 'ready', form: next });
  const chosen = selectedColumns(form);
  const error = limitError(form);
  const ok = canSubmit(form) && !busy;

  const submit = (mode: SelectMode): void => {
    setBusy(true);
    options
      .onSubmit(chosen, limitValue(form), mode)
      .finally(() => {
        setBusy(false);
        close();
      })
      .catch(() => undefined);
  };

  return (
    <div className="jp-VerticaExplorer-dialog">
      <div className="jp-VerticaExplorer-dialogHeader">
        <span className="jp-VerticaExplorer-fieldLabel">
          {labels.selectDialogColumns} — {chosen.length}/{form.columns.length}{' '}
          {labels.selectColumnCount}
        </span>
        <span className="jp-VerticaExplorer-actions">
          <button
            type="button"
            className="jp-VerticaExplorer-btn"
            onClick={() => update(setAll(form, true))}
          >
            {labels.selectCheckAll}
          </button>
          <button
            type="button"
            className="jp-VerticaExplorer-btn"
            onClick={() => update(setAll(form, false))}
          >
            {labels.selectUncheckAll}
          </button>
        </span>
      </div>

      {form.columns.length === 0 ? (
        <div className="jp-VerticaExplorer-empty">
          {labels.selectNoColumnsAvailable}
        </div>
      ) : (
        <ul
          className="jp-VerticaExplorer-columnList"
          aria-label={labels.selectDialogColumns}
        >
          {form.columns.map(c => (
            <li key={c.name}>
              <label className="jp-VerticaExplorer-columnItem">
                <input
                  type="checkbox"
                  checked={c.checked}
                  onChange={() => update(toggleColumn(form, c.name))}
                />
                <span className="jp-VerticaExplorer-label">{c.name}</span>
                <span className="jp-VerticaExplorer-secondary">{c.type}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {chosen.length === 0 && form.columns.length > 0 && (
        <div className="jp-VerticaExplorer-fieldError" role="alert">
          {labels.selectNoColumn}
        </div>
      )}

      <div className="jp-VerticaExplorer-limitRow">
        <label className="jp-VerticaExplorer-field">
          <span className="jp-VerticaExplorer-fieldLabel">
            {labels.selectDialogLimit}
          </span>
          <input
            type="number"
            min={1}
            step={1}
            className="jp-VerticaExplorer-select"
            value={form.limit}
            disabled={form.unlimited}
            aria-invalid={error !== null}
            aria-label={labels.selectDialogLimit}
            onChange={e => update({ ...form, limit: e.target.value })}
          />
        </label>
        <label className="jp-VerticaExplorer-checkRow">
          <input
            type="checkbox"
            checked={form.unlimited}
            onChange={e => update({ ...form, unlimited: e.target.checked })}
          />
          {labels.selectDialogNoLimit}
        </label>
      </div>
      {error && (
        <div className="jp-VerticaExplorer-fieldError" role="alert">
          {error}
        </div>
      )}

      <div className="jp-VerticaExplorer-dialogFooter">
        <button
          type="button"
          className="jp-VerticaExplorer-btn jp-VerticaExplorer-ghostBtn"
          onClick={close}
        >
          {labels.selectCancel}
        </button>
        <span className="jp-VerticaExplorer-actions">
          <button
            type="button"
            className="jp-mod-styled jp-VerticaExplorer-btn"
            disabled={!ok}
            onClick={() => submit('copy')}
          >
            {labels.selectCopy}
          </button>
          <button
            type="button"
            className="jp-mod-styled jp-mod-accept jp-VerticaExplorer-btn jp-VerticaExplorer-primaryBtn"
            disabled={!ok}
            onClick={() => submit('insert')}
          >
            {labels.selectInsert}
          </button>
        </span>
      </div>
    </div>
  );
}

class SelectBody extends ReactWidget {
  constructor(
    private readonly _options: ISelectDialogOptions,
    private readonly _close: () => void
  ) {
    super();
  }

  protected render(): JSX.Element {
    return <SelectForm options={this._options} close={this._close} />;
  }

  /** Le focus doit etre dans la boite pour qu'Echap la ferme (le bouton d'annulation du dialogue est masque). */
  protected onAfterAttach(msg: Message): void {
    super.onAfterAttach(msg);
    this.node.tabIndex = -1;
    this.node.focus(); // tout de suite : Echap doit fermer la boite meme pendant le chargement des colonnes
    window.setTimeout(() => {
      if (document.activeElement === this.node) {
        this.node
          .querySelector<HTMLElement>('input[type="checkbox"], button')
          ?.focus();
      }
    }, 50);
  }
}

/** Ouvre la boite de dialogue « Generer un SELECT » (EXG-L5-06). */
export function openSelectDialog(
  options: ISelectDialogOptions
): Dialog<unknown> {
  // eslint-disable-next-line prefer-const
  let dialog: Dialog<unknown>;
  const body = new SelectBody(options, () => dialog.dispose());
  dialog = new Dialog({
    title: options.title,
    body,
    // Bouton d'annulation conserve (Echap en depend) mais masque : le pied de la boite a le sien.
    buttons: [Dialog.cancelButton({ label: labels.selectCancel })],
    hasClose: true
  });
  dialog.addClass('jp-VerticaExplorer-selectDialog');
  void dialog.launch();
  return dialog;
}

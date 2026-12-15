import { autocompletion, CompletionContext } from '@codemirror/autocomplete';
import { Prec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { Dialog, Notification, showDialog } from '@jupyterlab/apputils';
import { CodeEditor, IEditorServices } from '@jupyterlab/codeeditor';
import type { CodeMirrorEditor } from '@jupyterlab/codemirror';
import { ReactWidget, codeIcon } from '@jupyterlab/ui-components';
import { Message } from '@lumino/messaging';
import * as React from 'react';

import { STATS_CSV_HEADER, statsRows } from '../files/csv';
import { IFileService } from '../files/types';
import { RunStatus } from '../run-status';
import { HelpButton } from '../help';
import { tabNameOf } from '../files/names';
import { labels } from '../labels';
import { VirtualGrid } from '../table/Grid';
import { StatsView } from '../stats/StatsView';
import {
  CompletionKind,
  ICompletionData,
  computeCompletions
} from './completion';
import { SqlController } from './controller';
import { SqlHistory } from './history';
import { rowsModel, statsModel, visibleRows } from '../table/models';
import { FilterToggle } from '../table/TableControls';
import {
  activeStatementPlugin,
  errorMarkField,
  errorPosition,
  setErrorMark,
  wordEnd
} from './editor-marks';
import { splitStatements, statementRangeAt, statementRanges } from './split';
import { tableLinkExtension } from './table-link';

const CM_TYPES: Record<CompletionKind, string> = {
  keyword: 'keyword',
  function: 'function',
  schema: 'namespace',
  table: 'class',
  view: 'interface',
  column: 'property',
  snippet: 'text',
  join: 'text'
};

/** Validation du nombre de lignes saisi (1 a `max`, entier) ; renvoie le plafond si invalide. */
function sqlRowsError(text: string, max: number): string | null {
  const t = text.trim();
  return !/^[1-9][0-9]*$/.test(t) || Number(t) > max ? String(max) : null;
}

export interface ISqlWidgetOptions {
  id: string;
  title: string;
  editorServices: IEditorServices;
  controller: SqlController;
  completion: ICompletionData & { clear(): void };
  /** Connexions proposees et connexion initiale. */
  connections: string[];
  connection: string;
  onConnectionChange(name: string): void;
  getMaxRows(): number;
  getMaxSampleRows(): number;
  getDefaultSchema(): string;
  /** Schémas épinglés et schémas connus de l'arbre, pour limiter les suggestions (lot 27). */
  getPinnedSchemas?(): string[];
  getSchemaNames?(): string[];
  initialSql: string;
  /** Ouvre l'apercu d'une table ou vue (Ctrl + clic sur son nom ou son alias, E-04) ; absent : pas de lien. */
  openTable?(target: {
    connection: string;
    schema: string;
    object: string;
  }): void;
  /** Titres des autres onglets SQL ouverts, pour ne pas donner deux fois le meme (E-03, D-107). */
  otherTitles?(): string[];
  /** Fichiers (enregistrer, ouvrir, CSV) et historique partage (lot 9). */
  files: IFileService;
  history: SqlHistory;
}

function SqlTab(props: { widget: SqlWidget }): JSX.Element {
  const { widget } = props;
  const { controller } = widget;
  React.useSyncExternalStore(controller.subscribe, controller.getVersion);
  React.useSyncExternalStore(
    widget.options.history.subscribe,
    widget.options.history.getVersion
  );
  const [historyOpen, setHistoryOpen] = React.useState(false);
  const [rowsText, setRowsText] = React.useState(String(controller.rows));
  const host = React.useRef<HTMLDivElement>(null);
  const max = widget.options.getMaxRows();
  const invalid = sqlRowsError(rowsText, max);
  const running = controller.status === 'running';
  React.useEffect(() => {
    if (host.current) {
      widget.mountEditor(host.current);
    }
    return () => widget.unmountEditor();
  }, [widget]);

  const run = (): void => {
    if (invalid === null) {
      widget.execute(Number(rowsText.trim()));
    }
  };
  widget.runHandler = run;
  const runAll = (): void => {
    if (invalid === null) {
      widget.executeAll(Number(rowsText.trim()));
    }
  };

  return (
    <div className="jp-VerticaExplorer-sqlTab">
      <div className="jp-VerticaExplorer-previewBar">
        <span className="jp-VerticaExplorer-previewControls">
          <label className="jp-VerticaExplorer-checkRow">
            {labels.connectionLabel}
            <select
              className="jp-VerticaExplorer-select"
              aria-label={labels.connectionLabel}
              value={widget.connection}
              onChange={e => widget.setConnection(e.target.value)}
            >
              <option value="">{labels.connectionPlaceholder}</option>
              {widget.options.connections.map(name => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="jp-VerticaExplorer-checkRow">
            {labels.completionScope}
            <select
              className="jp-VerticaExplorer-select"
              aria-label={labels.completionScope}
              title={labels.completionScopeHint}
              value={widget.completionScope}
              onChange={e => {
                widget.completionScope = e.target.value;
                widget.update();
              }}
            >
              <option value="all">{labels.completionScopeAll}</option>
              <option value="pinned">{labels.completionScopePinned}</option>
              {(widget.options.getSchemaNames?.() ?? []).map(name => (
                <option key={name} value={`s:${name}`}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="jp-VerticaExplorer-checkRow">
            {labels.previewRows}
            <input
              type="number"
              min={1}
              max={max}
              step={1}
              className="jp-VerticaExplorer-select jp-VerticaExplorer-rowsInput"
              value={rowsText}
              aria-label={labels.previewRows}
              title={labels.previewRowsHint}
              aria-invalid={invalid !== null}
              onChange={e => setRowsText(e.target.value)}
            />
          </label>
        </span>
        <span className="jp-VerticaExplorer-previewControls">
          <HelpButton topic="sql" />
          <button
            type="button"
            className="jp-mod-styled jp-VerticaExplorer-btn"
            title={labels.sqlOpenTitle}
            onClick={() => void widget.openFile()}
          >
            {labels.sqlOpen}
          </button>
          <button
            type="button"
            className="jp-mod-styled jp-VerticaExplorer-btn"
            title={labels.sqlSaveTitle}
            onClick={() => void widget.saveQuery()}
          >
            {labels.sqlSave}
          </button>
          <button
            type="button"
            className="jp-mod-styled jp-VerticaExplorer-btn"
            title={labels.sqlHistoryTitle}
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen(open => !open)}
          >
            {`${labels.sqlHistory} (${widget.options.history.entries.length})`}
          </button>
          <span className="jp-VerticaExplorer-secondary">
            {labels.sqlShortcut}
          </span>
          <button
            type="button"
            className="jp-mod-styled jp-VerticaExplorer-btn jp-VerticaExplorer-runBtn"
            disabled={running || invalid !== null || !widget.connection}
            title={labels.sqlRunTitle}
            onClick={run}
          >
            {labels.sqlRun}
          </button>
          <button
            type="button"
            className="jp-mod-styled jp-VerticaExplorer-btn"
            disabled={running || invalid !== null || !widget.connection}
            title={labels.sqlRunAllTitle}
            onClick={runAll}
          >
            {labels.sqlRunAll}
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
      {invalid !== null && (
        <div className="jp-VerticaExplorer-fieldError" role="alert">
          {`${labels.previewRowsInvalid} ${invalid}.`}
        </div>
      )}
      {historyOpen && (
        <HistoryPanel widget={widget} onClose={() => setHistoryOpen(false)} />
      )}
      <div
        className="jp-VerticaExplorer-sqlEditor"
        ref={host}
        aria-label={labels.sqlEditorLabel}
      />
      <div className="jp-VerticaExplorer-sqlResult">
        {controller.batch && (
          <div className="jp-VerticaExplorer-status" role="status">
            {labels.sqlBatchRunning
              .replace('{i}', String(controller.batch.index))
              .replace('{n}', String(controller.batch.total))}
          </div>
        )}
        {controller.batchSummary && !controller.batch && (
          <div
            className="jp-VerticaExplorer-secondary"
            role="status"
            data-batch-summary
          >
            {controller.batchSummary.stoppedAt === 0
              ? labels.sqlBatchCancelled
              : controller.batchSummary.stoppedAt === null
                ? labels.sqlBatchDone.replace(
                    '{n}',
                    String(controller.batchSummary.total)
                  )
                : labels.sqlBatchStopped
                    .replace('{i}', String(controller.batchSummary.stoppedAt))
                    .replace('{n}', String(controller.batchSummary.total))}
          </div>
        )}
        <div
          className="jp-VerticaExplorer-switch"
          role="group"
          aria-label={labels.sqlSwitchLabel}
        >
          <button
            type="button"
            className={`jp-VerticaExplorer-switchBtn${controller.view === 'result' ? ' jp-mod-active' : ''}`}
            aria-pressed={controller.view === 'result'}
            onClick={() => controller.setView('result')}
          >
            {labels.sqlResultTab}
          </button>
          <button
            type="button"
            className={`jp-VerticaExplorer-switchBtn${controller.view === 'stats' ? ' jp-mod-active' : ''}`}
            aria-pressed={controller.view === 'stats'}
            disabled={!controller.canStats}
            title={controller.canStats ? undefined : labels.sqlStatsDisabled}
            onClick={() => controller.setView('stats')}
          >
            {labels.switchToStats}
          </button>
        </div>
        <div
          className="jp-VerticaExplorer-tabPane"
          hidden={controller.view !== 'result'}
        >
          <SqlResultPane widget={widget} />
        </div>
        <div
          className="jp-VerticaExplorer-tabPane"
          hidden={controller.view !== 'stats'}
        >
          {controller.stats && (
            <StatsView
              controller={controller.stats}
              getMaxSampleRows={widget.options.getMaxSampleRows}
              onExportCsv={() => widget.exportStats()}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function formatTime(at: number): string {
  return new Date(at).toLocaleString(undefined, {
    dateStyle: 'short',
    timeStyle: 'medium'
  });
}

/** Liste de l'historique : recherche, rappel dans l'editeur, effacement (EXG-L9-06). */
function HistoryPanel(props: {
  widget: SqlWidget;
  onClose(): void;
}): JSX.Element {
  const { widget, onClose } = props;
  const history = widget.options.history;
  const [filter, setFilter] = React.useState('');
  const shown = history.search(filter);
  return (
    <section
      className="jp-VerticaExplorer-history"
      role="region"
      aria-label={labels.historyTitle}
    >
      <div className="jp-VerticaExplorer-historyBar">
        <strong>{labels.historyTitle}</strong>
        <input
          type="search"
          className="jp-VerticaExplorer-search"
          placeholder={labels.historySearch}
          aria-label={labels.historySearch}
          value={filter}
          onChange={e => setFilter(e.target.value)}
        />
        <button
          type="button"
          className="jp-mod-styled jp-VerticaExplorer-btn"
          disabled={history.entries.length === 0}
          onClick={() => void widget.clearHistory()}
        >
          {labels.historyClear}
        </button>
        <button
          type="button"
          className="jp-VerticaExplorer-btn"
          aria-label={labels.historyClose}
          title={labels.historyClose}
          onClick={onClose}
        >
          ✕
        </button>
      </div>
      <div className="jp-VerticaExplorer-secondary">{labels.historyNote}</div>
      {history.entries.length === 0 ? (
        <div className="jp-VerticaExplorer-empty">{labels.historyEmpty}</div>
      ) : shown.length === 0 ? (
        <div className="jp-VerticaExplorer-empty">{labels.historyNoMatch}</div>
      ) : (
        <ul className="jp-VerticaExplorer-historyList">
          {shown.map(entry => (
            <li key={`${entry.at}:${entry.sql}`}>
              <button
                type="button"
                className="jp-VerticaExplorer-historyItem"
                title={`${labels.historyRecall}\n\n${entry.sql.slice(0, 600)}`}
                onClick={() => {
                  widget.recall(entry.sql);
                  onClose();
                }}
              >
                <span className="jp-VerticaExplorer-secondary">
                  {formatTime(entry.at)}
                </span>
                <code className="jp-VerticaExplorer-historySql">
                  {entry.sql.replace(/\s+/g, ' ').slice(0, 160)}
                </code>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SqlResultPane(props: { widget: SqlWidget }): JSX.Element {
  const { controller } = props.widget;
  const result = controller.result;
  return (
    <div className="jp-VerticaExplorer-preview">
      {result && controller.status === 'done' && (
        <div className="jp-VerticaExplorer-infoCard" role="status">
          {result.kind === 'write' ? (
            <span className="jp-VerticaExplorer-kindChip jp-mod-temp">
              {labels.sqlWriteChip}
            </span>
          ) : null}
          <span className="jp-VerticaExplorer-infoItem">
            <span className="jp-VerticaExplorer-infoValue">
              {result.rowCount}
            </span>
            <span className="jp-VerticaExplorer-infoLabel">
              {labels.previewRowCount}
            </span>
          </span>
          <span className="jp-VerticaExplorer-infoItem">
            <span className="jp-VerticaExplorer-infoLabel">
              {labels.previewDuration}
            </span>
            <span className="jp-VerticaExplorer-infoValue">
              {`${result.elapsedMs} ${labels.previewMs}`}
            </span>
          </span>
          {controller.lastSql !== null && (
            <span
              className="jp-VerticaExplorer-infoItem"
              title={controller.lastSql}
            >
              <span className="jp-VerticaExplorer-infoLabel">
                {labels.sqlExecuted}
              </span>
              <code className="jp-VerticaExplorer-infoValue">
                {controller.lastSql.replace(/\s+/g, ' ').slice(0, 80)}
              </code>
            </span>
          )}
          {result.truncated && (
            <span className="jp-VerticaExplorer-kindChip jp-mod-temp">
              {`${labels.sqlTruncated} ${result.limit}`}
            </span>
          )}
          {result.columns.length > 0 && result.rowCount > 0 && (
            <FilterToggle state={controller.table} />
          )}
          {result.columns.length > 0 && result.rowCount > 0 && (
            <button
              type="button"
              className="jp-mod-styled jp-VerticaExplorer-btn"
              title={labels.exportCsvTitle}
              onClick={() => props.widget.exportResult()}
            >
              {labels.exportCsv}
            </button>
          )}
          {result.message && (
            <span className="jp-VerticaExplorer-infoValue">
              {result.message}
            </span>
          )}
        </div>
      )}
      <div className="jp-VerticaExplorer-previewBody">
        <RunStatus status={controller.status} error={controller.error} />
        {controller.status === 'idle' && !result && (
          <div className="jp-VerticaExplorer-empty">{labels.sqlEmpty}</div>
        )}
        {controller.status === 'done' &&
          result &&
          result.columns.length === 0 && (
            <div className="jp-VerticaExplorer-empty" role="status">
              {result.message ?? labels.sqlNoColumns}
            </div>
          )}
        {controller.status === 'done' &&
          result &&
          result.columns.length > 0 &&
          result.rowCount === 0 && (
            <div className="jp-VerticaExplorer-empty" role="status">
              {labels.previewEmpty}
            </div>
          )}
        {controller.status === 'done' &&
          result &&
          result.columns.length > 0 &&
          result.rowCount > 0 && (
            <VirtualGrid
              columns={result.columns}
              result={result}
              table={controller.table}
            />
          )}
      </div>
    </div>
  );
}

/** Onglet d'editeur SQL (lot 8) : editeur, resultat en tableau, statistiques du resultat. */
export class SqlWidget extends ReactWidget {
  connection: string;
  /** Mis a jour par le rendu : execute avec la valeur de « Lignes » (Ctrl+Entree). */
  runHandler: () => void = () => undefined;
  private _editor: CodeEditor.IEditor | null = null;
  private _lastOffset = 0;
  private _markedError: unknown = null;
  private _draft: string;

  constructor(readonly options: ISqlWidgetOptions) {
    super();
    this.id = options.id;
    this.connection = options.connection;
    this._draft = options.initialSql;
    this.title.label = options.title;
    this.title.caption = options.title;
    this.title.icon = codeIcon;
    this.title.closable = true;
    this.addClass('jp-VerticaExplorer-previewWidget');
    options.controller.subscribe(() => this._syncErrorMark());
  }

  /** Souligne dans l'editeur la zone fautive d'une erreur dont la position est connue (F1). */
  private _syncErrorMark(): void {
    const editor = this._editor as CodeMirrorEditor | null;
    const { error, status } = this.controller;
    if (!editor || status !== 'error' || !error) {
      this._markedError = null;
      return;
    }
    if (this._markedError === error) {
      return;
    }
    this._markedError = error;
    const position = errorPosition(error);
    if (position === null) {
      return;
    }
    const view = editor.editor;
    const from = this._lastOffset + position - 1;
    if (from < 0 || from >= view.state.doc.length) {
      return;
    }
    view.dispatch({
      effects: setErrorMark.of({
        from,
        to: wordEnd(view.state.doc.toString(), from)
      })
    });
  }

  get controller(): SqlController {
    return this.options.controller;
  }

  /** Schémas des suggestions : `all`, `pinned` ou `s:<schéma>` (lot 27). */
  completionScope = 'all';

  /** Liste de schémas à proposer, ou null pour tous (EXG-L27-03). */
  scopeSchemas(): string[] | null {
    if (this.completionScope === 'pinned') {
      return this.options.getPinnedSchemas?.() ?? [];
    }
    if (this.completionScope.startsWith('s:')) {
      return [this.completionScope.slice(2)];
    }
    return null;
  }

  setConnection(name: string): void {
    this.connection = name;
    this.options.completion.clear();
    this.options.onConnectionChange(name);
    this.update();
  }

  /**
   * Texte a executer (EXG-L11-08) : la selection si elle existe, sinon la requete ou se trouve le
   * curseur, sinon la premiere ; a defaut (aucune requete) tout le texte.
   */
  currentSql(): string {
    return this.currentStatement().sql;
  }

  /** Requete a lancer et sa position dans le texte de l'editeur (pour souligner une erreur, F1). */
  currentStatement(): { sql: string; offset: number } {
    const editor = this._editor as CodeMirrorEditor | null;
    if (!editor) {
      const found = statementRangeAt(this._draft, 0);
      return { sql: found?.text ?? this._draft, offset: found?.from ?? 0 };
    }
    const state = editor.editor.state;
    const range = state.selection.main;
    if (!range.empty) {
      const selected = state.sliceDoc(range.from, range.to);
      if (selected.trim() !== '') {
        const lead = selected.length - selected.replace(/^\s+/, '').length;
        return { sql: selected, offset: range.from + lead };
      }
    }
    const text = state.doc.toString();
    const found = statementRangeAt(text, range.head);
    return { sql: found?.text ?? text, offset: found?.from ?? 0 };
  }

  /** Texte entier de l'editeur (et non la seule selection). */
  editorText(): string {
    const editor = this._editor as CodeMirrorEditor | null;
    return editor ? editor.editor.state.doc.toString() : this._draft;
  }

  /** Insere `text` au curseur (ou remplace la selection), sans rien executer (P-14). */
  insertAtCursor(text: string): void {
    const editor = this._editor as CodeMirrorEditor | null;
    if (editor) {
      const view = editor.editor;
      view.dispatch(view.state.replaceSelection(text));
      editor.focus();
    } else {
      this._draft = `${this._draft}${text}`;
    }
  }

  /** Remplace le texte de l'editeur sans rien executer (rappel ou fichier charge). */
  setEditorText(text: string): void {
    if (this._editor) {
      this._editor.model.sharedModel.setSource(text);
      this._editor.focus();
    } else {
      this._draft = text;
    }
  }

  /**
   * « Tout executer » : toutes les requetes du texte (ou de la selection s'il y en a plusieurs) l'une apres
   * l'autre, arret a la premiere erreur (E-02, D-108).
   */
  executeAll(rows: number, whole = true): void {
    const editor = this._editor as CodeMirrorEditor | null;
    const text = this.editorText();
    let items = statementRanges(text);
    if (!whole && editor) {
      const range = editor.editor.state.selection.main;
      if (!range.empty) {
        items = statementRanges(
          editor.editor.state.sliceDoc(range.from, range.to),
          range.from
        );
      }
    }
    if (items.length === 0) {
      return;
    }
    for (const item of items) {
      this.options.history.add(item.text);
    }
    void this.controller.runMany(
      items.map(i => ({ sql: i.text, offset: i.from })),
      rows,
      item => {
        this._lastOffset = item.offset;
      }
    );
  }

  /** Nombre de requetes de la selection (0 si rien n'est selectionne). */
  selectedStatements(): number {
    const editor = this._editor as CodeMirrorEditor | null;
    if (!editor) {
      return 0;
    }
    const range = editor.editor.state.selection.main;
    return range.empty
      ? 0
      : statementRanges(editor.editor.state.sliceDoc(range.from, range.to))
          .length;
  }

  execute(rows: number): void {
    if (this.selectedStatements() > 1) {
      this.executeAll(rows, false);
      return;
    }
    const { sql, offset } = this.currentStatement();
    this._lastOffset = offset;
    // L'historique garde le texte lance, jamais le resultat (EXG-L9-05).
    this.options.history.add(sql);
    void this.controller.run(sql, rows);
  }

  /** Rappelle une requete de l'historique dans l'editeur (EXG-L9-06). */
  recall(sql: string): void {
    this.options.history.keepDraft(this.editorText()); // rien n'est perdu
    this.setEditorText(sql);
  }

  /** « Enregistrer » : tout le texte de l'editeur dans un fichier .sql (EXG-L9-01). */
  async saveQuery(): Promise<void> {
    const text = this.editorText();
    if (text.trim() === '') {
      Notification.warning(labels.fileNothing, { autoClose: 4000 });
      return;
    }
    const path = await this.options.files.saveText({
      kind: 'sql',
      baseName: 'requete',
      text
    });
    if (path !== null) {
      this.setTabName(path);
    }
  }

  /**
   * L'onglet prend le nom du fichier enregistre ou charge, sans `.sql` ; un numero est ajoute si un autre
   * onglet porte deja ce titre (E-03, D-107). Le titre n'est pas conserve apres un redemarrage.
   */
  setTabName(path: string): void {
    const base = tabNameOf(path);
    if (base === '') {
      return;
    }
    const taken = new Set(
      (this.options.otherTitles?.() ?? []).map(t => t.toLowerCase())
    );
    let label = base;
    for (let n = 2; taken.has(label.toLowerCase()); n++) {
      label = `${base} (${n})`;
    }
    this.title.label = label;
    this.title.caption = path;
  }

  /**
   * « Charger un script SQL » : tout le texte du fichier dans l'editeur, rien dans l'historique,
   * rien d'execute (EXG-L11-10).
   */
  async openFile(): Promise<void> {
    const picked = await this.options.files.pickSqlText();
    if (picked === null) {
      return;
    }
    const { text, path } = picked;
    if (text.trim() === '') {
      Notification.warning(labels.fileNoStatement, { autoClose: 6000 });
      return;
    }
    this.setEditorText(text);
    this.setTabName(path);
    Notification.success(
      labels.fileLoaded.replace('{n}', String(splitStatements(text).length)),
      { autoClose: 5000 }
    );
  }

  async clearHistory(): Promise<void> {
    const answer = await showDialog({
      title: labels.historyClear,
      body: labels.historyClearConfirm,
      buttons: [
        Dialog.cancelButton({ label: labels.selectCancel }),
        Dialog.warnButton({ label: labels.historyClear })
      ],
      defaultButton: 0
    });
    if (answer.button.accept) {
      this.options.history.clear();
    }
  }

  /** « Exporter en CSV » du resultat : les lignes affichees, filtrees et triees (EXG-L9-02, EXG-L11-06). */
  exportResult(): void {
    const result = this.controller.result;
    if (!result) {
      return;
    }
    const rows = visibleRows(
      result.rows,
      rowsModel(result.columns, result.rows),
      this.controller.table
    );
    void this.options.files.saveText({
      kind: 'csv',
      baseName: 'requete_result',
      csv: { header: result.columns.map(c => c.name), rows },
      truncated: result.truncatedCells.length
    });
  }

  exportStats(): void {
    const result = this.controller.stats?.result;
    if (!result) {
      return;
    }
    const stats = this.controller.stats;
    const columns = stats
      ? visibleRows(result.columns, statsModel(result.columns), stats.table)
      : result.columns;
    void this.options.files.saveText({
      kind: 'csv',
      baseName: 'requete_stats',
      csv: { header: STATS_CSV_HEADER, rows: statsRows(columns) }
    });
  }

  /** Cree l'editeur CodeMirror dans `host` (appele par le rendu, une fois par montage). */
  mountEditor(host: HTMLElement): void {
    this.unmountEditor();
    const data = this.options.completion;
    const source = async (ctx: CompletionContext) => {
      const found = await computeCompletions(
        ctx.state.doc.toString(),
        ctx.pos,
        data,
        {
          explicit: ctx.explicit,
          defaultSchema: this.options.getDefaultSchema(),
          scope: this.scopeSchemas()
        }
      );
      if (ctx.aborted) {
        return null;
      }
      if (found.items.length === 0 && found.notice) {
        // P-20 : une ligne explicative au lieu d'un silence ; choisir cette ligne ne fait rien.
        return {
          from: found.from,
          filter: false,
          options: [
            {
              label: found.notice,
              apply: () => undefined,
              type: 'text',
              detail: ''
            }
          ]
        };
      }
      if (found.items.length === 0) {
        return null;
      }
      return {
        from: found.from,
        filter: false,
        options: found.items.map(i => ({
          label: i.label,
          apply:
            i.from === undefined
              ? i.apply
              : (view: EditorView, _c: unknown, _from: number, to: number) => {
                  view.dispatch({
                    changes: { from: i.from as number, to, insert: i.apply },
                    selection: { anchor: (i.from as number) + i.apply.length }
                  });
                },
          type: CM_TYPES[i.kind],
          detail: i.detail
        }))
      };
    };
    const model = new CodeEditor.Model({ mimeType: 'text/x-sql' });
    model.sharedModel.setSource(this._draft);
    this._editor = this.options.editorServices.factoryService.newInlineEditor({
      host,
      model,
      config: { lineNumbers: true, lineWrap: 'on' },
      extensions: [
        autocompletion({ override: [source] }),
        ...(this.options.openTable
          ? tableLinkExtension({
              getData: () => data,
              getDefaultSchema: () => this.options.getDefaultSchema(),
              open: link =>
                this.options.openTable?.({
                  connection: this.connection,
                  schema: link.schema,
                  object: link.name
                })
            })
          : []),
        errorMarkField,
        activeStatementPlugin,
        Prec.highest(
          keymap.of([
            {
              key: 'Mod-Enter',
              run: () => {
                this.runHandler();
                return true;
              }
            }
          ])
        )
      ]
    });
  }

  unmountEditor(): void {
    if (this._editor) {
      this._draft = this._editor.model.sharedModel.getSource();
      this._editor.dispose();
      this._editor = null;
    }
  }

  protected render(): JSX.Element {
    return <SqlTab widget={this} />;
  }

  protected onActivateRequest(msg: Message): void {
    super.onActivateRequest(msg);
    this._editor?.focus();
  }

  /** Fermer l'onglet detruit le widget et son brouillon (EXG-L8-13, comme D-36). */
  protected onCloseRequest(msg: Message): void {
    super.onCloseRequest(msg);
    this.dispose();
  }

  dispose(): void {
    this.unmountEditor();
    this.controller.dispose();
    super.dispose();
  }
}

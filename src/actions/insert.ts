import { ISignal } from '@lumino/signaling';
import {
  INotebookTracker,
  NotebookActions,
  NotebookPanel
} from '@jupyterlab/notebook';
import { Widget } from '@lumino/widgets';

import { labels } from '../labels';
import { IInsertTarget } from './controller';

/** Suivi minimal du document courant (LabShell.currentChanged), absent d'IShell. */
interface IShellLike {
  currentWidget: Widget | null;
  activateById(id: string): void;
  currentChanged?: ISignal<unknown, { newValue: Widget | null }>;
}

function notebookTarget(
  panel: NotebookPanel,
  show: (id: string) => void
): IInsertTarget {
  const notebook = panel.content;
  return {
    describe: () =>
      `${panel.title.label}, ${labels.cell} ${notebook.activeCellIndex + 1}`,
    replaceSelection: text => {
      show(panel.id);
      const editor = notebook.activeCell?.editor;
      editor?.replaceSelection?.(text);
      editor?.focus();
    },
    codeAbove: () => {
      const parts: string[] = [];
      const last = notebook.activeCellIndex;
      notebook.widgets.forEach((cell, i) => {
        if (i <= last && cell.model.type === 'code') {
          parts.push(cell.model.sharedModel.getSource());
        }
      });
      return parts.join('\n');
    },
    insertBlock: text => {
      show(panel.id);
      // Nouvelle cellule de code sous la cellule active ; elle devient active (EXG-L5-07).
      NotebookActions.insertBelow(notebook);
      NotebookActions.changeCellType(notebook, 'code');
      const cell = notebook.activeCell;
      if (cell) {
        cell.model.sharedModel.setSource(text);
        cell.editor?.focus();
      }
    }
  };
}

/** Fenêtre SQL de l'extension : insertion au curseur (P-14). */
export interface ISqlInsertable {
  insertAtCursor(text: string): void;
}

function sqlTarget(widget: Widget, sql: ISqlInsertable): IInsertTarget {
  return {
    describe: () => widget.title.label,
    replaceSelection: text => sql.insertAtCursor(text),
    insertBlock: text => sql.insertAtCursor(text)
  };
}

/**
 * Cible d'insertion (P-14) : **uniquement la fenêtre active**, si c'est un notebook ou une fenêtre
 * SQL de l'extension. Aucune mémoire d'une fenêtre précédente, aucun fichier texte : si la fenêtre
 * active n'est pas l'une de celles-là, il n'y a pas de cible et l'action le dit.
 */
export class TargetResolver {
  constructor(
    private readonly _shell: IShellLike,
    private readonly _notebooks: INotebookTracker | null,
    private readonly _sqlWindows: () => Iterable<Widget & ISqlInsertable>
  ) {}

  /** Cible = fenêtre active ; null si ce n'est ni un notebook ni une fenêtre SQL. */
  resolve(): IInsertTarget | null {
    const show = (id: string): void => this._shell.activateById(id);
    const current = this._shell.currentWidget;
    if (!current || current.isDisposed) {
      return null;
    }
    for (const sql of this._sqlWindows()) {
      if (sql === current) {
        return sqlTarget(current, sql);
      }
    }
    if (this._notebooks?.has(current)) {
      return notebookTarget(current as NotebookPanel, show);
    }
    return null;
  }

  /** Fenêtre SQL cible : la fenêtre active si c'en est une, sinon la dernière ouverte (EXG-L26-03). */
  resolveSql(): IInsertTarget | null {
    const current = this._shell.currentWidget;
    let last: (Widget & ISqlInsertable) | null = null;
    for (const sql of this._sqlWindows()) {
      if (sql === current) {
        return sqlTarget(sql, sql);
      }
      if (!sql.isDisposed) {
        last = sql;
      }
    }
    return last ? sqlTarget(last, last) : null;
  }
}

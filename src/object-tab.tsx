import { ReactWidget } from '@jupyterlab/ui-components';
import { Message } from '@lumino/messaging';
import * as React from 'react';

import { tableIcon } from './icon';
import { labels } from './labels';
import { STATS_CSV_HEADER, statsRows } from './files/csv';
import { rowsModel, statsModel, visibleRows } from './table/models';
import { IFileService } from './files/types';
import { PreviewController } from './preview/controller';
import { PreviewView } from './preview/PreviewView';
import { StatsController } from './stats/controller';
import { StatsView } from './stats/StatsView';

export type TabMode = 'preview' | 'stats';

/** Bascule « Aperçu / Statistiques » d'un onglet d'objet (EXG-L6-12, EXG-L7-11). */
function ModeSwitch(props: {
  mode: TabMode;
  onChange(mode: TabMode): void;
}): JSX.Element {
  const item = (mode: TabMode, text: string, title: string) => (
    <button
      type="button"
      className={`jp-VerticaExplorer-switchBtn${props.mode === mode ? ' jp-mod-active' : ''}`}
      aria-pressed={props.mode === mode}
      title={title}
      onClick={() => props.onChange(mode)}
    >
      {text}
    </button>
  );
  return (
    <div
      className="jp-VerticaExplorer-switch"
      role="group"
      aria-label={labels.switchLabel}
    >
      {item('preview', labels.switchToPreview, labels.switchToPreviewTitle)}
      {item('stats', labels.switchToStats, labels.switchToStatsTitle)}
    </div>
  );
}

/**
 * Onglet d'un objet (table ou vue) : l'apercu et les statistiques partagent le meme onglet,
 * un seul des deux est monte a la fois ; l'autre garde son resultat dans son controleur.
 */
export class ObjectWidget extends ReactWidget {
  private _mode: TabMode = 'preview';

  constructor(
    readonly preview: PreviewController,
    readonly stats: StatsController,
    private readonly _getMaxRows: () => number,
    private readonly _getMaxSampleRows: () => number,
    private readonly _initialRows: number,
    private readonly _files?: IFileService
  ) {
    super();
    const { connection, schema, object } = preview.target;
    this.id = `vertica-explorer:object:${connection}:${schema}.${object}`;
    this.title.caption = `${connection} — ${schema}.${object}`;
    this.title.icon = tableIcon;
    this.title.closable = true;
    this.addClass('jp-VerticaExplorer-previewWidget');
    this._refreshTitle();
  }

  get mode(): TabMode {
    return this._mode;
  }

  /** Affiche `mode` ; lance le calcul au premier affichage, ou le relance si `rerun`. */
  showMode(mode: TabMode, rerun = false): void {
    this._mode = mode;
    this._refreshTitle();
    if (mode === 'preview') {
      if (this.preview.status === 'idle') {
        void this.preview.run(this._initialRows);
      } else if (rerun) {
        void this.preview.run(this.preview.rows);
      }
    } else if (this.stats.status === 'idle') {
      void this.stats.run('sample', this.stats.sampleRows);
    } else if (rerun) {
      void this.stats.run('sample', this.stats.sampleRows);
    }
    this.update();
  }

  /** Titre de l'onglet et rendu apres un changement de langue. */
  refreshLabels(): void {
    this._refreshTitle();
    this.update();
  }

  /** « Exporter en CSV » de l'apercu : les lignes affichees, filtrees et triees (EXG-L9-02, EXG-L11-06). */
  private _exportPreview = (): void => {
    const result = this.preview.result;
    if (!result || !this._files) {
      return;
    }
    const { schema, object } = this.preview.target;
    void this._files.saveText({
      kind: 'csv',
      baseName: `${schema}.${object}_preview`,
      csv: {
        header: result.columns.map(c => c.name),
        rows: visibleRows(
          result.rows,
          rowsModel(result.columns, result.rows),
          this.preview.table
        )
      },
      truncated: result.truncatedCells.length
    });
  };

  private _exportStats = (): void => {
    const result = this.stats.result;
    if (!result || !this._files) {
      return;
    }
    const { schema, object } = this.preview.target;
    void this._files.saveText({
      kind: 'csv',
      baseName: `${schema}.${object}_stats`,
      csv: {
        header: STATS_CSV_HEADER,
        rows: statsRows(
          visibleRows(
            result.columns,
            statsModel(result.columns),
            this.stats.table
          )
        )
      }
    });
  };

  private _refreshTitle(): void {
    // Titre = `schema.objet` seul (EXG-L6-14) ; la bascule indique la vue affichee.
    const { schema, object } = this.preview.target;
    this.title.label = `${schema}.${object}`;
  }

  protected render(): JSX.Element {
    const preview = this._mode === 'preview';
    return (
      <div className="jp-VerticaExplorer-objectTab">
        <ModeSwitch mode={this._mode} onChange={m => this.showMode(m)} />
        <div className="jp-VerticaExplorer-tabPane">
          {preview ? (
            <PreviewView
              controller={this.preview}
              getMaxRows={this._getMaxRows}
              onExportCsv={this._files ? this._exportPreview : undefined}
            />
          ) : (
            <StatsView
              controller={this.stats}
              getMaxSampleRows={this._getMaxSampleRows}
              onExportCsv={this._files ? this._exportStats : undefined}
            />
          )}
        </div>
      </div>
    );
  }

  /** Fermer l'onglet detruit le widget : « Previsualiser » / « Statistiques » en recree un. */
  protected onCloseRequest(msg: Message): void {
    super.onCloseRequest(msg);
    this.dispose();
  }

  dispose(): void {
    this.preview.dispose();
    this.stats.dispose();
    super.dispose();
  }
}

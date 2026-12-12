import { Dialog, Notification } from '@jupyterlab/apputils';
import type { IDocumentManager } from '@jupyterlab/docmanager';
import { FileDialog } from '@jupyterlab/filebrowser';
import { Contents } from '@jupyterlab/services';
import { ReactWidget } from '@jupyterlab/ui-components';
import * as React from 'react';

import { labels } from '../labels';
import { MAX_LOAD_LENGTH } from '../sql/split';
import {
  defaultFileName,
  extensionFilter,
  fileNameError,
  uniqueName,
  withExtension
} from './names';
import {
  analyzeCsv,
  buildCsv,
  CSV_DELIMITERS,
  CsvAsk,
  CsvSpecial,
  DEFAULT_CSV_OPTIONS,
  ICsvOptions,
  ICsvReport
} from './csv-export';
import { IFileService, ISaveOptions } from './types';

/** Preferences d'export CSV (reglages utilisateur) : quand demander, et valeurs par defaut. */
export interface ICsvPrefs extends ICsvOptions {
  ask: CsvAsk;
}

export interface IFileServiceDeps {
  contents: Contents.IManager;
  /** Repertoire courant de l'explorateur de fichiers (chemin relatif a la racine du serveur). */
  getDirectory(): string;
  /** Absent : le selecteur de fichiers SQL n'est pas disponible. */
  docManager: IDocumentManager | null;
  /** Affiche un dossier dans l'explorateur de fichiers (action « Ouvrir le dossier »). */
  openDirectory?(path: string): void;
  /** Preferences d'export CSV, relues a chaque export (reglages utilisateur). */
  getCsvPrefs?(): ICsvPrefs;
}

interface ISaveChoice {
  name: string;
  directory: string;
}

/**
 * Corps de la boite « Enregistrer sous » : nom du fichier et dossier cible modifiable (B1).
 * « Changer de dossier… » ferme la boite (`folderRequested`) : le selecteur de dossiers ne peut pas s'ouvrir par-dessus,
 * JupyterLab met les boites de dialogue en file d'attente et ne montre la suivante qu'apres la fermeture de la premiere.
 */
class SaveBody extends ReactWidget implements Dialog.IBodyWidget<ISaveChoice> {
  private _name: string;
  private _directory: string;

  constructor(
    name: string,
    directory: string,
    private readonly _ext: string,
    private readonly _canChange: boolean,
    private readonly _requestFolder: () => void
  ) {
    super();
    this._name = name;
    this._directory = directory;
  }

  /** Vrai quand la boite a ete fermee pour choisir un autre dossier. */
  folderRequested = false;

  getValue(): ISaveChoice {
    return { name: this._name, directory: this._directory };
  }

  protected render(): JSX.Element {
    return (
      <SaveForm
        name={this._name}
        directory={this._directory}
        ext={this._ext}
        canChange={this._canChange}
        onName={value => {
          this._name = value;
        }}
        onChangeFolder={() => {
          if (!this.folderRequested) {
            // Un seul envoi : les clics suivants sont ignores.
            this.folderRequested = true;
            this._requestFolder();
          }
        }}
      />
    );
  }
}

function SaveForm(props: {
  name: string;
  directory: string;
  ext: string;
  canChange: boolean;
  onName(value: string): void;
  onChangeFolder(): void;
}): JSX.Element {
  const [name, setName] = React.useState(props.name);
  return (
    <div className="jp-VerticaExplorer-saveForm">
      <label className="jp-VerticaExplorer-field">
        <span className="jp-VerticaExplorer-fieldLabel">
          {`${labels.fileNameLabel} — ${labels.fileExtensionHint.replace('{ext}', `.${props.ext}`)}`}
        </span>
        <input
          type="text"
          className="jp-VerticaExplorer-select"
          value={name}
          aria-label={labels.fileNameLabel}
          spellCheck={false}
          autoFocus
          onFocus={e => e.target.select()}
          onChange={e => {
            setName(e.target.value);
            props.onName(e.target.value);
          }}
        />
      </label>
      <div className="jp-VerticaExplorer-saveFolder">
        <span className="jp-VerticaExplorer-fieldLabel">
          {labels.fileFolder}
        </span>
        <code className="jp-VerticaExplorer-saveFolderPath">
          {props.directory === ''
            ? labels.fileFolderRoot
            : `${props.directory}/`}
        </code>
        {props.canChange && (
          <button
            type="button"
            className="jp-mod-styled jp-VerticaExplorer-btn"
            onClick={props.onChangeFolder}
          >
            {labels.fileChangeFolder}
          </button>
        )}
      </div>
    </div>
  );
}

class CsvBody extends ReactWidget implements Dialog.IBodyWidget<ICsvOptions> {
  private _value: ICsvOptions;

  constructor(
    private readonly _report: ICsvReport,
    initial: ICsvOptions
  ) {
    super();
    this._value = { ...initial };
  }

  getValue(): ICsvOptions {
    return this._value;
  }

  protected render(): JSX.Element {
    return (
      <CsvForm
        report={this._report}
        initial={this._value}
        onChange={value => {
          this._value = value;
        }}
      />
    );
  }
}

function CsvForm(props: {
  report: ICsvReport;
  initial: ICsvOptions;
  onChange(value: ICsvOptions): void;
}): JSX.Element {
  const [value, setValue] = React.useState(props.initial);
  const update = (patch: Partial<ICsvOptions>): void => {
    const next = { ...value, ...patch };
    setValue(next);
    props.onChange(next);
  };
  const { report } = props;
  const delimNames: Record<string, string> = {
    ',': labels.csvDelimComma,
    ';': labels.csvDelimSemicolon,
    '\t': labels.csvDelimTab,
    '|': labels.csvDelimPipe
  };
  const specials: [CsvSpecial, string][] = [
    ['keep', labels.csvSpecialKeep],
    ['remove', labels.csvSpecialRemove],
    ['space', labels.csvSpecialSpace],
    ['escape', labels.csvSpecialEscape],
    ['html', labels.csvSpecialHtml],
    ['url', labels.csvSpecialUrl]
  ];
  return (
    <div className="jp-VerticaExplorer-saveForm jp-VerticaExplorer-csvForm">
      <p>{labels.csvIntro}</p>
      <ul>
        {report.special > 0 && (
          <li>
            {labels.csvFoundSpecial.replace('{n}', String(report.special))}
          </li>
        )}
        {report.separator > 0 && (
          <li>
            {labels.csvFoundSeparator
              .replace('{n}', String(report.separator))
              .replace(
                '{sep}',
                value.delimiter === '\t' ? '⇥' : value.delimiter
              )}
          </li>
        )}
        {report.suggested !== null && (
          <li>
            {labels.csvFoundSuggest.replace(
              '{sep}',
              report.suggested === '\t' ? '⇥' : report.suggested
            )}
          </li>
        )}
      </ul>
      <label className="jp-VerticaExplorer-field">
        <span className="jp-VerticaExplorer-fieldLabel">
          {labels.csvDelimiter}
        </span>
        <select
          className="jp-VerticaExplorer-select"
          value={value.delimiter}
          aria-label={labels.csvDelimiter}
          onChange={e => update({ delimiter: e.target.value })}
        >
          {CSV_DELIMITERS.map(d => (
            <option key={d} value={d}>
              {delimNames[d]}
            </option>
          ))}
        </select>
      </label>
      <label className="jp-VerticaExplorer-field">
        <span className="jp-VerticaExplorer-fieldLabel">
          {labels.csvSpecial}
        </span>
        <select
          className="jp-VerticaExplorer-select"
          value={value.special}
          aria-label={labels.csvSpecial}
          onChange={e => update({ special: e.target.value as CsvSpecial })}
        >
          {specials.map(([key, text]) => (
            <option key={key} value={key}>
              {text}
            </option>
          ))}
        </select>
      </label>
      <label className="jp-VerticaExplorer-field">
        <input
          type="checkbox"
          checked={value.quoteAll}
          onChange={e => update({ quoteAll: e.target.checked })}
        />{' '}
        {labels.csvQuoteAll}
      </label>
      <label className="jp-VerticaExplorer-field">
        <input
          type="checkbox"
          checked={value.bom}
          onChange={e => update({ bom: e.target.checked })}
        />{' '}
        {labels.csvBom}
      </label>
    </div>
  );
}

function join(directory: string, name: string): string {
  return directory === '' ? name : `${directory.replace(/\/+$/, '')}/${name}`;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Ecriture et lecture de fichiers par l'API de contenus du serveur (EXG-L9-01 a 03, 07). */
export function createFileService(deps: IFileServiceDeps): IFileService {
  const exists = async (path: string): Promise<boolean> => {
    try {
      await deps.contents.get(path, { content: false });
      return true;
    } catch (error) {
      const status = (error as { response?: { status?: number } }).response
        ?.status;
      if (status === 404) {
        return false;
      }
      throw error;
    }
  };

  return {
    async saveText(options: ISaveOptions): Promise<string | null> {
      let content = options.text ?? '';
      if (options.kind === 'csv' && options.csv) {
        const { header, rows } = options.csv;
        const prefs: ICsvPrefs = deps.getCsvPrefs?.() ?? {
          ...DEFAULT_CSV_OPTIONS,
          ask: 'risk'
        };
        let chosen: ICsvOptions = prefs;
        const report = analyzeCsv(header, rows, prefs.delimiter);
        if (prefs.ask === 'always' || (prefs.ask === 'risk' && report.risky)) {
          const body = new CsvBody(report, {
            delimiter: prefs.delimiter,
            quoteAll: prefs.quoteAll,
            special: prefs.special,
            bom: prefs.bom
          });
          const answer = await new Dialog({
            title: labels.csvTitle,
            body,
            buttons: [
              Dialog.cancelButton({ label: labels.selectCancel }),
              Dialog.okButton({ label: labels.csvContinue })
            ],
            defaultButton: 1
          }).launch();
          if (!answer.button.accept || answer.value === null) {
            return null;
          }
          chosen = answer.value;
        }
        content = buildCsv(header, rows, chosen);
      }
      const proposed = defaultFileName(options.baseName, options.kind);
      const pick = deps.docManager
        ? async (): Promise<string | null> => {
            const chosen = await FileDialog.getExistingDirectory({
              manager: deps.docManager as IDocumentManager,
              title: labels.fileFolderDialogTitle,
              defaultPath: deps.getDirectory()
            });
            return chosen.button.accept && chosen.value?.[0]
              ? chosen.value[0].path
              : null;
          }
        : null;
      let name = proposed;
      let directory = deps.getDirectory();
      let answer: Dialog.IResult<ISaveChoice>;
      // Boucle : « Changer de dossier… » ferme la boite, le selecteur s'ouvre seul, puis la boite revient.
      for (;;) {
        const body = new SaveBody(
          name,
          directory,
          options.kind,
          pick !== null,
          () => dialog.resolve(1)
        );
        const dialog = new Dialog({
          title: labels.fileSaveAs,
          body,
          buttons: [
            Dialog.cancelButton({ label: labels.selectCancel }),
            Dialog.okButton({ label: labels.fileSave })
          ],
          defaultButton: 1
        });
        answer = await dialog.launch();
        if (!body.folderRequested) {
          break;
        }
        ({ name, directory } = body.getValue());
        const chosen = await pick?.();
        if (chosen !== null && chosen !== undefined) {
          directory = chosen;
        }
      }
      if (!answer.button.accept || answer.value === null) {
        return null; // annuler n'ecrit rien
      }
      const wanted = withExtension(answer.value.name, options.kind);
      directory = answer.value.directory;
      const problem = fileNameError(wanted);
      if (problem !== null) {
        Notification.error(
          problem === 'empty' ? labels.fileNameEmpty : labels.fileNameInvalid,
          { autoClose: 6000 }
        );
        return null;
      }
      try {
        const name = await uniqueName(wanted, candidate =>
          exists(join(directory, candidate))
        );
        const path = join(directory, name);
        await deps.contents.save(path, {
          type: 'file',
          format: 'text',
          content
        });
        const notes = [
          name !== wanted ? labels.fileSavedRenamed : '',
          options.truncated
            ? `${options.truncated} ${labels.fileTruncated}`
            : ''
        ].filter(Boolean);
        Notification.success(
          `${labels.fileSaved} : ${path}${notes.length ? ` (${notes.join(' ; ')})` : ''}`,
          {
            autoClose: 8000,
            actions: deps.openDirectory
              ? [
                  {
                    label: labels.fileOpenFolder,
                    callback: () => deps.openDirectory?.(directory),
                    displayType: 'default'
                  }
                ]
              : []
          }
        );
        return path;
      } catch (error) {
        // Jamais le texte des donnees dans le message (EXG-L9-08).
        Notification.error(`${labels.fileSaveFailed} : ${message(error)}`, {
          autoClose: 8000
        });
        return null;
      }
    },

    async pickSqlText(): Promise<{ text: string; path: string } | null> {
      if (!deps.docManager) {
        return null;
      }
      const chosen = await FileDialog.getOpenFiles({
        manager: deps.docManager,
        title: labels.sqlOpenDialogTitle,
        defaultPath: deps.getDirectory(),
        filter: extensionFilter('sql')
      });
      const file = chosen.button.accept ? chosen.value?.[0] : undefined;
      if (!file) {
        return null;
      }
      try {
        const model = await deps.contents.get(file.path, {
          content: true,
          type: 'file',
          format: 'text'
        });
        const text = typeof model.content === 'string' ? model.content : '';
        if (text.length > MAX_LOAD_LENGTH) {
          Notification.warning(labels.fileTooLarge, { autoClose: 6000 });
          return null;
        }
        return { text, path: file.path };
      } catch (error) {
        Notification.error(`${labels.fileOpenFailed} : ${message(error)}`, {
          autoClose: 8000
        });
        return null;
      }
    }
  };
}

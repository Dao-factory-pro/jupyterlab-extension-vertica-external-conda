import { Dialog, Notification, showDialog } from '@jupyterlab/apputils';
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
import { IFileService, ISaveOptions } from './types';

export interface IFileServiceDeps {
  contents: Contents.IManager;
  /** Repertoire courant de l'explorateur de fichiers (chemin relatif a la racine du serveur). */
  getDirectory(): string;
  /** Absent : le selecteur de fichiers SQL n'est pas disponible. */
  docManager: IDocumentManager | null;
  /** Affiche un dossier dans l'explorateur de fichiers (action « Ouvrir le dossier »). */
  openDirectory?(path: string): void;
}

interface ISaveChoice {
  name: string;
  directory: string;
}

/** Corps de la boite « Enregistrer sous » : nom du fichier et dossier cible modifiable (B1). */
class SaveBody extends ReactWidget implements Dialog.IBodyWidget<ISaveChoice> {
  private _name: string;
  private _directory: string;

  constructor(
    name: string,
    directory: string,
    private readonly _ext: string,
    private readonly _pickDirectory: (() => Promise<string | null>) | null
  ) {
    super();
    this._name = name;
    this._directory = directory;
  }

  getValue(): ISaveChoice {
    return { name: this._name, directory: this._directory };
  }

  protected render(): JSX.Element {
    return (
      <SaveForm
        name={this._name}
        directory={this._directory}
        ext={this._ext}
        canChange={this._pickDirectory !== null}
        onName={value => {
          this._name = value;
        }}
        onChangeFolder={async () => {
          const chosen = await this._pickDirectory?.();
          if (chosen !== null && chosen !== undefined) {
            this._directory = chosen;
            this.update();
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
      const body = new SaveBody(
        proposed,
        deps.getDirectory(),
        options.kind,
        pick
      );
      const answer = await showDialog({
        title: labels.fileSaveAs,
        body,
        buttons: [
          Dialog.cancelButton({ label: labels.selectCancel }),
          Dialog.okButton({ label: labels.fileSave })
        ],
        defaultButton: 1
      });
      if (!answer.button.accept || answer.value === null) {
        return null; // annuler n'ecrit rien
      }
      const wanted = withExtension(answer.value.name, options.kind);
      const directory = answer.value.directory;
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
          content: options.text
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

    async pickSqlText(): Promise<string | null> {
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
        return text;
      } catch (error) {
        Notification.error(`${labels.fileOpenFailed} : ${message(error)}`, {
          autoClose: 8000
        });
        return null;
      }
    }
  };
}

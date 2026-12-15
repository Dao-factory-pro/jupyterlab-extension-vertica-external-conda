import { toApiError } from '../api';
import { labels } from '../labels';
import { INodePath, ITreeNode, TreeModel } from '../tree/model';
import { NameAction, textForNodes } from './names';
import { planVerticaPy, VerticaPyMode } from './verticapy';

/**
 * Cible d'insertion : le dernier notebook ou editeur de fichier utilise (EXG-L4-03).
 * Les noms vont au curseur ; un bloc (SELECT genere) va dans une nouvelle cellule sous la
 * cellule active d'un notebook, ou au curseur d'un editeur de fichier (EXG-L5-07).
 */
export interface IInsertTarget {
  /** Insere un nom au curseur (remplace la selection), amene la cible au premier plan. */
  replaceSelection(text: string): void;
  /** Code des cellules de code du notebook jusqu'a la cellule active comprise ; absent hors notebook (lot 28). */
  codeAbove?(): string;
  /** Insere un bloc : nouvelle cellule de code sous la cellule active (notebook). */
  insertBlock(text: string): void;
  /** Ou le texte a ete insere : « analyse.ipynb, cellule 3 » (EXG-L4-07). */
  describe(): string;
}

type NotifyKind = 'info' | 'warning' | 'error';

export interface IControllerDeps {
  /** Dernier notebook ou editeur utilise, ou null s'il n'y en a aucun d'ouvert (EXG-L4-06). */
  getTarget(): IInsertTarget | null;
  copyToClipboard(text: string): Promise<void>;
  notify(kind: NotifyKind, message: string): void;
  getDoubleClickAction(): 'insert' | 'copy';
  /** Ouvre l'apercu d'une table ou vue (Alt + double-clic, EXG-L26-03). */
  openPreview?(nodeId: string): void;
  /** Insere dans une fenetre SQL de l'extension ; false s'il n'y en a aucune (EXG-L26-03). */
  insertInSql?(text: string): boolean;
  /** SELECT genere par le backend (lot 5). */
  buildSelect(
    connection: string,
    schema: string,
    object: string,
    columns: string[],
    limit: number | null
  ): Promise<string>;
}

const MAX_PREVIEW = 60;

function preview(text: string): string {
  return text.length > MAX_PREVIEW
    ? text.slice(0, MAX_PREVIEW - 1) + '…'
    : text;
}

/** Copie et insertion de noms depuis l'arbre (lot 4). */
export class ActionsController {
  constructor(
    private readonly _model: TreeModel,
    private readonly _deps: IControllerDeps
  ) {}

  /** Noeuds cibles : celui donne, sinon la selection courante (ordre de position). */
  private _targets(nodeId?: string): ITreeNode[] {
    if (nodeId) {
      const node = this._model.nodes.get(nodeId);
      return node ? [node] : [];
    }
    return this._model.selectedNodes();
  }

  /** Texte qu'une action produirait, ou null si elle ne s'applique pas. */
  textFor(action: NameAction, nodeId?: string): string | null {
    return textForNodes(action, this._targets(nodeId));
  }

  isEnabled(action: NameAction, nodeId?: string): boolean {
    return this.textFor(action, nodeId) !== null;
  }

  /**
   * Execute une action. `forceCopy` copie le texte d'insertion au lieu de l'insérer
   * (double-clic avec `doubleClickAction = copy`).
   */
  async run(
    action: NameAction,
    options: { nodeId?: string; forceCopy?: boolean } = {}
  ): Promise<boolean> {
    const text = this.textFor(action, options.nodeId);
    if (text === null) {
      return false;
    }
    const inserting = action === 'insert-name' && !options.forceCopy;
    await this._deliver(text, inserting, {
      copied: labels.notifyCopied,
      insertedIn: labels.notifyInsertedIn
    });
    return true;
  }

  /**
   * Insere `text` dans le dernier document utilise, ou le copie (copie demandee, ou repli sans
   * notebook ni editeur ouvert : EXG-L4-06) ; notifie toujours, en disant ou (EXG-L4-07).
   * `block` : un SELECT genere va dans une nouvelle cellule (EXG-L5-07), un nom au curseur.
   */
  private async _deliver(
    text: string,
    inserting: boolean,
    notices: { copied: string; insertedIn: string },
    block = false
  ): Promise<void> {
    if (inserting) {
      const target = this._deps.getTarget();
      if (target) {
        if (block) {
          target.insertBlock(text);
        } else {
          target.replaceSelection(text);
        }
        // `describe` apres l'insertion : la nouvelle cellule est devenue la cellule active.
        this._deps.notify(
          'info',
          `${notices.insertedIn} ${target.describe()} : ${preview(text)}`
        );
        return;
      }
      await this._deps.copyToClipboard(text);
      this._deps.notify(
        'warning',
        `${labels.notifyNoTarget} : ${preview(text)}`
      );
      return;
    }
    await this._deps.copyToClipboard(text);
    this._deps.notify('info', `${notices.copied} : ${preview(text)}`);
  }

  /**
   * Genere un SELECT (backend) puis l'insere ou le copie en appliquant le gabarit
   * le SQL brut (le gabarit `selectInsertTemplate` n'existe plus, D-124).
   */
  async generateSelect(
    nodeId: string,
    columns: string[],
    limit: number | null,
    mode: 'insert' | 'copy'
  ): Promise<boolean> {
    const node = this._model.nodes.get(nodeId);
    const { connection, schema, object } =
      node?.path ?? ({} as Partial<INodePath>);
    if (!node || !schema || !object || !connection) {
      return false;
    }
    let sql: string;
    try {
      sql = await this._deps.buildSelect(
        connection,
        schema,
        object,
        columns,
        limit
      );
    } catch (error) {
      this._deps.notify(
        'error',
        `${labels.selectFailed} : ${toApiError(error).message}`
      );
      return false;
    }
    await this._deliver(
      sql,
      mode === 'insert',
      {
        copied: labels.selectCopiedNotice,
        insertedIn: labels.selectInsertedIn
      },
      true
    );
    return true;
  }

  /**
   * Double-clic : insere (ou copie) le nom, comme pour un schema ou une colonne (EXG-L26-02).
   * Sur une table ou une vue, Alt ouvre l'apercu et Ctrl + Alt insere dans l'editeur SQL (EXG-L26-03).
   */
  async doubleClick(
    nodeId: string,
    mods: { alt?: boolean; ctrl?: boolean } = {}
  ): Promise<void> {
    const node = this._model.nodes.get(nodeId);
    if (node && mods.alt && (node.type === 'table' || node.type === 'view')) {
      if (mods.ctrl) {
        const text = this.textFor('insert-name', nodeId);
        if (text !== null && this._deps.insertInSql?.(text)) {
          this._deps.notify(
            'info',
            `${labels.notifyInsertedSql} : ${preview(text)}`
          );
        } else {
          this._deps.notify('warning', labels.notifyNoSql);
        }
        return;
      }
      if (this._deps.openPreview) {
        this._deps.openPreview(nodeId);
        return;
      }
    }
    const copy = this._deps.getDoubleClickAction() === 'copy';
    await this.run('insert-name', { nodeId, forceCopy: copy });
  }

  /**
   * Insere du code VerticaPy dans le notebook actif (lot 28) : une cellule de preparation seulement si elle
   * manque (import, connexion, `%load_ext`), puis la cellule de la requete ou du `vDataFrame`.
   */
  insertVerticaPy(nodeId: string, mode: VerticaPyMode, limit: number): boolean {
    const node = this._model.nodes.get(nodeId);
    const qualified = this.textFor('copy-qualified-name', nodeId);
    const connection = node?.path.connection;
    const target = this._deps.getTarget();
    if (!node || !connection || qualified === null) {
      return false;
    }
    if (!target?.codeAbove) {
      this._deps.notify('warning', labels.notifyNoNotebook);
      return false;
    }
    const plan = planVerticaPy(mode, {
      connection,
      qualified,
      above: target.codeAbove(),
      limit
    });
    if (plan.setup !== null) {
      target.insertBlock(plan.setup);
    }
    target.insertBlock(plan.body);
    this._deps.notify(
      'info',
      `${labels.notifyInsertedIn} ${target.describe()} : ${preview(plan.body)}`
    );
    return true;
  }

  /** Texte a deposer pour un glisser-deposer depuis `nodeId` (selection si elle le contient, EXG-L26-01). */
  dragText(nodeId: string): string | null {
    const selected = this._model.selectedIds.includes(nodeId)
      ? this._model.selectedNodes()
      : [];
    const nodes = selected.length > 0 ? selected : this._targets(nodeId);
    return textForNodes('insert-name', nodes);
  }
}

/** Copie dans le presse-papiers, avec repli pour les contextes non securises. */
export async function copyToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    // repli ci-dessous
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try {
    document.execCommand('copy');
  } finally {
    document.body.removeChild(area);
  }
}

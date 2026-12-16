import { RunController } from '../run-controller';
import {
  IApiError,
  IExplorerApi,
  IObjectInfo,
  IPreviewResult,
  IViewDefinition,
  toApiError
} from '../api';
import { quoteIdent } from '../quoting';
import { TableState } from '../table/state';

/** Plafond du nombre total de lignes affichees apres des « Lignes suivantes » (EXG-L6-13). */
export const MAX_DISPLAY_ROWS = 20000;

export type PreviewStatus = 'idle' | 'running' | 'done' | 'error' | 'cancelled';

export interface IPreviewTarget {
  connection: string;
  schema: string;
  object: string;
}

export interface IPreviewOptions {
  api: IExplorerApi;
  target: IPreviewTarget;
  getTimeoutSeconds(): number;
  getMaxRows(): number;
  /** Genere un identifiant d'execution (annulation avant la fin de la requete). */
  newId?: () => string;
}

function randomId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return (
    'pv' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  );
}

/** Valide le nombre de lignes saisi (1 a `max`, entier) ; renvoie null si valide. */
export function rowsError(text: string, max: number): string | null {
  const t = text.trim();
  if (!/^[1-9][0-9]*$/.test(t) || Number(t) > max) {
    return String(max);
  }
  return null;
}

/** Etat d'un onglet d'apercu : un seul resultat a la fois, une relance le remplace. */
export class PreviewController extends RunController {
  status: PreviewStatus = 'idle';
  result: IPreviewResult | null = null;
  /** Filtres et tri des colonnes sur les lignes en memoire (lot 11). */
  readonly table = new TableState();
  error: IApiError | null = null;
  rows = 100;
  /** Fiche de l'objet (EXG-L6-11) : null tant qu'elle n'est pas connue ou si indisponible. */
  info: IObjectInfo | null = null;
  estimatedRows: number | null = null;
  infoStatus: 'idle' | 'loading' | 'done' = 'idle';
  /** Code de la vue (D-137) : charge a la demande, par le bouton « Code » de la fiche. */
  definition: IViewDefinition | null = null;
  definitionStatus: 'idle' | 'loading' | 'done' | 'error' = 'idle';
  definitionOpen = false;
  /** Comptage des lignes, lance a l'ouverture de la fiche (D-93). */
  estimateStatus: 'idle' | 'loading' | 'done' | 'error' = 'idle';
  /** Lignes suivantes : chargement en cours, erreur du dernier paquet, fin des donnees. */
  loadingMore = false;
  moreError: IApiError | null = null;
  exhausted = false;
  private _disposed = false;

  constructor(private readonly _options: IPreviewOptions) {
    super();
  }

  get target(): IPreviewTarget {
    return this._options.target;
  }

  /** Charge type, date de creation et taille estimee ; jamais bloquant ni en erreur (EXG-L6-11). */
  async loadInfo(): Promise<void> {
    if (this.infoStatus !== 'idle') {
      return;
    }
    this.infoStatus = 'loading';
    this._emit();
    const { connection, schema, object } = this._options.target;
    const safe = async <T>(call: () => Promise<T>): Promise<T | null> => {
      try {
        return await call();
      } catch {
        return null;
      }
    };
    const info = await safe(() =>
      this._options.api.objectInfo(connection, schema, object)
    );
    if (this._disposed) {
      return;
    }
    this.info = info;
    this.infoStatus = 'done';
    this._emit();
    // Taille de la table : SELECT COUNT(*) lance automatiquement (D-93), sauf pour une vue.
    await this.estimate();
  }

  /** Affiche ou masque le code de la vue ; il n'est demande au serveur qu'a la premiere ouverture. */
  async toggleDefinition(): Promise<void> {
    this.definitionOpen = !this.definitionOpen;
    this._emit();
    const load = this._options.api.viewDefinition;
    if (
      !this.definitionOpen ||
      this.definitionStatus === 'loading' ||
      this.definitionStatus === 'done' ||
      !load
    ) {
      return;
    }
    this.definitionStatus = 'loading';
    this._emit();
    const { connection, schema, object } = this._options.target;
    try {
      const result = await load.call(
        this._options.api,
        connection,
        schema,
        object
      );
      if (this._disposed) {
        return;
      }
      this.definition = result;
      this.definitionStatus = 'done';
    } catch {
      if (this._disposed) {
        return;
      }
      this.definitionStatus = 'error';
    }
    this._emit();
  }

  /** DDL de la vue : `CREATE OR REPLACE VIEW schema.nom AS` suivi de la requete de la vue. */
  definitionText(): string {
    if (!this.definition) {
      return '';
    }
    const { schema, object } = this._options.target;
    const body = this.definition.definition.trim();
    if (/^create\s/i.test(body)) {
      return body;
    }
    return `CREATE OR REPLACE VIEW ${quoteIdent(schema)}.${quoteIdent(object)} AS\n${body}`;
  }

  /** Nombre de lignes de la table (SELECT COUNT(*), automatique, EXG-L6-11, D-93). */
  async estimate(onDemand = false): Promise<void> {
    if (this.estimateStatus === 'loading') {
      return;
    }
    // Une vue n'a pas de taille propre : compter l'exécute, donc seulement à la demande (D-120).
    if (this.info?.kind === 'view' && !onDemand) {
      return;
    }
    const { connection, schema, object } = this._options.target;
    this.estimateStatus = 'loading';
    this._emit();
    try {
      const rows = await this._options.api.estimateRows(
        connection,
        schema,
        object
      );
      if (this._disposed) {
        return;
      }
      this.estimatedRows = rows;
      this.estimateStatus = 'done';
    } catch {
      if (this._disposed) {
        return;
      }
      this.estimatedRows = null;
      this.estimateStatus = 'error';
    }
    this._emit();
  }

  /** Lance (ou relance) l'apercu ; le resultat precedent est remplace. */
  async run(rows: number = this.rows): Promise<void> {
    if (this.status === 'running') {
      return;
    }
    const seq = ++this._seq;
    void this.loadInfo();
    const id = (this._options.newId ?? randomId)();
    this.rows = rows;
    this.exhausted = false;
    this.moreError = null;
    this._currentId = id;
    this._cancelRequested = false;
    this.status = 'running';
    this.error = null;
    this._emit();
    const { connection, schema, object } = this._options.target;
    try {
      const result = await this._options.api.previewObject(
        connection,
        schema,
        object,
        {
          rows,
          timeoutSeconds: this._options.getTimeoutSeconds(),
          executionId: id
        }
      );
      if (seq !== this._seq) {
        return;
      }
      if (this._cancelRequested) {
        this.status = 'cancelled';
        this.result = null;
      } else {
        this.status = 'done';
        this.result = result;
        this.table.newResult();
        this.exhausted = result.rowCount < rows;
      }
    } catch (reason) {
      if (seq !== this._seq) {
        return;
      }
      const error = toApiError(reason);
      this.result = null;
      if (error.code === 'CANCELLED' || this._cancelRequested) {
        this.status = 'cancelled';
      } else {
        this.status = 'error';
        this.error = error;
      }
    }
    this._currentId = null;
    this._emit();
  }

  /** D'autres lignes peuvent etre demandees (EXG-L6-13). */
  get hasMore(): boolean {
    return (
      this.status === 'done' &&
      this.result !== null &&
      this.result.rowCount > 0 &&
      !this.exhausted &&
      !this.capped
    );
  }

  /** Le total affiche atteint le plafond d'affichage. */
  get capped(): boolean {
    return (this.result?.rowCount ?? 0) >= MAX_DISPLAY_ROWS;
  }

  /** Ajoute sous les lignes affichees le paquet suivant, de la taille du champ « Lignes ». */
  async loadMore(): Promise<void> {
    const current = this.result;
    if (!this.hasMore || this.loadingMore || current === null) {
      return;
    }
    const seq = this._seq;
    const id = (this._options.newId ?? randomId)();
    const offset = current.rows.length;
    const size = Math.min(this.rows, MAX_DISPLAY_ROWS - offset);
    this._currentId = id;
    this._cancelRequested = false;
    this.loadingMore = true;
    this.moreError = null;
    this._emit();
    const { connection, schema, object } = this._options.target;
    try {
      const next = await this._options.api.previewObject(
        connection,
        schema,
        object,
        {
          rows: size,
          offset,
          timeoutSeconds: this._options.getTimeoutSeconds(),
          executionId: id
        }
      );
      if (seq !== this._seq) {
        return;
      }
      if (!this._cancelRequested) {
        const rows = current.rows.concat(next.rows);
        this.result = {
          ...current,
          rows,
          rowCount: rows.length,
          truncatedCells: current.truncatedCells.concat(
            next.truncatedCells.map(
              ([r, c]) => [r + offset, c] as [number, number]
            )
          ),
          elapsedMs: current.elapsedMs + next.elapsedMs
        };
        this.exhausted = next.rowCount < size;
      }
    } catch (reason) {
      if (seq !== this._seq) {
        return;
      }
      const error = toApiError(reason);
      if (error.code !== 'CANCELLED' && !this._cancelRequested) {
        this.moreError = error;
      }
    }
    this.loadingMore = false;
    this._currentId = null;
    this._emit();
  }

  protected _cancelExecution(id: string): Promise<boolean> {
    return this._options.api.cancelExecution(id);
  }

  /** Une annulation vaut aussi pendant « Lignes suivantes » (EXG-L6-04). */
  protected _canCancel(): boolean {
    return this.status === 'running' || this.loadingMore;
  }

  dispose(): void {
    this._disposed = true;
    super.dispose();
  }
}

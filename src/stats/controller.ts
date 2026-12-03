import {
  IApiError,
  IExplorerApi,
  ISqlApi,
  IStatsResult,
  StatsMode,
  toApiError
} from '../api';
import { TableState } from '../table/state';

export type StatsStatus = 'idle' | 'running' | 'done' | 'error' | 'cancelled';

export interface IStatsTarget {
  connection: string;
  schema: string;
  object: string;
  /** Requete SQL dont on calcule les statistiques (lot 8) ; remplace schema/objet. */
  sql?: string;
  /** Libelle affiche a la place de `schema.objet` (lot 8). */
  label?: string;
}

export interface IStatsControllerOptions {
  api: IExplorerApi & Partial<ISqlApi>;
  target: IStatsTarget;
  getTimeoutSeconds(): number;
  getMaxSampleRows(): number;
  /**
   * Confirmation explicite du mode complet ; recoit la taille estimee de la table (ou null).
   * Renvoie false si l'utilisateur annule (aucun calcul n'est alors lance, EXG-L7-05).
   */
  /** La taille n'est estimee que si l'utilisateur la demande (P-15). */
  confirmFull(estimate: () => Promise<number | null>): Promise<boolean>;
  newId?: () => string;
}

function randomId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return (
    'st' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  );
}

/** Valide la taille d'echantillon saisie ; renvoie le plafond en cas d'erreur, sinon null. */
export function sampleError(text: string, max: number): string | null {
  const t = text.trim();
  if (!/^[1-9][0-9]*$/.test(t) || Number(t) > max) {
    return String(max);
  }
  return null;
}

/** Etat d'un onglet de statistiques : un seul resultat, une relance le remplace. */
export class StatsController {
  status: StatsStatus = 'idle';
  result: IStatsResult | null = null;
  /** Filtres et tri des colonnes sur les lignes en memoire (lot 11). */
  readonly table = new TableState();
  error: IApiError | null = null;
  mode: StatsMode = 'sample';
  sampleRows: number;
  version = 0;
  private _listeners = new Set<() => void>();
  private _currentId: string | null = null;
  private _cancelRequested = false;
  private _seq = 0;

  constructor(
    private readonly _options: IStatsControllerOptions,
    defaultSampleRows: number
  ) {
    this.sampleRows = defaultSampleRows;
  }

  get target(): IStatsTarget {
    return this._options.target;
  }

  subscribe = (listener: () => void): (() => void) => {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  };

  getVersion = (): number => this.version;

  private _emit(): void {
    this.version++;
    this._listeners.forEach(l => l());
  }

  /** Lance un calcul ; en mode complet, `confirm` doit deja etre acquis (voir requestFull). */
  async run(
    mode: StatsMode = this.mode,
    sampleRows: number = this.sampleRows
  ): Promise<void> {
    if (this.status === 'running') {
      return;
    }
    const seq = ++this._seq;
    const id = (this._options.newId ?? randomId)();
    this.mode = mode;
    this.sampleRows = sampleRows;
    this._currentId = id;
    this._cancelRequested = false;
    this.status = 'running';
    this.error = null;
    this._emit();
    const { connection, schema, object, sql } = this._options.target;
    const options = {
      mode,
      sampleRows: mode === 'sample' ? sampleRows : undefined,
      confirm: mode === 'full',
      timeoutSeconds: this._options.getTimeoutSeconds(),
      executionId: id
    };
    try {
      const api = this._options.api;
      const result =
        sql !== undefined && api.computeSqlStats
          ? await api.computeSqlStats(connection, sql, options)
          : await api.computeStats(connection, schema, object, options);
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

  /**
   * Passage au mode complet : affiche d'abord la confirmation (avec la taille estimee si
   * disponible). Annuler la confirmation ne lance aucun calcul (EXG-L7-05).
   */
  async requestFull(): Promise<boolean> {
    if (this.status === 'running') {
      return false;
    }
    const { connection, schema, object, sql } = this._options.target;
    // Une requete SQL n'a pas de taille estimee sans la parcourir (lot 8).
    const estimate = async (): Promise<number | null> => {
      if (sql !== undefined) {
        return null;
      }
      try {
        return await this._options.api.estimateRows(connection, schema, object);
      } catch {
        return null;
      }
    };
    if (!(await this._options.confirmFull(estimate))) {
      return false;
    }
    await this.run('full');
    return true;
  }

  /** Annule le calcul en cours (EXG-L7-06) ; retente brievement tant que le serveur l'ignore. */
  async cancel(): Promise<void> {
    const id = this._currentId;
    if (this.status !== 'running' || id === null) {
      return;
    }
    this._cancelRequested = true;
    for (let attempt = 0; attempt < 10; attempt++) {
      let cancelled = false;
      try {
        cancelled = await this._options.api.cancelExecution(id);
      } catch {
        return;
      }
      if (cancelled || this._currentId !== id) {
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 300));
    }
  }

  dispose(): void {
    this._seq++;
    this._listeners.clear();
  }
}

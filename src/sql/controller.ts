import { RunController } from '../run-controller';
import {
  IApiError,
  IExplorerApi,
  ISqlApi,
  ISqlResult,
  toApiError
} from '../api';
import { StatsController } from '../stats/controller';
import { isWriteStatement } from './split';
import { TableState } from '../table/state';

export type SqlStatus = 'idle' | 'running' | 'done' | 'error' | 'cancelled';
export type SqlView = 'result' | 'stats';

export interface ISqlControllerOptions {
  api: IExplorerApi & ISqlApi;
  getConnection(): string;
  getTimeoutSeconds(): number;
  getMaxRows(): number;
  /** Confirmation d'une modification (EXG-L8-11) ; false = rien n'est execute. */
  confirmWrite(
    sql: string,
    connection: string,
    /** Execution en masse : une seule confirmation pour `writes` modifications sur `total` requetes. */
    batch?: { writes: number; total: number }
  ): Promise<boolean>;
  /** Fabrique le controleur de statistiques d'une requete de lecture (EXG-L8-10). */
  createStats(connection: string, sql: string): StatsController;
  /** Authentification interactive (lot 14) ; `write` = session d'ecriture ; vrai = reessayer. */
  authenticate?: (connection: string, write: boolean) => Promise<boolean>;
  newId?: () => string;
}

function randomId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return (
    'sq' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  );
}

/** Etat d'un onglet SQL : un resultat a la fois, des statistiques liees a la derniere lecture. */
export class SqlController extends RunController {
  status: SqlStatus = 'idle';
  result: ISqlResult | null = null;
  /** Requete lancee, dont `result` est le resultat (EXG-L11-09). */
  lastSql: string | null = null;
  /** Filtres et tri des colonnes sur les lignes en memoire (lot 11). */
  readonly table = new TableState();
  error: IApiError | null = null;
  rows = 1000;
  view: SqlView = 'result';
  /** Requete de lecture a l'origine du resultat, et statistiques associees (EXG-L8-10). */
  statsSql: string | null = null;
  stats: StatsController | null = null;
  /** Execution en masse (E-02, D-108) : requete en cours, puis bilan quand elle est finie. */
  batch: { index: number; total: number } | null = null;
  batchSummary: {
    done: number;
    total: number;
    stoppedAt: number | null;
  } | null = null;
  private _batchHasRead = false;
  private _keepRead = false;

  constructor(private readonly _options: ISqlControllerOptions) {
    super();
  }

  /** Statistiques possibles : seule une lecture executee avec succes les autorise. */
  get canStats(): boolean {
    return this.stats !== null;
  }

  setView(view: SqlView): void {
    if (view === 'stats' && this.stats === null) {
      return;
    }
    this.view = view;
    if (view === 'stats' && this.stats && this.stats.status === 'idle') {
      void this.stats.run('sample', this.stats.sampleRows);
    }
    this._emit();
  }

  /**
   * Execute plusieurs requetes l'une apres l'autre (E-02, D-108) : arret a la **premiere erreur**
   * (ou si l'execution est annulee) ; le resultat affiche est celui du **dernier SELECT**, sinon celui de
   * la derniere requete. Si l'une des requetes modifie la base, **une seule confirmation** est demandee
   * avant de commencer, puis plus aucune en cours de route (D-110).
   */
  async runMany(
    items: { sql: string; offset: number }[],
    rows: number = this.rows,
    onStart?: (item: { sql: string; offset: number }, index: number) => void
  ): Promise<void> {
    if (this.status === 'running' || items.length === 0) {
      return;
    }
    this.batchSummary = null;
    const connection = this._options.getConnection();
    const writes = items.filter(i => isWriteStatement(i.sql));
    let confirmed = false;
    if (writes.length > 0 && connection) {
      const accepted = await this._options.confirmWrite(
        writes.map(w => w.sql).join(';\n'),
        connection,
        { writes: writes.length, total: items.length }
      );
      if (!accepted) {
        this.batchSummary = { done: 0, total: items.length, stoppedAt: 0 };
        this._emit();
        return;
      }
      confirmed = true;
    }
    this._batchHasRead = false;
    this._keepRead = true;
    let done = 0;
    let stoppedAt: number | null = null;
    try {
      for (let i = 0; i < items.length; i++) {
        this.batch = { index: i + 1, total: items.length };
        onStart?.(items[i], i);
        await this.run(items[i].sql, rows, confirmed);
        if (this.status !== 'done') {
          stoppedAt = i + 1;
          break;
        }
        done += 1;
      }
    } finally {
      this._keepRead = false;
      this.batch = null;
      this.batchSummary = { done, total: items.length, stoppedAt };
      this._emit();
    }
  }

  /** Execute `sql` ; une modification demande d'abord la confirmation (EXG-L8-11). */
  async run(
    sql: string,
    rows: number = this.rows,
    preConfirmed = false
  ): Promise<void> {
    if (this.status === 'running' || sql.trim() === '') {
      return;
    }
    const connection = this._options.getConnection();
    if (!connection) {
      return;
    }
    this.rows = rows;
    if (!this._keepRead) {
      this.batchSummary = null;
    }
    const seq = ++this._seq;
    this._cancelRequested = false;
    this.status = 'running';
    this.error = null;
    this._emit();
    let confirmed = preConfirmed;
    let authTried = false;
    for (;;) {
      const id = (this._options.newId ?? randomId)();
      this._currentId = id;
      try {
        const result = await this._options.api.runSql(connection, sql, {
          rows,
          timeoutSeconds: this._options.getTimeoutSeconds(),
          executionId: id,
          confirmWrite: confirmed
        });
        if (seq !== this._seq) {
          return;
        }
        if (this._cancelRequested) {
          this.status = 'cancelled';
          this.result = null;
        } else {
          this.status = 'done';
          const skip =
            this._keepRead && this._batchHasRead && result.kind !== 'read';
          if (!skip) {
            this.result = result;
            this.lastSql = sql;
            this.table.newResult();
            this.view = 'result';
            this._replaceStats(connection, sql, result);
          }
          if (this._keepRead && result.kind === 'read') {
            this._batchHasRead = true;
          }
        }
      } catch (reason) {
        if (seq !== this._seq) {
          return;
        }
        const error = toApiError(reason);
        if (error.code === 'CONFIRMATION_REQUIRED' && !confirmed) {
          const accepted = await this._options.confirmWrite(sql, connection);
          if (seq !== this._seq) {
            return;
          }
          if (accepted) {
            confirmed = true;
            continue;
          }
          this.status = this.result ? 'done' : 'idle';
          this._currentId = null;
          this._emit();
          return;
        }
        if (
          error.code === 'AUTH_FAILED' &&
          !authTried &&
          this._options.authenticate
        ) {
          authTried = true;
          this.status = 'idle';
          this._emit();
          const ok = await this._options.authenticate(connection, confirmed);
          if (seq !== this._seq) {
            return;
          }
          this.status = 'running';
          this._emit();
          if (ok) {
            continue;
          }
        }
        this.result = null;
        if (error.code === 'CANCELLED' || this._cancelRequested) {
          this.status = 'cancelled';
        } else {
          this.status = 'error';
          this.error = error;
        }
      }
      break;
    }
    this._currentId = null;
    this._emit();
  }

  private _replaceStats(
    connection: string,
    sql: string,
    result: ISqlResult
  ): void {
    this.stats?.dispose();
    if (result.kind === 'read' && /^[\s(]*(select|with)\b/i.test(sql)) {
      this.statsSql = sql;
      this.stats = this._options.createStats(connection, sql);
    } else {
      this.statsSql = null;
      this.stats = null;
    }
  }

  protected _cancelExecution(id: string): Promise<boolean> {
    return this._options.api.cancelExecution(id);
  }

  dispose(): void {
    this.stats?.dispose();
    super.dispose();
  }
}

import {
  IApiError,
  IExplorerApi,
  ISqlApi,
  ISqlResult,
  toApiError
} from '../api';
import { StatsController } from '../stats/controller';
import { TableState } from '../table/state';

export type SqlStatus = 'idle' | 'running' | 'done' | 'error' | 'cancelled';
export type SqlView = 'result' | 'stats';

export interface ISqlControllerOptions {
  api: IExplorerApi & ISqlApi;
  getConnection(): string;
  getTimeoutSeconds(): number;
  getMaxRows(): number;
  /** Confirmation d'une modification (EXG-L8-11) ; false = rien n'est execute. */
  confirmWrite(sql: string, connection: string): Promise<boolean>;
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
export class SqlController {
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
  version = 0;
  private _listeners = new Set<() => void>();
  private _currentId: string | null = null;
  private _cancelRequested = false;
  private _seq = 0;

  constructor(private readonly _options: ISqlControllerOptions) {}

  subscribe = (listener: () => void): (() => void) => {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  };

  getVersion = (): number => this.version;

  private _emit(): void {
    this.version++;
    this._listeners.forEach(l => l());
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

  /** Execute `sql` ; une modification demande d'abord la confirmation (EXG-L8-11). */
  async run(sql: string, rows: number = this.rows): Promise<void> {
    if (this.status === 'running' || sql.trim() === '') {
      return;
    }
    const connection = this._options.getConnection();
    if (!connection) {
      return;
    }
    this.rows = rows;
    const seq = ++this._seq;
    this._cancelRequested = false;
    this.status = 'running';
    this.error = null;
    this._emit();
    let confirmed = false;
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
          this.result = result;
          this.lastSql = sql;
          this.table.newResult();
          this.view = 'result';
          this._replaceStats(connection, sql, result);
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

  /** Annule l'execution en cours ; retente brievement tant que le serveur l'ignore. */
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
    this.stats?.dispose();
    this._listeners.clear();
  }
}

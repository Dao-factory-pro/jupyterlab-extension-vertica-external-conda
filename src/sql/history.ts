/** Historique des requetes SQL (EXG-L9-05, EXG-L9-06) : texte et heure seulement, jamais de resultats. */

export const MAX_HISTORY = 100;
/** Une requete plus longue ne peut de toute facon pas etre executee (backend, MAX_SQL_LENGTH). */
export const MAX_HISTORY_SQL_LENGTH = 100_000;

export interface IHistoryEntry {
  sql: string;
  /** Heure d'ajout, en millisecondes. */
  at: number;
}

/** Persistance de l'historique (IStateDB dans JupyterLab). */
export interface IHistoryStorage {
  load(): Promise<unknown>;
  save(entries: IHistoryEntry[]): Promise<void>;
}

function isEntry(value: unknown): value is IHistoryEntry {
  const v = value as Partial<IHistoryEntry> | null;
  return (
    !!v &&
    typeof v.sql === 'string' &&
    v.sql.trim() !== '' &&
    v.sql.length <= MAX_HISTORY_SQL_LENGTH &&
    typeof v.at === 'number' &&
    Number.isFinite(v.at)
  );
}

/** Historique partage entre les onglets SQL ; la plus recente en premier. */
export class SqlHistory {
  entries: IHistoryEntry[] = [];
  version = 0;
  private _listeners = new Set<() => void>();

  constructor(
    private readonly _storage: IHistoryStorage | null = null,
    private readonly _now: () => number = Date.now
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  };

  getVersion = (): number => this.version;

  private _emit(): void {
    this.version++;
    this._listeners.forEach(l => l());
  }

  /** Relit l'historique enregistre ; un contenu invalide est ignore (jamais d'erreur). */
  async load(): Promise<void> {
    if (!this._storage) {
      return;
    }
    try {
      const raw = await this._storage.load();
      if (Array.isArray(raw)) {
        this.entries = raw.filter(isEntry).slice(0, MAX_HISTORY);
        this._emit();
      }
    } catch {
      // l'historique est un confort : on repart d'une liste vide
    }
  }

  private _persist(): void {
    this._emit();
    if (this._storage) {
      void this._storage.save(this.entries).catch(() => undefined);
    }
  }

  /** Ajoute une requete executee ; renvoie false si elle est refusee (vide, trop longue). */
  add(sql: string): boolean {
    return this.addMany([sql]) > 0;
  }

  /**
   * Ajoute plusieurs requetes dans l'ordre donne (la derniere est la plus recente) ; renvoie le
   * nombre ajoute. Deux textes identiques consecutifs n'en font qu'un.
   */
  addMany(statements: string[]): number {
    let added = 0;
    for (const raw of statements) {
      const sql = raw.trim();
      if (sql === '' || sql.length > MAX_HISTORY_SQL_LENGTH) {
        continue;
      }
      if (this.entries[0]?.sql === sql) {
        this.entries[0] = { sql, at: this._now() };
      } else {
        this.entries.unshift({ sql, at: this._now() });
        added++;
      }
    }
    this.entries = this.entries.slice(0, MAX_HISTORY);
    if (statements.length > 0) {
      this._persist();
    }
    return added;
  }

  /** Garde le texte de l'editeur avant qu'il soit remplace (EXG-L9-06) ; sans effet s'il y est deja. */
  keepDraft(text: string): void {
    const sql = text.trim();
    if (sql !== '' && !this.entries.some(e => e.sql === sql)) {
      this.add(sql);
    }
  }

  /** Entrees dont le texte contient `query` (sous-chaine, insensible a la casse). */
  search(query: string): IHistoryEntry[] {
    const q = query.trim().toLowerCase();
    return q === ''
      ? this.entries
      : this.entries.filter(e => e.sql.toLowerCase().includes(q));
  }

  clear(): void {
    this.entries = [];
    this._persist();
  }
}

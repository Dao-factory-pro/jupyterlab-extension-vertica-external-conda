import { URLExt } from '@jupyterlab/coreutils';
import { ServerConnection } from '@jupyterlab/services';

import { getLanguage, labels } from './labels';
import { ExecutionState, runLong } from './long-run';
import { isSameOrigin } from './network-guard';

/** Erreur renvoyee par le backend (docs/01-architecture.md). */
/** Droit de l'utilisateur sur un schema : ecriture (CREATE), lecture (USAGE seul) ou aucun (E-06, D-115). */
export type SchemaAccess = 'write' | 'read' | 'none';

export interface ISchemaInfo {
  name: string;
  /** Absent : droits inconnus (ancien serveur). */
  access?: SchemaAccess;
}

export interface IApiError {
  code: string;
  message: string;
  detail: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly error: IApiError
  ) {
    super(error.message);
  }
}

/** Plafonds appliqués par le serveur (variables VEXP_*), annoncés au navigateur (lot 29). */
export interface IServerLimits {
  previewMaxRows: number;
  sqlMaxRows: number;
  statsMaxSampleRows: number;
  loadMaxBytes: number;
}

export interface IHealth {
  status: string;
  version: string;
  limits?: IServerLimits;
}

export type ObjectKind = 'table' | 'view';

export interface IObjectItem {
  name: string;
  kind: ObjectKind;
  comment: string | null;
}

export interface IObjectsPage {
  items: IObjectItem[];
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface IColumn {
  name: string;
  type: string;
  nullable: boolean;
  position: number;
}

export interface IPreviewColumn {
  name: string;
  type: string;
}

/** Valeur serialisee (RT-12) : null, nombre, booleen ou chaine. */
export type PreviewValue = string | number | boolean | null;

export interface IPreviewResult {
  executionId: string;
  columns: IPreviewColumn[];
  rows: PreviewValue[][];
  rowCount: number;
  limit: number;
  /** Decalage du paquet (lignes deja affichees avant lui). */
  offset?: number;
  /** Paires [ligne, colonne] dont la valeur a ete tronquee par le serveur. */
  truncatedCells: [number, number][];
  elapsedMs: number;
}

/** Resultat de `POST /sql/run` (lot 8) : meme forme que l'apercu, plus le type d'instruction. */
export interface ISqlResult extends IPreviewResult {
  kind: 'read' | 'write';
  truncated: boolean;
  /** « n ligne(s) affectee(s). » ou « Instruction executee. » pour une modification. */
  message: string | null;
}

export interface ISqlRunOptions {
  rows: number;
  timeoutSeconds?: number;
  executionId: string;
  /** Confirmation explicite d'une modification (EXG-L8-05). */
  confirmWrite?: boolean;
}

/** Contrat REST de l'editeur SQL (lot 8), separe de celui de l'arbre. */
export interface ISqlApi {
  runSql(
    connection: string,
    sql: string,
    options: ISqlRunOptions
  ): Promise<ISqlResult>;
  /** Statistiques du resultat d'une lecture (table derivee) ; annulables. */
  computeSqlStats(
    connection: string,
    sql: string,
    options: IStatsOptions
  ): Promise<IStatsResult>;
}

/** Contrat REST du chargement d'un fichier local (lot 31). */
export interface ILoadColumn {
  name: string;
  type: string;
}

export interface ILoadAnalysis {
  format: 'csv';
  compression: 'GZIP' | 'BZIP' | 'ZSTD' | null;
  sizeBytes: number;
  maxBytes: number;
  delimiter: string | null;
  quote: string | null;
  header: boolean | null;
  recordTerminator: string | null;
  columns: ILoadColumn[];
  rows: string[][];
  sampledRows: number;
  sampleComplete: boolean;
  /** Codes d'avertissement (`ragged`, `bom`, `empty_column:<colonne>`…). */
  warnings: string[];
}

export interface ILoadOptions {
  delimiter?: string;
  quote?: string;
  header?: boolean;
  null?: string;
}

/** Corps d'un chargement : chemin relatif a la racine de Jupyter et options du COPY. */
export interface ILoadRequest extends ILoadOptions {
  connection: string;
  path: string;
  mode: 'create' | 'append';
  schema: string;
  table: string;
  columns: { name: string; type?: string }[];
  recordTerminator?: string;
  rejectMax: number;
}

export interface ILoadPlan {
  createSql: string | null;
  copySql: string;
  sizeBytes: number;
}

export interface ILoadResult {
  executionId: string;
  loaded: number;
  rejected: number;
  created: boolean;
  schema: string;
  table: string;
  sizeBytes: number;
  elapsedMs: number;
}

export interface ILoadApi {
  loadAnalyze(path: string, options: ILoadOptions): Promise<ILoadAnalysis>;
  /** SQL qui serait execute (`dryRun`), sans rien lancer ni confirmer. */
  loadPlan(request: ILoadRequest): Promise<ILoadPlan>;
  /** Charge le fichier ; la confirmation d'ecriture est donnee, annulable par `cancelExecution`. */
  loadFile(request: ILoadRequest, executionId: string): Promise<ILoadResult>;
  cancelExecution(executionId: string): Promise<boolean>;
}

/** Statistiques d'une colonne (lot 7) ; les cles non applicables a la famille sont absentes. */
export interface IStatsColumn {
  name: string;
  type: string;
  family: 'numeric' | 'text' | 'datetime' | 'boolean' | 'other';
  nonNull: number;
  nulls: number;
  nullRate: number | null;
  distinct: number | null;
  min?: string | null;
  max?: string | null;
  avg?: string | null;
  stddev?: string | null;
  minLength?: number | null;
  maxLength?: number | null;
  trues?: number | null;
  falses?: number | null;
}

export type StatsMode = 'sample' | 'full';

export interface IStatsResult {
  executionId: string;
  mode: StatsMode;
  /** « limit » (premieres lignes) ou « full ». */
  method: string;
  /** Lignes effectivement lues. */
  sampleRows: number;
  requestedSampleRows: number | null;
  exact: boolean;
  queries: number;
  elapsedMs: number;
  columns: IStatsColumn[];
}

export interface IStatsOptions {
  mode: StatsMode;
  sampleRows?: number;
  confirm?: boolean;
  timeoutSeconds?: number;
  executionId: string;
}

export interface ISearchItem {
  schema: string;
  name: string;
  kind: ObjectKind;
}

/** Fiche d'un objet : type, table temporaire, date de creation (EXG-L2-11). */
/** Requete qui definit une vue ; `truncated` si le texte a ete coupe par le serveur. */
export interface IViewDefinition {
  definition: string;
  truncated: boolean;
}

export interface IObjectInfo {
  kind: ObjectKind;
  temporary: boolean;
  createdAt: string | null;
}

export interface IColumnSearchItem {
  schema: string;
  object: string;
  kind: ObjectKind;
  column: string;
  type: string;
  position: number;
}

/** Etat de l'authentification d'une connexion, sans aucun secret (lot 14). */
export interface IAuthInfo {
  login: string | null;
  method: 'kerberos' | 'password' | 'none' | 'oauth' | 'unknown' | null;
  kerberos: {
    available: boolean;
    reason: KerberosReason | null;
    realm: string | null;
    ticket: boolean | null;
    /** Etat du ticket (valeurs communes aux extensions, docs/kerberos-commun.md). */
    state: TicketState | null;
    expiresInS: number | null;
    renewalFailed: boolean;
  };
  encrypted: boolean;
}

/** Pourquoi Kerberos est inutilisable sur le serveur Jupyter. */
export type KerberosReason = 'no_config' | 'no_library';

/** `ok`, `expiring` (moins de 30 min) ou `absent` ; `null` quand on ne peut rien dire. */
export type TicketState = 'ok' | 'expiring' | 'absent';

/** Etat du ticket Kerberos d'une connexion, sans secret (lot 22). */
export interface IKerberosTicket {
  available: boolean;
  reason: KerberosReason | null;
  state: TicketState | null;
  principal: string | null;
  expiresInS: number | null;
  renewalFailed: boolean;
}

/** Etat du cache du catalogue d'une connexion (P-12). */
export interface ICatalogStatus {
  status: 'absent' | 'loading' | 'objects' | 'ready' | 'error';
  loadedAt: number | null;
  expiresAt: number | null;
  counts: { schemas: number; objects: number; columns: number } | null;
  /** Memoire estimee du cache en octets ; seulement si demandee (lot 19). */
  sizeBytes?: number | null;
  /** Schemas dont les colonnes sont dans le cache, tries (lot 21, D-92). */
  columnsSchemas?: string[];
}

/** Contrat REST utilise par l'arbre ; remplacable par une API simulee dans les tests. */
export interface IExplorerApi {
  /** Vide le cache serveur du catalogue de la connexion et le relit (P-12, bouton ⟳). */
  refreshCatalog(connection: string): Promise<ICatalogStatus>;
  /** Vide et relit le catalogue d'un seul schema (P-12). */
  refreshSchemaCatalog(
    connection: string,
    schema: string
  ): Promise<ICatalogStatus>;
  /** Etat du cache du catalogue, sans rien charger ; `withSize` ajoute la taille estimee. */
  getCatalogStatus(
    connection: string,
    withSize?: boolean
  ): Promise<ICatalogStatus>;
  listConnections(): Promise<string[]>;
  listSchemas(
    connection: string,
    includeSystem: boolean
  ): Promise<ISchemaInfo[]>;
  listObjects(
    connection: string,
    schema: string,
    options: {
      offset: number;
      limit: number;
      kind?: ObjectKind | 'all';
      q?: string;
    }
  ): Promise<IObjectsPage>;
  listColumns(
    connection: string,
    schema: string,
    name: string
  ): Promise<IColumn[]>;
  search(
    connection: string,
    q: string,
    limit: number,
    includeSystem: boolean
  ): Promise<ISearchItem[]>;
  /** Colonnes dont le nom contient `q` ; `schema` restreint a un schema (EXG-L2-09). */
  searchColumns(
    connection: string,
    q: string,
    limit: number,
    schema: string | null,
    includeSystem: boolean
  ): Promise<IColumnSearchItem[]>;
  closeConnection(connection: string): Promise<void>;
  /** Etat d'authentification d'une connexion (sonde, Kerberos) ; `login` facultatif. */
  getAuthInfo(connection: string, login?: string): Promise<IAuthInfo>;
  /** Etat du ticket Kerberos (leger : ni sonde ni connexion) ; renouvelle un ticket proche de son terme (lot 22). */
  getKerberosTicket(
    connection: string,
    login?: string
  ): Promise<IKerberosTicket>;
  /** Authentifie la connexion ; le mot de passe n'est ni conserve ni renvoye. */
  authenticate(
    connection: string,
    login: string,
    password: string,
    write: boolean
  ): Promise<{ method: string }>;
  objectInfo(
    connection: string,
    schema: string,
    object: string
  ): Promise<IObjectInfo>;
  /** Requete qui definit une vue (v_catalog.views), pour le bouton « Code » de l'apercu (D-137). */
  viewDefinition?(
    connection: string,
    schema: string,
    object: string
  ): Promise<IViewDefinition>;
  /** Apercu des premieres lignes (lot 6) ; `executionId` permet l'annulation. */
  previewObject(
    connection: string,
    schema: string,
    object: string,
    options: {
      rows: number;
      /** Lignes deja affichees : le paquet demande commence apres (EXG-L6-13). */
      offset?: number;
      timeoutSeconds?: number;
      executionId: string;
    }
  ): Promise<IPreviewResult>;
  /** Annule une execution en cours ; false si elle est inconnue ou terminee. */
  cancelExecution(executionId: string): Promise<boolean>;
  /** Statistiques par colonne (lot 7) ; annulables via `cancelExecution`. */
  computeStats(
    connection: string,
    schema: string,
    object: string,
    options: IStatsOptions
  ): Promise<IStatsResult>;
  /** Taille estimee de la table sans la parcourir ; null si indisponible. */
  estimateRows(
    connection: string,
    schema: string,
    object: string
  ): Promise<number | null>;
  /** SELECT genere par le backend ; `limit` null = sans limite (lot 5). */
  buildSelect(
    connection: string,
    schema: string,
    object: string,
    columns: string[],
    limit: number | null
  ): Promise<string>;
}

/** Normalise toute erreur en IApiError affichable. */
export function toApiError(error: unknown): IApiError {
  if (error instanceof ApiError) {
    return error.error;
  }
  const message = error instanceof Error ? error.message : String(error);
  return { code: 'INTERNAL', message, detail: '' };
}

/**
 * Appelle l'API REST de l'extension (prefixe /vertica-explorer/api).
 */
export async function requestAPI<T>(
  endPoint = '',
  init: RequestInit = {},
  settings: ServerConnection.ISettings = ServerConnection.makeSettings()
): Promise<T> {
  const url = URLExt.join(
    settings.baseUrl,
    'vertica-explorer',
    'api',
    endPoint
  );
  // D-72 : l'extension ne parle qu'à son serveur (même origine que la page), jamais à Internet.
  if (!isSameOrigin(url)) {
    let host = url;
    try {
      host = new URL(url).host;
    } catch {
      // l'URL brute sert de détail
    }
    throw new ApiError(0, {
      code: 'NETWORK_BLOCKED',
      message: labels.networkBlocked,
      detail: host
    });
  }
  let response: Response;
  try {
    const headers = new Headers(init.headers);
    headers.set('X-Vexp-Language', getLanguage());
    response = await ServerConnection.makeRequest(
      url,
      { ...init, headers },
      settings
    );
  } catch (error) {
    throw new ServerConnection.NetworkError(error as TypeError);
  }
  const text = await response.text();
  let data: unknown = text;
  if (text.length > 0) {
    try {
      data = JSON.parse(text);
    } catch {
      // corps non JSON : on le garde tel quel
    }
  }
  if (!response.ok) {
    const err =
      data && typeof data === 'object' && 'code' in data
        ? (data as IApiError)
        : { code: 'INTERNAL', message: response.statusText, detail: text };
    throw new ApiError(response.status, err);
  }
  return data as T;
}

export function getHealth(): Promise<IHealth> {
  return requestAPI<IHealth>('health');
}

const enc = encodeURIComponent;

function query(params: Record<string, string | number | boolean>): string {
  const parts = Object.entries(params).map(
    ([k, v]) => `${enc(k)}=${enc(String(v))}`
  );
  return parts.length ? `?${parts.join('&')}` : '';
}

/**
 * Execution longue (apercu, statistiques, SQL) : le POST rend aussitot, puis le resultat est lu
 * par de courtes requetes (lot 18, D-87). `body.executionId` est obligatoire.
 */
function requestLong<T>(
  endPoint: string,
  body: Record<string, unknown>
): Promise<T> {
  const id = String(body.executionId);
  return runLong<T>({
    start: () =>
      requestAPI(endPoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, async: true })
      }),
    poll: () => requestAPI<ExecutionState<T>>(`executions/${enc(id)}`),
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    // L'erreur de l'execution garde le meme code que dans la reponse synchrone d'avant.
    toError: error => new ApiError(200, error),
    isNetworkError: error => error instanceof ServerConnection.NetworkError
  });
}

/** Implementation HTTP de IExplorerApi. */
export class HttpExplorerApi implements IExplorerApi, ISqlApi, ILoadApi {
  async listConnections(): Promise<string[]> {
    const r = await requestAPI<{ connections: string[] }>('connections');
    return r.connections;
  }

  async listSchemas(
    connection: string,
    includeSystem: boolean
  ): Promise<ISchemaInfo[]> {
    const r = await requestAPI<{ schemas: ISchemaInfo[] }>(
      'schemas' + query({ connection, includeSystem })
    );
    return r.schemas;
  }

  listObjects(
    connection: string,
    schema: string,
    options: {
      offset: number;
      limit: number;
      kind?: ObjectKind | 'all';
      q?: string;
    }
  ): Promise<IObjectsPage> {
    return requestAPI<IObjectsPage>(
      `schemas/${enc(schema)}/objects` +
        query({
          connection,
          kind: options.kind ?? 'all',
          q: options.q ?? '',
          offset: options.offset,
          limit: options.limit
        })
    );
  }

  async listColumns(
    connection: string,
    schema: string,
    name: string
  ): Promise<IColumn[]> {
    const r = await requestAPI<{ columns: IColumn[] }>(
      `schemas/${enc(schema)}/objects/${enc(name)}/columns` +
        query({ connection })
    );
    return r.columns;
  }

  async search(
    connection: string,
    q: string,
    limit: number,
    includeSystem: boolean
  ): Promise<ISearchItem[]> {
    const r = await requestAPI<{ items: ISearchItem[] }>(
      'search' + query({ connection, q, limit, includeSystem })
    );
    return r.items;
  }

  async searchColumns(
    connection: string,
    q: string,
    limit: number,
    schema: string | null,
    includeSystem: boolean
  ): Promise<IColumnSearchItem[]> {
    const r = await requestAPI<{ items: IColumnSearchItem[] }>(
      'columns/search' +
        query({
          connection,
          q,
          limit,
          includeSystem,
          ...(schema ? { schema } : {})
        })
    );
    return r.items;
  }

  runSql(
    connection: string,
    sql: string,
    options: ISqlRunOptions
  ): Promise<ISqlResult> {
    return requestLong<ISqlResult>('sql/run', {
      connection,
      sql,
      rows: options.rows,
      timeoutSeconds: options.timeoutSeconds,
      executionId: options.executionId,
      confirmWrite: options.confirmWrite ?? false
    });
  }

  computeSqlStats(
    connection: string,
    sql: string,
    options: IStatsOptions
  ): Promise<IStatsResult> {
    return requestLong<IStatsResult>('sql/stats', {
      connection,
      sql,
      mode: options.mode,
      sampleRows: options.sampleRows,
      confirm: options.confirm ?? false,
      timeoutSeconds: options.timeoutSeconds,
      executionId: options.executionId
    });
  }

  async objectInfo(
    connection: string,
    schema: string,
    object: string
  ): Promise<IObjectInfo> {
    return requestAPI<IObjectInfo>(
      'objects/info' + query({ connection, schema, object })
    );
  }

  async viewDefinition(
    connection: string,
    schema: string,
    object: string
  ): Promise<IViewDefinition> {
    return requestAPI<IViewDefinition>(
      'objects/definition' + query({ connection, schema, object })
    );
  }

  async getAuthInfo(connection: string, login?: string): Promise<IAuthInfo> {
    return requestAPI<IAuthInfo>(
      `connections/${enc(connection)}/auth-info` +
        (login ? query({ login }) : '')
    );
  }

  async getKerberosTicket(
    connection: string,
    login?: string
  ): Promise<IKerberosTicket> {
    return requestAPI<IKerberosTicket>(
      `connections/${enc(connection)}/kerberos-ticket` +
        (login ? query({ login }) : '')
    );
  }

  async authenticate(
    connection: string,
    login: string,
    password: string,
    write: boolean
  ): Promise<{ method: string }> {
    return requestAPI<{ method: string }>(
      `connections/${enc(connection)}/authenticate`,
      {
        method: 'POST',
        body: JSON.stringify({ login, password, write })
      }
    );
  }

  async refreshSchemaCatalog(
    connection: string,
    schema: string
  ): Promise<ICatalogStatus> {
    return requestAPI<ICatalogStatus>(
      `connections/${enc(connection)}/schemas/${enc(schema)}/catalog/refresh`,
      { method: 'POST', body: '' }
    );
  }

  async getCatalogStatus(
    connection: string,
    withSize = false
  ): Promise<ICatalogStatus> {
    return requestAPI<ICatalogStatus>(
      `connections/${enc(connection)}/catalog` +
        (withSize ? query({ size: true }) : '')
    );
  }

  async refreshCatalog(connection: string): Promise<ICatalogStatus> {
    return requestAPI<ICatalogStatus>(
      `connections/${enc(connection)}/catalog/refresh`,
      { method: 'POST', body: '' }
    );
  }

  async closeConnection(connection: string): Promise<void> {
    await requestAPI(`connections/${enc(connection)}/close`, {
      method: 'POST',
      body: ''
    });
  }

  async buildSelect(
    connection: string,
    schema: string,
    object: string,
    columns: string[],
    limit: number | null
  ): Promise<string> {
    const r = await requestAPI<{ sql: string }>('sql/select', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ connection, schema, object, columns, limit })
    });
    return r.sql;
  }

  previewObject(
    connection: string,
    schema: string,
    object: string,
    options: {
      rows: number;
      /** Lignes deja affichees : le paquet demande commence apres (EXG-L6-13). */
      offset?: number;
      timeoutSeconds?: number;
      executionId: string;
    }
  ): Promise<IPreviewResult> {
    return requestLong<IPreviewResult>('preview', {
      connection,
      schema,
      object,
      rows: options.rows,
      offset: options.offset ?? 0,
      timeoutSeconds: options.timeoutSeconds,
      executionId: options.executionId
    });
  }

  loadAnalyze(path: string, options: ILoadOptions): Promise<ILoadAnalysis> {
    return requestAPI<ILoadAnalysis>('load/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, ...options })
    });
  }

  loadPlan(request: ILoadRequest): Promise<ILoadPlan> {
    return requestAPI<ILoadPlan>('load', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...request, dryRun: true })
    });
  }

  loadFile(request: ILoadRequest, executionId: string): Promise<ILoadResult> {
    return requestLong<ILoadResult>('load', {
      ...request,
      executionId,
      confirmWrite: true
    });
  }

  async cancelExecution(executionId: string): Promise<boolean> {
    try {
      await requestAPI(`executions/${enc(executionId)}/cancel`, {
        method: 'POST',
        body: ''
      });
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return false;
      }
      throw error;
    }
  }

  computeStats(
    connection: string,
    schema: string,
    object: string,
    options: IStatsOptions
  ): Promise<IStatsResult> {
    return requestLong<IStatsResult>('stats', {
      connection,
      schema,
      object,
      columns: [],
      mode: options.mode,
      sampleRows: options.sampleRows,
      confirm: options.confirm ?? false,
      timeoutSeconds: options.timeoutSeconds,
      executionId: options.executionId
    });
  }

  async estimateRows(
    connection: string,
    schema: string,
    object: string
  ): Promise<number | null> {
    const r = await requestAPI<{ estimatedRows: number | null }>(
      'stats/estimate' + query({ connection, schema, object })
    );
    return r.estimatedRows;
  }
}

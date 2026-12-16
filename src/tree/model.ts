import { Observable } from '../observable';
import {
  ICatalogStatus,
  IApiError,
  IColumn,
  IColumnSearchItem,
  IExplorerApi,
  IKerberosTicket,
  IObjectItem,
  ISearchItem,
  ObjectKind,
  SchemaAccess,
  toApiError
} from '../api';
import { labels } from '../labels';
import { bumpCatalogGeneration } from '../catalog-generation';

/** Intervalle de relecture de l'état du ticket Kerberos (lot 22). */
const TICKET_POLL_MS = 60_000;

export type NodeType =
  'schema' | 'group' | 'table' | 'view' | 'column' | 'more';
export type LoadStatus = 'idle' | 'loading' | 'loaded' | 'error';

/** Chemin qualifie d'un noeud, utilise par les actions des lots 4 a 7. */
export interface INodePath {
  connection: string;
  schema?: string;
  object?: string;
  kind?: ObjectKind;
  column?: string;
}

/** Touches maintenues pendant un double-clic (Alt : aperçu). */
export interface IClickModifiers {
  alt?: boolean;
}

export interface ITreeNode {
  id: string;
  type: NodeType;
  label: string;
  secondary?: string;
  path: INodePath;
  parentId: string | null;
  childIds: string[];
  expanded: boolean;
  status: LoadStatus;
  error: IApiError | null;
  /** Schema : objets deja charges (toutes pages). */
  objects: IObjectItem[];
  hasMore: boolean;
  /** Schema ou objet charge et vide (etat « vide »). */
  empty: boolean;
  /** Schema : droit de l'utilisateur (E-06), absent si inconnu. */
  access?: SchemaAccess;
}

export interface IVisibleNode {
  node: ITreeNode;
  level: number;
  /** Section d'un schema (niveau 1) quand des schemas sont epingles (EXG-L3-11). */
  section?: 'pinned' | 'others';
}

/** Perimetre du filtre : tous les schemas ou seulement les schemas epingles (EXG-L3-11). */
export type Perimeter = 'all' | 'pinned' | 'write' | 'current';

export interface ITreeOptions {
  api: IExplorerApi;
  pageSize: number;
  includeSystem: boolean;
  defaultConnection: string;
  /** Persistance de la derniere connexion (EXG-L3-01). */
  storage?: {
    get(): Promise<string | null>;
    set(value: string): Promise<void>;
  };
  /** Ouvre la boite d'authentification (lot 14) ; vrai si la connexion est authentifiee. */
  authenticate?: (connection: string) => Promise<boolean>;
  /** Persistance des schemas epingles, par connexion (EXG-L3-11). */
  pinStorage?: {
    get(): Promise<Record<string, string[]>>;
    set(value: Record<string, string[]>): Promise<void>;
  };
  searchDelayMs?: number;
  searchLimit?: number;
  minSearchLength?: number;
}

export type SearchStatus = 'idle' | 'loading' | 'done' | 'error';
/** Portee du filtre : tout, ou un seul type d'element (EXG-L3-05). */
export type ScopeKind = 'all' | 'table' | 'view' | 'schema' | 'column';

export const SCOPE_KINDS: ScopeKind[] = [
  'all',
  'table',
  'view',
  'schema',
  'column'
];

/** Types d'elements retenus par une portee. */
export interface IFilterScope {
  schemas: boolean;
  tables: boolean;
  views: boolean;
  columns: boolean;
}

function scopeOf(kind: ScopeKind): IFilterScope {
  const all = kind === 'all';
  return {
    schemas: all || kind === 'schema',
    tables: all || kind === 'table',
    views: all || kind === 'view',
    columns: all || kind === 'column'
  };
}

/** Plafonds (EXG-L3-12, EXG-L3-13). */
const MAX_SCHEMA_OBJECTS = 20000;
const MAX_CONTEXT_COLUMN_HITS = 200;
const MAX_AUTO_EXPANDED_TABLES = 30;

const idSchema = (s: string) => `s:${s}`;
const idGroup = (s: string, k: ObjectKind) => `g:${s}:${k}`;
const idObject = (s: string, k: ObjectKind, n: string) => `o:${s}:${k}:${n}`;
const idMore = (s: string) => `m:${s}`;

function blank(
  id: string,
  type: NodeType,
  label: string,
  path: INodePath,
  parentId: string | null
): ITreeNode {
  return {
    id,
    type,
    label,
    path,
    parentId,
    childIds: [],
    expanded: false,
    status: 'idle',
    error: null,
    objects: [],
    hasMore: false,
    empty: false
  };
}

/**
 * Modele de l'arbre : etat, chargement paresseux, pagination, recherche, clavier.
 * Independant de React : testable sans DOM.
 */
export class TreeModel extends Observable {
  readonly nodes = new Map<string, ITreeNode>();
  connections: string[] = [];
  connection = '';
  connectionsError: IApiError | null = null;
  rootStatus: LoadStatus = 'idle';
  rootError: IApiError | null = null;
  rootChildren: string[] = [];
  selectedId: string | null = null;
  /** Selection multiple : colonnes d'une meme table uniquement (EXG-L4-05). */
  selectedIds: string[] = [];
  filterText = '';
  searchResults: ISearchItem[] = [];
  /** Colonnes trouvees par le serveur (liste globale, ou tables concernees avec contexte). */
  columnResults: IColumnSearchItem[] = [];
  searchStatus: SearchStatus = 'idle';
  searchError: IApiError | null = null;
  /** Etat du cache du catalogue (P-12), affiché sous la connexion. */
  catalogStatus: ICatalogStatus | null = null;
  catalogStatusError: IApiError | null = null;
  /** Menu « Etat du catalogue » (lot 19) : effectifs et taille, mesures a la demande. */
  catalogDetails: {
    open: boolean;
    loading: boolean;
    status: ICatalogStatus | null;
    error: IApiError | null;
  } = { open: false, loading: false, status: null, error: null };
  private _statusTimer: ReturnType<typeof setTimeout> | null = null;
  /** Ticket Kerberos de la connexion (lot 22) ; `null` tant qu'on ne sait rien ou sans objet. */
  ticket: IKerberosTicket | null = null;
  private _ticketTimer: ReturnType<typeof setTimeout> | null = null;
  scopeKind: ScopeKind = 'all';
  /** Schemas dont l'actualisation (clic droit) est en cours. */
  refreshingSchemas = new Set<string>();
  /** Schemas epingles de la connexion, en haut de la liste (EXG-L3-11). */
  pinned: string[] = [];
  /** Perimetre du filtre : tous les schemas ou les schemas epingles (EXG-L3-11). */
  perimeter: Perimeter = 'all';
  /** Schema du dernier noeud selectionne (perimetre « schema courant », D-136). */
  private _currentSchema: string | null = null;
  /** Connexions dont la boite d'authentification a deja ete ouverte automatiquement (E-07). */
  private readonly _autoAuth = new Set<string>();
  private _pins: Record<string, string[]> | null = null;
  /** Schema en cours de chargement complet (EXG-L3-12) et plafond atteint. */
  loadingAll: string | null = null;
  loadCapped = false;
  /** Tables concernees par la recherche de colonnes depassent le seuil de depliage. */
  columnsOverflow = false;
  private _activated = new Set<(node: ITreeNode) => void>();
  /** Choix de la langue (menu ⋯) : lit et écrit le réglage `language` (lot 29). */
  languageControl: {
    get(): string;
    set(value: string): void;
  } | null = null;
  /** Ouvre le chargement d'un fichier CSV (menu ⋯, lot 31) ; null si indisponible. */
  loadFileControl: (() => void) | null = null;
  /** Texte déposé par un glisser-déposer depuis un nœud (fourni par le contrôleur d'actions, lot 26). */
  dragText: ((nodeId: string) => string | null) | null = null;
  private _doubleClicked = new Set<
    (node: ITreeNode, mods: IClickModifiers) => void
  >();
  private _sqlRequested = new Set<() => void>();
  private _refreshed = new Set<() => void>();
  private _epoch = 0;
  private _searchTimer: ReturnType<typeof setTimeout> | null = null;
  private _searchSeq = 0;
  private _needleFor = '';
  private _needleValue = '';
  private _hitsFor: IColumnSearchItem[] | null = null;
  private _hitsValue = new Set<string>();
  private _visibleCache: { version: number; value: IVisibleNode[] } | null =
    null;

  constructor(private _options: ITreeOptions) {
    super();
  }

  // ------------------------------------------------------------------ abonnements
  /** Redessine le panneau sans changer l'etat (changement de langue). */
  refreshView(): void {
    this._emit();
  }

  onActivated(listener: (node: ITreeNode) => void): () => void {
    this._activated.add(listener);
    return () => this._activated.delete(listener);
  }

  /** Double-clic : ne deplie pas ; les actions du lot 4 s'y abonnent. */
  onDoubleClick(
    listener: (node: ITreeNode, mods: IClickModifiers) => void
  ): () => void {
    this._doubleClicked.add(listener);
    return () => this._doubleClicked.delete(listener);
  }

  /** Bouton « SQL » du panneau : les abonnes ouvrent un onglet d'editeur SQL (lot 8). */
  onSqlRequested(listener: () => void): () => void {
    this._sqlRequested.add(listener);
    return () => this._sqlRequested.delete(listener);
  }

  requestSql(): void {
    this._sqlRequested.forEach(l => l());
  }

  doubleClick(id: string, mods: IClickModifiers = {}): void {
    const node = this.nodes.get(id);
    if (!node) {
      return;
    }
    this.select(id);
    this._doubleClicked.forEach(l => l(node, mods));
  }

  updateOptions(
    patch: Partial<
      Pick<ITreeOptions, 'pageSize' | 'includeSystem' | 'defaultConnection'>
    >
  ): void {
    const includeChanged =
      patch.includeSystem !== undefined &&
      patch.includeSystem !== this._options.includeSystem;
    this._options = { ...this._options, ...patch };
    if (includeChanged && this.connection) {
      void this.refresh(null);
    }
  }

  get pageSize(): number {
    return this._options.pageSize;
  }

  // ------------------------------------------------------------------ demarrage
  /** Liste les connexions et preselectionne la derniere utilisee (EXG-L3-01). */
  async init(): Promise<void> {
    this.connectionsError = null;
    try {
      this.connections = await this._options.api.listConnections();
    } catch (error) {
      this.connectionsError = toApiError(error);
      this._emit();
      return;
    }
    this._emit();
    let saved: string | null = null;
    try {
      saved = (await this._options.storage?.get()) ?? null;
    } catch {
      saved = null;
    }
    const wanted = [saved, this._options.defaultConnection].find(
      n => n && this.connections.includes(n)
    );
    const choice =
      wanted ?? (this.connections.length === 1 ? this.connections[0] : '');
    if (choice) {
      await this.setConnection(choice);
    }
  }

  async setConnection(name: string): Promise<void> {
    this._epoch++;
    this._autoAuth.delete(name);
    this.connection = name;
    this.nodes.clear();
    this.rootChildren = [];
    this.rootError = null;
    this.rootStatus = 'idle';
    this.selectedId = null;
    this.pinned = [];
    this.perimeter = 'all';
    this._currentSchema = null;
    this.catalogDetails = {
      open: false,
      loading: false,
      status: null,
      error: null
    };
    this.clearSearch();
    this._stopTicketPolling();
    this.ticket = null;
    if (!name) {
      this._emit();
      return;
    }
    void this._options.storage?.set(name).catch(() => undefined);
    const epoch = this._epoch;
    const pins = await this._loadPins();
    if (!this._current(epoch)) {
      return;
    }
    this.pinned = [...(pins[name] ?? [])];
    await this._loadRoot();
    void this.loadCatalogStatus();
    void this.loadTicket();
  }

  // ------------------------------------------------------------------ ticket Kerberos (lot 22)
  /**
   * Etat du ticket Kerberos de la connexion, relu toutes les minutes tant que Kerberos est
   * utilisable : le serveur renouvelle (`kinit -R`) un ticket proche de son terme.
   */
  async loadTicket(): Promise<void> {
    const connection = this.connection;
    const epoch = this._epoch;
    this._stopTicketPolling();
    if (!connection) {
      return;
    }
    let again = true;
    try {
      const ticket = await this._options.api.getKerberosTicket(connection);
      if (!this._current(epoch)) {
        return;
      }
      this.ticket = ticket;
      again = ticket.available; // sans Kerberos sur le serveur, rien ne changera sans redémarrage
    } catch {
      if (!this._current(epoch)) {
        return;
      }
      this.ticket = null; // l'état est informatif : on réessaie à la minute suivante
    }
    this._emit();
    if (again) {
      this._ticketTimer = setTimeout(
        () => void this.loadTicket(),
        TICKET_POLL_MS
      );
    }
  }

  private _stopTicketPolling(): void {
    if (this._ticketTimer) {
      clearTimeout(this._ticketTimer);
      this._ticketTimer = null;
    }
  }

  /** « Se connecter » depuis l'état du ticket : boîte d'authentification, puis état relu. */
  async signIn(): Promise<void> {
    if (!this.connection || !this._options.authenticate) {
      return;
    }
    if (await this._options.authenticate(this.connection)) {
      await this.loadTicket();
    }
  }

  // ------------------------------------------------------------------ état du catalogue (P-12)
  /** Etat du cache serveur : relu tant qu'un chargement est en cours (sans rien charger). */
  async loadCatalogStatus(): Promise<void> {
    const connection = this.connection;
    const epoch = this._epoch;
    if (!connection) {
      return;
    }
    if (this._statusTimer) {
      clearTimeout(this._statusTimer);
      this._statusTimer = null;
    }
    try {
      const status = await this._options.api.getCatalogStatus(connection);
      if (!this._current(epoch)) {
        return;
      }
      this.catalogStatus = status;
      this.catalogStatusError = null;
      if (status.status === 'loading' || status.status === 'objects') {
        this._statusTimer = setTimeout(
          () => void this.loadCatalogStatus(),
          2000
        );
      }
    } catch (error) {
      if (this._current(epoch)) {
        this.catalogStatusError = toApiError(error);
      }
    }
    this._emit();
  }

  /** Vrai si les colonnes du schema sont dans le cache du serveur (voyant, lot 21). */
  columnsCached(schema: string): boolean {
    return this.catalogStatus?.columnsSchemas?.includes(schema) ?? false;
  }

  /** Ouvre le menu d'etat du catalogue et en mesure les effectifs et la taille (lot 19). */
  async openCatalogDetails(): Promise<void> {
    const connection = this.connection;
    if (!connection) {
      return;
    }
    const epoch = this._epoch;
    this.catalogDetails = {
      open: true,
      loading: true,
      status: this.catalogDetails.status,
      error: null
    };
    this._emit();
    try {
      const status = await this._options.api.getCatalogStatus(connection, true);
      if (this._current(epoch)) {
        this.catalogDetails = {
          open: true,
          loading: false,
          status,
          error: null
        };
      }
    } catch (error) {
      if (this._current(epoch)) {
        this.catalogDetails = {
          open: true,
          loading: false,
          status: null,
          error: toApiError(error)
        };
      }
    }
    this._emit();
  }

  closeCatalogDetails(): void {
    this.catalogDetails = {
      open: false,
      loading: false,
      status: null,
      error: null
    };
    this._emit();
  }

  /** « Actualiser ce schéma » : vide le cache de ce schema et relit son niveau (P-12). */
  async refreshSchema(schema: string): Promise<void> {
    if (!this.connection) {
      return;
    }
    // Indicateur d'actualisation sur la ligne du schema (remplace le voyant de cache le temps du travail).
    this.refreshingSchemas.add(schema);
    this._emit();
    try {
      try {
        this.catalogStatus = await this._options.api.refreshSchemaCatalog(
          this.connection,
          schema
        );
      } catch (error) {
        this.catalogStatusError = toApiError(error);
        return;
      }
      bumpCatalogGeneration();
      await this.refresh(idSchema(schema));
      void this.loadCatalogStatus();
    } finally {
      this.refreshingSchemas.delete(schema);
      this._emit();
    }
  }

  // ------------------------------------------------------------------ chargement
  private _current(epoch: number): boolean {
    return epoch === this._epoch;
  }

  private async _loadRoot(): Promise<void> {
    const epoch = this._epoch;
    const connection = this.connection;
    this.rootStatus = 'loading';
    this.rootError = null;
    this._emit();
    try {
      const schemas = await this._options.api.listSchemas(
        connection,
        this._options.includeSystem
      );
      if (!this._current(epoch)) {
        return;
      }
      const ids: string[] = [];
      const kept = new Map(this.nodes);
      this.nodes.clear();
      for (const { name: schema, access } of schemas) {
        const id = idSchema(schema);
        ids.push(id);
        const existing = kept.get(id);
        if (existing) {
          this._adoptSubtree(existing, kept);
          existing.access = access;
        } else {
          const node = blank(
            id,
            'schema',
            schema,
            { connection, schema },
            null
          );
          node.access = access;
          this.nodes.set(id, node);
        }
      }
      this.rootChildren = ids;
      this.rootStatus = 'loaded';
      if (this.selectedId && !this.nodes.has(this.selectedId)) {
        this.selectedId = null;
      }
      // Un schema epingle qui a disparu est retire des epingles.
      const gone = this.pinned.filter(n => !this.nodes.has(idSchema(n)));
      if (gone.length > 0) {
        this.pinned = this.pinned.filter(n => !gone.includes(n));
        if (this.pinned.length === 0 && this.perimeter === 'pinned') {
          this.perimeter = 'all';
        }
        this._savePins();
      }
      if (this.perimeter === 'write' && this.writableSchemas().length === 0) {
        this.perimeter = 'all';
      }
    } catch (error) {
      if (!this._current(epoch)) {
        return;
      }
      this.rootStatus = 'error';
      this.rootError = toApiError(error);
      this._emit();
      this._autoSignIn(connection, epoch);
      return;
    }
    this._autoAuth.delete(connection);
    this._emit();
  }

  /**
   * Connexion refusee faute d'authentification : la boite de connexion s'ouvre d'elle-meme, une seule fois
   * par tentative d'ouverture (E-07, D-119). Annulee ou echouee, elle ne revient pas : « Se connecter » reste.
   */
  private _autoSignIn(connection: string, epoch: number): void {
    if (
      this.rootError?.code !== 'AUTH_FAILED' ||
      !this._options.authenticate ||
      this._autoAuth.has(connection)
    ) {
      return;
    }
    this._autoAuth.add(connection);
    const authenticate = this._options.authenticate;
    void (async () => {
      if ((await authenticate(connection)) && this._current(epoch)) {
        await this.retry(null);
        void this.loadTicket();
      }
    })();
  }

  private _adoptSubtree(node: ITreeNode, from: Map<string, ITreeNode>): void {
    this.nodes.set(node.id, node);
    for (const child of node.childIds) {
      const c = from.get(child);
      if (c) {
        this._adoptSubtree(c, from);
      }
    }
  }

  /** Ouvre ou ferme un noeud ; charge a la premiere ouverture seulement. */
  /** Replie tous les nœuds ouverts, sans appel réseau ni effacement (EXG-L3-16). */
  collapseAll(): void {
    for (const node of this.nodes.values()) {
      node.expanded = false;
    }
    this._emit();
  }

  async toggle(id: string): Promise<void> {
    const node = this.nodes.get(id);
    if (!node || node.type === 'column') {
      return;
    }
    if (node.type === 'more') {
      await this.loadMore(node.path.schema as string);
      return;
    }
    if (node.expanded) {
      node.expanded = false;
      this._emit();
      return;
    }
    node.expanded = true;
    this._emit();
    if (node.status === 'idle') {
      await this._load(node);
    }
  }

  async expand(id: string): Promise<void> {
    const node = this.nodes.get(id);
    if (node && !node.expanded) {
      await this.toggle(id);
    }
  }

  private async _load(node: ITreeNode): Promise<void> {
    if (node.type === 'schema') {
      await this._loadSchema(node, 0, 1);
    } else if (node.type === 'table' || node.type === 'view') {
      await this._loadColumns(node);
    }
  }

  /** Charge `pages` pages a partir de `offset` (reprise apres actualisation). */
  private async _loadSchema(
    node: ITreeNode,
    offset: number,
    pages: number
  ): Promise<void> {
    const epoch = this._epoch;
    const { connection, schema } = node.path;
    node.status = 'loading';
    node.error = null;
    this._emit();
    try {
      let fetched: IObjectItem[] = [];
      let hasMore = true;
      let next = offset;
      for (let i = 0; i < pages && hasMore; i++) {
        const page = await this._options.api.listObjects(
          connection,
          schema as string,
          { offset: next, limit: this._options.pageSize }
        );
        if (!this._current(epoch)) {
          return;
        }
        fetched = fetched.concat(page.items);
        hasMore = page.hasMore;
        next += page.items.length;
      }
      this._applyObjects(
        node,
        offset === 0 ? fetched : node.objects.concat(fetched)
      );
      node.hasMore = hasMore;
      node.status = 'loaded';
      this._rebuildSchema(node);
      // Ouvrir un schema fait charger ses colonnes cote serveur : le voyant suit (lot 21).
      void this.loadCatalogStatus();
    } catch (error) {
      if (!this._current(epoch)) {
        return;
      }
      node.status = 'error';
      node.error = toApiError(error);
    }
    this._emit();
  }

  private _applyObjects(node: ITreeNode, objects: IObjectItem[]): void {
    const seen = new Set<string>();
    node.objects = objects.filter(o => {
      const key = `${o.kind}:${o.name}`;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
  }

  private _rebuildSchema(node: ITreeNode): void {
    const schema = node.path.schema as string;
    const connection = node.path.connection;
    const old = node.childIds;
    node.childIds = [];
    node.empty = node.objects.length === 0;
    const groups: [ObjectKind, string][] = [
      ['table', labels.groupTables],
      ['view', labels.groupViews]
    ];
    for (const [kind, label] of groups) {
      const items = node.objects.filter(o => o.kind === kind);
      if (items.length === 0) {
        continue;
      }
      const gid = idGroup(schema, kind);
      let group = this.nodes.get(gid);
      if (!group) {
        group = blank(
          gid,
          'group',
          label,
          { connection, schema, kind },
          node.id
        );
        group.expanded = true;
        group.status = 'loaded';
        this.nodes.set(gid, group);
      }
      group.secondary = String(items.length);
      group.childIds = items.map(item => {
        const oid = idObject(schema, kind, item.name);
        if (!this.nodes.has(oid)) {
          const n = blank(
            oid,
            kind,
            item.name,
            { connection, schema, object: item.name, kind },
            gid
          );
          if (item.comment) {
            n.secondary = item.comment;
          }
          this.nodes.set(oid, n);
        }
        return oid;
      });
      node.childIds.push(gid);
    }
    // supprime les noeuds orphelins (objets disparus)
    for (const id of old) {
      if (!node.childIds.includes(id) && id !== idMore(schema)) {
        this._removeSubtree(id);
      }
    }
    for (const [, group] of Array.from(this.nodes).filter(([k]) =>
      k.startsWith(`g:${schema}:`)
    )) {
      const keep = new Set(group.childIds);
      for (const id of Array.from(this.nodes.keys())) {
        const n = this.nodes.get(id);
        if (n && n.parentId === group.id && !keep.has(id)) {
          this._removeSubtree(id);
        }
      }
    }
    if (node.hasMore) {
      const mid = idMore(schema);
      if (!this.nodes.has(mid)) {
        const more = blank(
          mid,
          'more',
          labels.loadMore,
          { connection, schema },
          node.id
        );
        more.status = 'loaded';
        this.nodes.set(mid, more);
      }
      this.nodes.get(mid)!.status = 'loaded';
      node.childIds.push(mid);
    } else {
      this._removeSubtree(idMore(schema));
    }
  }

  private _removeSubtree(id: string): void {
    const n = this.nodes.get(id);
    if (!n) {
      return;
    }
    n.childIds.forEach(c => this._removeSubtree(c));
    this.nodes.delete(id);
    if (this.selectedId === id) {
      this.selectedId = null;
    }
  }

  /** « Charger plus » d'un schema : page suivante (EXG-L3-04). */
  async loadMore(schema: string): Promise<void> {
    const node = this.nodes.get(idSchema(schema));
    const more = this.nodes.get(idMore(schema));
    if (
      !node ||
      !node.hasMore ||
      node.status === 'loading' ||
      more?.status === 'loading'
    ) {
      return;
    }
    const epoch = this._epoch;
    if (more) {
      more.status = 'loading';
      this._emit();
    }
    try {
      const page = await this._options.api.listObjects(
        node.path.connection,
        schema,
        { offset: node.objects.length, limit: this._options.pageSize }
      );
      if (!this._current(epoch)) {
        return;
      }
      this._applyObjects(node, node.objects.concat(page.items));
      node.hasMore = page.hasMore;
      this._rebuildSchema(node);
    } catch (error) {
      if (!this._current(epoch)) {
        return;
      }
      if (more) {
        more.status = 'error';
        more.error = toApiError(error);
      }
    }
    this._emit();
  }

  private async _loadColumns(node: ITreeNode): Promise<void> {
    const epoch = this._epoch;
    const { connection, schema, object } = node.path;
    node.status = 'loading';
    node.error = null;
    this._emit();
    try {
      const columns: IColumn[] = await this._options.api.listColumns(
        connection,
        schema as string,
        object as string
      );
      if (!this._current(epoch)) {
        return;
      }
      for (const old of node.childIds) {
        this.nodes.delete(old);
      }
      node.childIds = columns.map(col => {
        const cid = `c:${node.id}:${col.position}:${col.name}`;
        const c = blank(
          cid,
          'column',
          col.name,
          { ...node.path, column: col.name },
          node.id
        );
        c.secondary = col.nullable ? `${col.type}` : `${col.type} NOT NULL`;
        c.status = 'loaded';
        this.nodes.set(cid, c);
        return cid;
      });
      node.empty = columns.length === 0;
      node.status = 'loaded';
    } catch (error) {
      if (!this._current(epoch)) {
        return;
      }
      node.status = 'error';
      node.error = toApiError(error);
    }
    this._emit();
  }

  // ------------------------------------------------------------------ erreurs
  /** Relance le chargement en erreur d'un noeud (ou la racine si `id` est null). */
  async retry(id: string | null): Promise<void> {
    if (id === null) {
      if (this.connection) {
        await this._loadRoot();
      } else {
        await this.init();
      }
      return;
    }
    const node = this.nodes.get(id);
    if (!node) {
      return;
    }
    if (node.type === 'more') {
      await this.loadMore(node.path.schema as string);
    } else if (node.type === 'schema' && node.objects.length > 0) {
      await this._loadSchema(node, node.objects.length, 1);
    } else {
      await this._load(node);
    }
  }

  /** « Reconnecter » : ferme la session puis relance (EXG-L3-07). */
  async reconnect(id: string | null): Promise<void> {
    if (!this.connection) {
      return;
    }
    try {
      await this._options.api.closeConnection(this.connection);
    } catch {
      // la fermeture est au mieux : on retente quand meme
    }
    await this.retry(id);
  }

  get canAuthenticate(): boolean {
    return !!this._options.authenticate;
  }

  /** « S'authentifier » : boite login/mot de passe puis relance du niveau en erreur (lot 14). */
  async authenticate(id: string | null): Promise<void> {
    if (!this.connection || !this._options.authenticate) {
      return;
    }
    if (await this._options.authenticate(this.connection)) {
      await this.retry(id);
      void this.loadTicket();
    }
  }

  // ------------------------------------------------------------------ actualisation
  /** Recharge un niveau en gardant l'etat ouvert des noeuds (EXG-L3-06). */
  async refresh(id: string | null = this.selectedId): Promise<void> {
    let node = id ? this.nodes.get(id) : undefined;
    while (
      node &&
      node.type !== 'schema' &&
      node.type !== 'table' &&
      node.type !== 'view'
    ) {
      node = node.parentId ? this.nodes.get(node.parentId) : undefined;
    }
    if (!node) {
      if (this.connection) {
        await this._loadRoot();
      }
      return;
    }
    if (node.type === 'schema') {
      const pages = Math.max(
        1,
        Math.ceil(node.objects.length / this._options.pageSize)
      );
      await this._loadSchema(node, 0, pages);
    } else {
      await this._loadColumns(node);
    }
  }

  /**
   * Bouton d'actualisation (EXG-L3-06) : relit les schemas, puis recharge tous les schemas charges
   * et toutes les tables et vues dont les colonnes sont chargees, en gardant l'etat ouvert.
   */
  async refreshAll(): Promise<void> {
    if (!this.connection) {
      return;
    }
    // ⟳ : le cache serveur du catalogue est jeté et relu, puis l'arbre (P-12).
    try {
      await this._options.api.refreshCatalog(this.connection);
    } catch {
      // le rechargement de l'arbre montrera l'erreur éventuelle
    }
    bumpCatalogGeneration();
    await this._loadRoot();
    void this.loadCatalogStatus();
    if (this.rootStatus === 'loaded') {
      const schemas = this.rootChildren
        .map(id => this.nodes.get(id))
        .filter((n): n is ITreeNode => !!n && n.status === 'loaded');
      for (const schema of schemas) {
        const pages = Math.max(
          1,
          Math.ceil(schema.objects.length / this._options.pageSize)
        );
        await this._loadSchema(schema, 0, pages);
      }
      const loaded = Array.from(this.nodes.values()).filter(
        n => (n.type === 'table' || n.type === 'view') && n.status === 'loaded'
      );
      for (const node of loaded) {
        if (this.nodes.has(node.id)) {
          await this._loadColumns(node);
        }
      }
    }
    this._refreshed.forEach(l => l());
    this._emit();
  }

  /** Abonnement aux actualisations (vide les caches d'auto-completion, EXG-L3-06). */
  onRefreshed(listener: () => void): () => void {
    this._refreshed.add(listener);
    return () => this._refreshed.delete(listener);
  }

  // ------------------------------------------------------------------ portee et contexte
  get scope(): IFilterScope {
    return scopeOf(this.scopeKind);
  }

  setScopeKind(kind: ScopeKind): void {
    this.scopeKind = kind;
    this._refilter();
  }

  private async _loadPins(): Promise<Record<string, string[]>> {
    if (this._pins === null) {
      try {
        this._pins = (await this._options.pinStorage?.get()) ?? {};
      } catch {
        this._pins = {};
      }
    }
    return this._pins;
  }

  private _savePins(): void {
    if (!this.connection) {
      return;
    }
    const pins = { ...(this._pins ?? {}) };
    if (this.pinned.length > 0) {
      pins[this.connection] = this.pinned;
    } else {
      delete pins[this.connection];
    }
    this._pins = pins;
    void this._options.pinStorage?.set(pins).catch(() => undefined);
  }

  /** Epingles modifiees dans les reglages (a la main ou depuis une autre fenetre). */
  applyPins(pins: Record<string, string[]>): void {
    this._pins = pins ?? {};
    if (!this.connection || this.rootStatus !== 'loaded') {
      return;
    }
    const wanted = (this._pins[this.connection] ?? []).filter(n =>
      this.nodes.has(idSchema(n))
    );
    if (wanted.join('\u0000') === this.pinned.join('\u0000')) {
      return;
    }
    this.pinned = wanted;
    if (wanted.length === 0 && this.perimeter === 'pinned') {
      this.perimeter = 'all';
    }
    this._refilter();
  }

  isPinned(schema: string): boolean {
    return this.pinned.includes(schema);
  }

  /** Epingle (ou desepingle) un schema : il remonte en haut de la liste (EXG-L3-11). */
  togglePin(schema: string): void {
    if (!this.nodes.has(idSchema(schema))) {
      return;
    }
    this.pinned = this.isPinned(schema)
      ? this.pinned.filter(n => n !== schema)
      : [...this.pinned, schema];
    this._savePins();
    // Plus aucun schema epingle : le perimetre « epingles » n'a plus de sens.
    if (this.pinned.length === 0 && this.perimeter === 'pinned') {
      this.perimeter = 'all';
    }
    this._refilter();
  }

  setPerimeter(perimeter: Perimeter): void {
    this.perimeter =
      perimeter === 'pinned' && this.pinned.length > 0
        ? 'pinned'
        : perimeter === 'write' && this.writableSchemas().length > 0
          ? 'write'
          : perimeter === 'current' && this.currentSchema() !== null
            ? 'current'
            : 'all';
    this._refilter();
  }

  /** Schema du noeud selectionne (le dernier, si la selection a ete effacee), ou null (D-136). */
  currentSchema(): string | null {
    const schema = this._currentSchema;
    return schema !== null && this.nodes.has(idSchema(schema)) ? schema : null;
  }

  /** Retient le schema d'un noeud selectionne ; le filtre « schema courant » le suit. */
  private _trackCurrent(id: string | null): void {
    const schema = id ? this.nodes.get(id)?.path.schema : undefined;
    if (!schema || schema === this._currentSchema) {
      return;
    }
    this._currentSchema = schema;
    if (this.perimeter === 'current') {
      this._refilter();
    }
  }

  /** Schemas epingles, dans l'ordre de la liste. */
  pinnedSchemas(): string[] {
    return this.rootChildren
      .map(id => this.nodes.get(id))
      .filter((n): n is ITreeNode => !!n && this.isPinned(n.label))
      .map(n => n.label);
  }

  /** Schemas ou l'utilisateur peut ecrire (CREATE), dans l'ordre de la liste (E-06). */
  writableSchemas(): string[] {
    return this.rootChildren
      .map(id => this.nodes.get(id))
      .filter((n): n is ITreeNode => !!n && n.access === 'write')
      .map(n => n.label);
  }

  /** Schemas proposes pour un chargement de fichier : ecriture (ou droits inconnus), epingles d'abord. */
  loadTargetSchemas(): string[] {
    const ok = this.rootChildren
      .map(id => this.nodes.get(id))
      .filter(
        (n): n is ITreeNode =>
          !!n && (n.access === 'write' || n.access === undefined)
      )
      .map(n => n.label);
    return [
      ...ok.filter(n => this.isPinned(n)),
      ...ok.filter(n => !this.isPinned(n))
    ];
  }

  /** Schemas du perimetre quand il est limite (epingles ou ecriture), sinon null (EXG-L3-11, E-06). */
  contextSchemas(): string[] | null {
    if (this.perimeter === 'pinned') {
      return this.pinnedSchemas();
    }
    if (this.perimeter === 'current') {
      const schema = this.currentSchema();
      return schema === null ? null : [schema];
    }
    return this.perimeter === 'write' ? this.writableSchemas() : null;
  }

  private _refilter(): void {
    this.setFilter(this.filterText);
  }

  // ------------------------------------------------------------------ recherche
  get filtering(): boolean {
    return this.filterText.trim().length > 0;
  }

  /** Saisie de la zone de recherche : filtre local immediat, serveur apres attente. */
  setFilter(text: string): void {
    this.filterText = text;
    if (this._searchTimer) {
      clearTimeout(this._searchTimer);
      this._searchTimer = null;
    }
    this._searchSeq++;
    this.searchResults = [];
    this.columnResults = [];
    this.searchError = null;
    this.searchStatus = 'idle';
    this.columnsOverflow = false;
    this.loadCapped = false;
    const min = this._options.minSearchLength ?? 2;
    const ctx = this.filtering ? this.contextSchemas() : null;
    const { tables, views, columns } = this.scope;
    const serverScope = tables || views || columns;
    if (!this.connection || !this.filtering) {
      this._emit();
      return;
    }
    if (ctx && serverScope) {
      void this._loadAllSeq(ctx);
    }
    this._emit();
    if (text.trim().length < min || !serverScope) {
      return;
    }
    // Avec contexte, seule la portee colonnes interroge le serveur.
    if (ctx && !columns) {
      return;
    }
    const seq = this._searchSeq;
    this._searchTimer = setTimeout(
      () => void this._runSearch(text.trim(), seq),
      this._options.searchDelayMs ?? 300
    );
  }

  clearSearch(): void {
    this.setFilter('');
  }

  /** Relance la recherche serveur apres une erreur (EXG-L3-15). */
  retrySearch(): void {
    this.setFilter(this.filterText);
    if (this._searchTimer) {
      clearTimeout(this._searchTimer);
      this._searchTimer = null;
      void this._runSearch(this.filterText.trim(), this._searchSeq);
    }
  }

  private async _runSearch(q: string, seq: number): Promise<void> {
    const epoch = this._epoch;
    const ctx = this.contextSchemas();
    const stale = () => seq !== this._searchSeq || !this._current(epoch);
    const { api, searchLimit, includeSystem } = this._options;
    const limit = searchLimit ?? 100;
    this.searchStatus = 'loading';
    this._emit();
    try {
      if (ctx) {
        const hits: IColumnSearchItem[] = [];
        for (const schema of ctx) {
          hits.push(
            ...(await api.searchColumns(
              this.connection,
              q,
              MAX_CONTEXT_COLUMN_HITS,
              schema,
              includeSystem
            ))
          );
          if (stale()) {
            return;
          }
        }
        this.columnResults = hits.slice(0, MAX_CONTEXT_COLUMN_HITS);
        await this._expandColumnHits(ctx, seq);
        if (stale()) {
          return;
        }
      } else {
        const [objects, columns] = await Promise.all([
          this.scope.tables || this.scope.views
            ? api.search(this.connection, q, limit, includeSystem)
            : Promise.resolve([] as ISearchItem[]),
          this.scope.columns
            ? api.searchColumns(this.connection, q, limit, null, includeSystem)
            : Promise.resolve([] as IColumnSearchItem[])
        ]);
        if (stale()) {
          return;
        }
        this.searchResults = objects.filter(o =>
          o.kind === 'table' ? this.scope.tables : this.scope.views
        );
        this.columnResults = columns;
      }
      this.searchStatus = 'done';
    } catch (error) {
      if (stale()) {
        return;
      }
      this.searchResults = [];
      this.columnResults = [];
      this.searchError = toApiError(error);
      this.searchStatus = 'error';
    }
    this._emit();
  }

  /** Charge les colonnes des tables concernees (30 au plus) pour les deplier (EXG-L3-13). */
  private async _expandColumnHits(
    schemas: string[],
    seq: number
  ): Promise<void> {
    await this._loadAllSeq(schemas);
    if (seq !== this._searchSeq) {
      return;
    }
    const keys = Array.from(
      new Set(
        this.columnResults.map(
          h => `${h.schema}\u0000${h.kind}\u0000${h.object}`
        )
      )
    );
    this.columnsOverflow = keys.length > MAX_AUTO_EXPANDED_TABLES;
    const nodes = keys
      .slice(0, MAX_AUTO_EXPANDED_TABLES)
      .map(k => {
        const [schema, kind, name] = k.split('\u0000');
        return this.nodes.get(idObject(schema, kind as ObjectKind, name));
      })
      .filter((n): n is ITreeNode => !!n);
    await Promise.all(
      nodes.map(async n => {
        n.expanded = true;
        if (n.status === 'idle') {
          await this._loadColumns(n);
        }
      })
    );
  }

  private async _loadAllSeq(schemas: string[]): Promise<void> {
    for (const schema of schemas) {
      await this.loadAll(schema);
    }
  }

  /** Charge un schema en entier (toutes les pages, plafond 20 000) pour le filtrer (EXG-L3-12). */
  async loadAll(schema: string): Promise<void> {
    const node = this.nodes.get(idSchema(schema));
    if (!node || this.loadingAll === schema) {
      return;
    }
    const epoch = this._epoch;
    this.loadingAll = schema;
    try {
      if (node.status === 'idle') {
        node.expanded = true;
        await this._loadSchema(node, 0, 1);
      }
      while (
        this._current(epoch) &&
        node.status === 'loaded' &&
        node.hasMore &&
        node.objects.length < MAX_SCHEMA_OBJECTS &&
        this.nodes.get(idMore(schema))?.status !== 'error'
      ) {
        await this.loadMore(schema);
        this._emit();
      }
      this.loadCapped =
        node.hasMore && node.objects.length >= MAX_SCHEMA_OBJECTS;
    } finally {
      if (this.loadingAll === schema) {
        this.loadingAll = null;
      }
      this._emit();
    }
  }

  /** Deplie l'arbre jusqu'a un resultat global et le selectionne (EXG-L3-05). */
  async reveal(item: ISearchItem): Promise<void> {
    const schema = this.nodes.get(idSchema(item.schema));
    if (!schema) {
      return;
    }
    // Un schema hors du perimetre choisi serait invisible : retour a « tous ».
    const ctx = this.contextSchemas();
    if (ctx !== null && !ctx.includes(item.schema)) {
      this.setPerimeter('all');
    }
    this.clearSearch();
    schema.expanded = true;
    if (schema.status === 'idle') {
      await this._loadSchema(schema, 0, 1);
    }
    const target = idObject(item.schema, item.kind, item.name);
    while (!this.nodes.has(target) && schema.hasMore) {
      await this.loadMore(item.schema);
    }
    const node = this.nodes.get(target);
    if (!node) {
      return;
    }
    for (let p = node.parentId; p; p = this.nodes.get(p)?.parentId ?? null) {
      const parent = this.nodes.get(p);
      if (parent) {
        parent.expanded = true;
      }
    }
    this.selectedId = target;
    this.selectedIds = [target];
    this._trackCurrent(target);
    this.revealTick += 1;
    this._emit();
  }

  /** Incremente a chaque `reveal` : l'arbre fait defiler la ligne selectionnee a l'ecran. */
  revealTick = 0;

  // ------------------------------------------------------------------ vue aplatie
  /** Le noeud correspond-il au texte selon la portee cochee ? (EXG-L3-05) */
  private _matches(node: ITreeNode, ctx: string[] | null): boolean {
    const needle = this._needle();
    const hit = node.label.toLowerCase().includes(needle);
    switch (node.type) {
      case 'schema':
        return this.scope.schemas && hit;
      case 'table':
      case 'view':
        return (
          ((node.type === 'table' ? this.scope.tables : this.scope.views) &&
            hit) ||
          (this.scope.columns &&
            ctx !== null &&
            ctx.includes(node.path.schema ?? '') &&
            this._isColumnHit(node))
        );
      case 'column':
        return this.scope.columns && hit;
      default:
        return false;
    }
  }

  /** Table ou vue contenant une colonne trouvee par le serveur (contexte de schema). */
  private _isColumnHit(node: ITreeNode): boolean {
    return this._columnHits().has(
      `${node.path.schema}\u0000${node.path.kind}\u0000${node.path.object}`
    );
  }

  /** Texte cherche en minuscules (calcule une fois par calcul de la vue aplatie). */
  private _needle(): string {
    if (this._needleFor !== this.filterText) {
      this._needleFor = this.filterText;
      this._needleValue = this.filterText.trim().toLowerCase();
    }
    return this._needleValue;
  }

  /** Index des tables et vues ayant une colonne trouvee : O(1) par noeud (schemas de milliers de vues). */
  private _columnHits(): Set<string> {
    if (this._hitsFor !== this.columnResults) {
      this._hitsFor = this.columnResults;
      this._hitsValue = new Set(
        this.columnResults.map(
          h => `${h.schema}\u0000${h.kind}\u0000${h.object}`
        )
      );
    }
    return this._hitsValue;
  }

  private _hasMatch(node: ITreeNode, ctx: string[] | null): boolean {
    if (this._matches(node, ctx)) {
      return true;
    }
    return node.childIds.some(c => {
      const child = this.nodes.get(c);
      return child ? this._hasMatch(child, ctx) : false;
    });
  }

  /**
   * Noeuds visibles, dans l'ordre d'affichage (filtre local applique).
   * - Les schemas epingles forment une section en haut de la liste (EXG-L3-11).
   * - Avec le perimetre « epingles », seuls ces schemas sont listes, avec ou sans texte saisi.
   * - Un niveau n'est filtre que si son type est dans la portee : « Schemas » ne filtre que la liste des schemas, et
   *   « Tables » ou « Vues » ne filtrent pas les colonnes (EXG-L3-05).
   */
  visibleNodes(): IVisibleNode[] {
    // Memorise par version : le panneau, la navigation clavier et les actions le demandent
    // plusieurs fois par changement, et un schema peut avoir des milliers de vues.
    if (this._visibleCache?.version === this.version) {
      return this._visibleCache.value;
    }
    const value = this._computeVisible();
    this._visibleCache = { version: this.version, value };
    return value;
  }

  private _computeVisible(): IVisibleNode[] {
    const filtering = this.filtering;
    const ctx = this.contextSchemas();
    const { tables, views, columns } = this.scope;
    const filterContent = filtering && (tables || views || columns);
    const out: IVisibleNode[] = [];
    const walk = (
      ids: string[],
      level: number,
      section?: 'pinned' | 'others'
    ): void => {
      for (const id of ids) {
        const node = this.nodes.get(id);
        if (!node) {
          continue;
        }
        if (level === 1) {
          if (filtering && !this._hasMatch(node, ctx)) {
            continue;
          }
        } else if (
          filterContent &&
          node.type !== 'more' &&
          !(node.type === 'column' && !columns) &&
          !this._hasMatch(node, ctx)
        ) {
          continue;
        }
        out.push(section ? { node, level, section } : { node, level });
        // Un noeud s'ouvre de lui-meme seulement si ses enfants peuvent correspondre.
        const childrenMatch =
          node.type === 'table' || node.type === 'view' ? columns : true;
        const open =
          node.expanded ||
          (filterContent && childrenMatch && node.childIds.length > 0);
        if (open && node.childIds.length > 0) {
          walk(node.childIds, level + 1, section);
        }
      }
    };
    const current = this.perimeter === 'current' ? this.currentSchema() : null;
    const roots =
      this.perimeter === 'write'
        ? this.writableSchemas().map(idSchema)
        : current !== null
          ? [idSchema(current)]
          : this.rootChildren;
    const pinned = this.pinnedSchemas()
      .map(idSchema)
      .filter(id => roots.includes(id));
    if (pinned.length === 0 || current !== null) {
      walk(roots, 1);
    } else {
      walk(pinned, 1, 'pinned');
      if (this.perimeter !== 'pinned') {
        walk(
          roots.filter(id => !pinned.includes(id)),
          1,
          'others'
        );
      }
    }
    return out;
  }

  isExpandable(node: ITreeNode): boolean {
    return node.type !== 'column' && node.type !== 'more';
  }

  select(id: string | null): void {
    this.selectedId = id;
    this.selectedIds = id ? [id] : [];
    this._trackCurrent(id);
    this._emit();
  }

  private _sameTable(
    a: ITreeNode | undefined,
    b: ITreeNode | undefined
  ): boolean {
    return (
      !!a &&
      !!b &&
      a.type === 'column' &&
      b.type === 'column' &&
      a.parentId === b.parentId
    );
  }

  /** Ctrl/Cmd+clic : ajoute ou retire une colonne de la meme table (sinon remplace). */
  toggleSelect(id: string): void {
    const node = this.nodes.get(id);
    const anchor = this.selectedId
      ? this.nodes.get(this.selectedId)
      : undefined;
    if (!this._sameTable(node, anchor)) {
      this.select(id);
      return;
    }
    if (this.selectedIds.includes(id)) {
      this.selectedIds = this.selectedIds.filter(i => i !== id);
      if (this.selectedIds.length === 0) {
        this.selectedIds = [id];
      }
      this.selectedId = this.selectedIds[this.selectedIds.length - 1];
    } else {
      this.selectedIds = [...this.selectedIds, id];
      this.selectedId = id;
    }
    this._emit();
  }

  /** Maj+clic : toutes les colonnes entre la selection et `id` (meme table), sinon remplace. */
  selectRange(id: string): void {
    const node = this.nodes.get(id);
    const anchor = this.selectedId
      ? this.nodes.get(this.selectedId)
      : undefined;
    if (!node || !this._sameTable(node, anchor)) {
      this.select(id);
      return;
    }
    const siblings = this.nodes.get(node.parentId as string)!.childIds;
    const a = siblings.indexOf((anchor as ITreeNode).id);
    const b = siblings.indexOf(id);
    this.selectedIds = siblings.slice(Math.min(a, b), Math.max(a, b) + 1);
    this.selectedId = id;
    this._emit();
  }

  /** Noeuds selectionnes, dans l'ordre d'affichage (donc de position pour les colonnes). */
  selectedNodes(): ITreeNode[] {
    const chosen = new Set(this.selectedIds);
    return this.visibleNodes()
      .map(v => v.node)
      .filter(n => chosen.has(n.id));
  }

  // ------------------------------------------------------------------ clavier
  /** Gere une touche de navigation ; renvoie true si elle a ete consommee (EXG-L3-09). */
  async handleKey(key: string): Promise<boolean> {
    const visible = this.visibleNodes();
    if (visible.length === 0) {
      return false;
    }
    let index = visible.findIndex(v => v.node.id === this.selectedId);
    const current = index >= 0 ? visible[index].node : null;
    switch (key) {
      case 'ArrowDown':
        this.select(visible[Math.min(index + 1, visible.length - 1)].node.id);
        return true;
      case 'ArrowUp':
        index = index < 0 ? 0 : Math.max(index - 1, 0);
        this.select(visible[index].node.id);
        return true;
      case 'Home':
        this.select(visible[0].node.id);
        return true;
      case 'End':
        this.select(visible[visible.length - 1].node.id);
        return true;
      case 'ArrowRight':
        if (!current || !this.isExpandable(current)) {
          return !!current;
        }
        if (!current.expanded) {
          await this.toggle(current.id);
        } else if (current.childIds.length > 0) {
          this.select(current.childIds[0]);
        }
        return true;
      case 'ArrowLeft':
        if (!current) {
          return false;
        }
        if (current.expanded && this.isExpandable(current)) {
          await this.toggle(current.id);
        } else if (current.parentId) {
          this.select(current.parentId);
        }
        return true;
      case 'Enter':
      case ' ':
        if (!current) {
          return false;
        }
        await this.activate(current.id);
        return true;
      default:
        return false;
    }
  }

  /** Action par defaut (Entree / double-clic) : ouvre/ferme, ou notifie les actions des lots 4+. */
  async activate(id: string): Promise<void> {
    const node = this.nodes.get(id);
    if (!node) {
      return;
    }
    if (node.status === 'error' && node.type !== 'more') {
      await this.retry(id);
      return;
    }
    if (this.isExpandable(node) || node.type === 'more') {
      await this.toggle(id);
    }
    this._activated.forEach(l => l(node));
  }

  dispose(): void {
    if (this._searchTimer) {
      clearTimeout(this._searchTimer);
    }
    this._stopTicketPolling();
    this._clearListeners();
    this._activated.clear();
    this._doubleClicked.clear();
    this._sqlRequested.clear();
    this._refreshed.clear();
    this._epoch++;
  }
}

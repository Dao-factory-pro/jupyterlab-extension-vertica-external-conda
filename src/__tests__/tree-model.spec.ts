import {
  ApiError,
  IColumn,
  IColumnSearchItem,
  IExplorerApi,
  IObjectInfo,
  IObjectItem,
  IObjectsPage,
  ISchemaInfo,
  ISearchItem,
  SchemaAccess
} from '../api';
import { TreeModel } from '../tree/model';

/** API simulee : schemas -> objets -> colonnes, avec compteurs d'appels. */
class FakeApi implements IExplorerApi {
  calls: string[] = [];
  connections = ['prod', 'dev'];
  schemas = ['public', 'ventes'];
  /** Droits par schema (E-06) ; absent = inconnu. */
  access: Record<string, SchemaAccess> = {};
  objects: Record<string, IObjectItem[]> = {
    public: [
      { name: 'clients', kind: 'table', comment: null },
      { name: 'vue_clients', kind: 'view', comment: null }
    ],
    ventes: []
  };
  columns: Record<string, IColumn[]> = {
    'public.clients': [
      { name: 'id', type: 'int', nullable: false, position: 1 },
      { name: 'nom', type: 'varchar(80)', nullable: true, position: 2 }
    ]
  };
  searchItems: ISearchItem[] = [];
  columnItems: IColumnSearchItem[] = [];
  failNext: Error | null = null;
  delayMs = 0;

  private async tick(): Promise<void> {
    if (this.delayMs) {
      await new Promise(r => setTimeout(r, this.delayMs));
    }
    if (this.failNext) {
      const e = this.failNext;
      this.failNext = null;
      throw e;
    }
  }

  async listConnections(): Promise<string[]> {
    this.calls.push('connections');
    return this.connections;
  }
  async listSchemas(c: string, includeSystem: boolean): Promise<ISchemaInfo[]> {
    this.calls.push(`schemas:${c}:${includeSystem}`);
    await this.tick();
    return this.schemas.map(name => ({ name, access: this.access[name] }));
  }
  async listObjects(
    c: string,
    schema: string,
    o: { offset: number; limit: number }
  ): Promise<IObjectsPage> {
    this.calls.push(`objects:${schema}:${o.offset}`);
    await this.tick();
    const all = this.objects[schema] ?? [];
    const items = all.slice(o.offset, o.offset + o.limit);
    return {
      items,
      offset: o.offset,
      limit: o.limit,
      hasMore: o.offset + o.limit < all.length
    };
  }
  async listColumns(
    c: string,
    schema: string,
    name: string
  ): Promise<IColumn[]> {
    this.calls.push(`columns:${schema}.${name}`);
    await this.tick();
    return this.columns[`${schema}.${name}`] ?? [];
  }
  async search(): Promise<ISearchItem[]> {
    this.calls.push('search');
    await this.tick();
    return this.searchItems;
  }
  async searchColumns(
    c: string,
    q: string,
    limit: number,
    schema: string | null
  ): Promise<IColumnSearchItem[]> {
    this.calls.push(`searchColumns:${schema ?? '*'}`);
    await this.tick();
    return this.columnItems.filter(
      i => (!schema || i.schema === schema) && i.column.includes(q)
    );
  }
  async objectInfo(): Promise<IObjectInfo> {
    return { kind: 'table', temporary: false, createdAt: null };
  }
  async refreshSchemaCatalog(): Promise<any> {
    return { status: 'ready', loadedAt: null, expiresAt: null, counts: null };
  }
  statusCalls: boolean[] = [];
  cachedSchemas: string[] = [];
  async getCatalogStatus(_c?: string, withSize = false): Promise<any> {
    this.statusCalls.push(withSize);
    return {
      status: 'ready',
      loadedAt: null,
      expiresAt: null,
      counts: null,
      columnsSchemas: this.cachedSchemas,
      ...(withSize ? { sizeBytes: 4096 } : {})
    };
  }
  async refreshCatalog(c: string): Promise<any> {
    this.calls.push(`catalog:${c}`);
    return { status: 'ready', loadedAt: null, expiresAt: null, counts: null };
  }
  async getAuthInfo(): Promise<any> {
    return null;
  }
  ticketCalls = 0;
  ticket: any = {
    available: false,
    reason: 'no_config',
    state: null,
    principal: null,
    expiresInS: null,
    renewalFailed: false
  };
  async getKerberosTicket(): Promise<any> {
    this.ticketCalls++;
    if (this.ticket instanceof Error) {
      throw this.ticket;
    }
    return this.ticket;
  }
  async authenticate(): Promise<{ method: string }> {
    return { method: 'password' };
  }
  async closeConnection(c: string): Promise<void> {
    this.calls.push(`close:${c}`);
  }
  async buildSelect(): Promise<string> {
    return 'SELECT 1';
  }
  async previewObject(): Promise<never> {
    throw new Error('non utilisé');
  }
  async cancelExecution(): Promise<boolean> {
    return false;
  }
  async computeStats(): Promise<never> {
    throw new Error('non utilisé');
  }
  async estimateRows(): Promise<number | null> {
    return null;
  }
}

const apiError = (code: string, message = 'boum'): ApiError =>
  new ApiError(500, { code, message, detail: '' });

function make(api = new FakeApi(), extra = {}) {
  const store: { value: string | null } = { value: null };
  const pins: { value: Record<string, string[]> } = { value: {} };
  const model = new TreeModel({
    api,
    pageSize: 200,
    includeSystem: false,
    defaultConnection: '',
    storage: {
      get: async () => store.value,
      set: async v => {
        store.value = v;
      }
    },
    pinStorage: {
      get: async () => pins.value,
      set: async v => {
        pins.value = v;
      }
    },
    ...extra
  });
  return { api, model, store, pins };
}

const labelsOf = (m: TreeModel) => m.visibleNodes().map(v => v.node.label);
const level1 = (m: TreeModel) =>
  m
    .visibleNodes()
    .filter(v => v.level === 1)
    .map(v => v.node.label);

describe('CA-L3-01 connexions et présélection', () => {
  it('liste les connexions et présélectionne la dernière utilisée', async () => {
    const { model, store } = make();
    store.value = 'dev';
    await model.init();
    expect(model.connections).toEqual(['prod', 'dev']);
    expect(model.connection).toBe('dev');
  });

  it('retombe sur defaultConnection puis ne sélectionne rien', async () => {
    const a = make(new FakeApi(), { defaultConnection: 'prod' });
    await a.model.init();
    expect(a.model.connection).toBe('prod');
    const b = make();
    await b.model.init();
    expect(b.model.connection).toBe('');
  });
});

describe('CA-L3-02 chargement paresseux', () => {
  it('n’appelle /objects qu’à la première expansion, une seule fois', async () => {
    const { api, model } = make();
    await model.setConnection('prod');
    expect(api.calls.filter(c => c.startsWith('objects'))).toHaveLength(0);
    await model.toggle('s:public');
    await model.toggle('s:public'); // ferme
    await model.toggle('s:public'); // rouvre : pas de nouvel appel
    expect(api.calls.filter(c => c.startsWith('objects'))).toEqual([
      'objects:public:0'
    ]);
  });
});

describe('CA-L3-03 colonnes avec type', () => {
  it('affiche nom et type secondaire', async () => {
    const { model } = make();
    await model.setConnection('prod');
    await model.toggle('s:public');
    await model.toggle('o:public:table:clients');
    const cols = model
      .visibleNodes()
      .filter(v => v.node.type === 'column')
      .map(v => [v.node.label, v.node.secondary]);
    expect(cols).toEqual([
      ['id', 'int NOT NULL'],
      ['nom', 'varchar(80)']
    ]);
  });
});

describe('CA-L3-04 pagination « Charger plus »', () => {
  it('450 objets, pageSize 200 : deux « Charger plus » puis aucun', async () => {
    const api = new FakeApi();
    api.objects.public = Array.from({ length: 450 }, (_, i) => ({
      name: `t${String(i).padStart(3, '0')}`,
      kind: 'table' as const,
      comment: null
    }));
    const { model } = make(api);
    await model.setConnection('prod');
    await model.toggle('s:public');
    const moreCount = () =>
      model.visibleNodes().filter(v => v.node.type === 'more').length;
    expect(moreCount()).toBe(1);
    await model.toggle('m:public');
    expect(moreCount()).toBe(1);
    await model.toggle('m:public');
    expect(moreCount()).toBe(0);
    const names = model
      .visibleNodes()
      .filter(v => v.node.type === 'table')
      .map(v => v.node.label);
    expect(names).toHaveLength(450);
    expect(new Set(names).size).toBe(450);
  });
});

describe('CA-L3-05 recherche', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('filtre local immédiat, global après 300 ms, clic déplie jusqu’à l’objet', async () => {
    const { api, model } = make();
    api.searchItems = [{ schema: 'public', name: 'clients', kind: 'table' }];
    await model.setConnection('prod');
    await model.toggle('s:public');
    model.setFilter('cli');
    expect(labelsOf(model)).toEqual([
      'public',
      'Tables',
      'clients',
      'Vues',
      'vue_clients'
    ]);
    expect(api.calls).not.toContain('search');
    jest.advanceTimersByTime(299);
    expect(api.calls).not.toContain('search');
    jest.advanceTimersByTime(1);
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }
    expect(api.calls).toContain('search');
    expect(model.searchResults).toHaveLength(1);

    jest.useRealTimers();
    await model.reveal(model.searchResults[0]);
    expect(model.selectedId).toBe('o:public:table:clients');
    expect(model.filterText).toBe('');
    expect(model.nodes.get('s:public')!.expanded).toBe(true);
    expect(labelsOf(model)).toContain('clients');
    expect(model.revealTick).toBe(1);
    expect(model.selectedIds).toEqual(['o:public:table:clients']);
  });

  it('D-139 : un résultat hors du périmètre choisi ramène le périmètre à « tous »', async () => {
    const { model } = make();
    await model.setConnection('prod');
    model.pinned = ['analytics'];
    model.setPerimeter('pinned');
    expect(model.perimeter).toBe('pinned');
    await model.reveal({ schema: 'public', name: 'clients', kind: 'table' });
    expect(model.perimeter).toBe('all');
    expect(model.selectedId).toBe('o:public:table:clients');
    expect(labelsOf(model)).toContain('clients');
  });

  it('moins de 2 caractères : pas de recherche globale', async () => {
    const { api, model } = make();
    await model.setConnection('prod');
    model.setFilter('c');
    jest.advanceTimersByTime(1000);
    expect(api.calls).not.toContain('search');
    expect(model.searchStatus).toBe('idle');
  });

  it('une saisie plus récente annule la recherche en attente (anti-rebond)', async () => {
    const { api, model } = make();
    await model.setConnection('prod');
    model.setFilter('cl');
    jest.advanceTimersByTime(200);
    model.setFilter('cli');
    jest.advanceTimersByTime(299);
    expect(api.calls.filter(c => c === 'search')).toHaveLength(0);
    jest.advanceTimersByTime(1);
    expect(api.calls.filter(c => c === 'search')).toHaveLength(1);
  });
});

describe('CA-L3-06 actualisation', () => {
  it('recharge un schéma ouvert sans refermer les tables ouvertes', async () => {
    const { api, model } = make();
    await model.setConnection('prod');
    await model.toggle('s:public');
    await model.toggle('o:public:table:clients');
    api.objects.public.push({ name: 'zeta', kind: 'table', comment: null });
    await model.refresh('s:public');
    expect(model.nodes.get('o:public:table:clients')!.expanded).toBe(true);
    expect(labelsOf(model)).toContain('zeta');
    expect(labelsOf(model)).toContain('id'); // colonnes toujours là
    expect(api.calls.filter(c => c.startsWith('columns'))).toHaveLength(1);
  });

  it('l’actualisation de la racine garde les schémas ouverts', async () => {
    const { model } = make();
    await model.setConnection('prod');
    await model.toggle('s:public');
    await model.refresh(null);
    expect(model.nodes.get('s:public')!.expanded).toBe(true);
    expect(labelsOf(model)).toContain('clients');
  });
});

describe('CA-L3-20 replier tout', () => {
  it('ferme tous les nœuds ouverts sans appel réseau ni perte de données', async () => {
    const { api, model } = make();
    await model.setConnection('prod');
    await model.toggle('s:public');
    await model.toggle('o:public:table:clients');
    const before = api.calls.length;
    model.collapseAll();
    expect(model.nodes.get('s:public')!.expanded).toBe(false);
    expect(model.nodes.get('o:public:table:clients')!.expanded).toBe(false);
    expect(api.calls.length).toBe(before);
    expect(model.nodes.get('o:public:table:clients')!.status).toBe('loaded');
    expect(labelsOf(model)).not.toContain('id');
    await model.toggle('s:public');
    // Les groupes « Tables » et « Vues » sont repliés aussi : on les rouvre.
    const tables = [...model.nodes.values()].find(
      n => n.type === 'group' && n.label === 'Tables'
    )!;
    await model.toggle(tables.id);
    expect(labelsOf(model)).toContain('clients');
    expect(api.calls.filter(c => c.startsWith('objects'))).toHaveLength(1);
  });
});

describe('P-12 : ⟳ actualise le cache du catalogue', () => {
  it('refreshAll vide le cache serveur avant de relire l’arbre', async () => {
    const { api, model } = make();
    await model.setConnection('prod');
    api.calls.length = 0;
    await model.refreshAll();
    expect(api.calls[0]).toBe('catalog:prod');
    expect(api.calls.some(c => c.startsWith('schemas:prod'))).toBe(true);
  });
});

describe('CA-L3-07 / CA-L3-08 erreurs', () => {
  it('affiche l’erreur sur le noeud et « Réessayer » relance l’appel', async () => {
    const { api, model } = make();
    await model.setConnection('prod');
    api.failNext = apiError('CONNECTION_FAILED', 'réseau');
    await model.toggle('s:public');
    const node = model.nodes.get('s:public')!;
    expect(node.status).toBe('error');
    expect(node.error?.message).toBe('réseau');
    await model.retry('s:public');
    expect(node.status).toBe('loaded');
    expect(labelsOf(model)).toContain('clients');
  });

  it('AUTH_FAILED : « Reconnecter » appelle close puis recharge', async () => {
    const { api, model } = make();
    await model.setConnection('prod');
    api.failNext = apiError('AUTH_FAILED');
    await model.toggle('s:public');
    expect(model.nodes.get('s:public')!.error?.code).toBe('AUTH_FAILED');
    api.calls.length = 0;
    await model.reconnect('s:public');
    expect(api.calls).toEqual(['close:prod', 'objects:public:0']);
    expect(model.nodes.get('s:public')!.status).toBe('loaded');
  });

  it('AUTH_FAILED : « S’authentifier » ouvre la boite puis relance le niveau', async () => {
    const asked: string[] = [];
    const { api, model } = make(new FakeApi(), {
      authenticate: async (c: string) => {
        asked.push(c);
        return true;
      }
    });
    await model.setConnection('prod');
    api.failNext = apiError('AUTH_FAILED');
    await model.toggle('s:public');
    expect(model.canAuthenticate).toBe(true);
    api.calls.length = 0;
    await model.authenticate('s:public');
    expect(asked).toEqual(['prod']);
    expect(api.calls).toEqual(['objects:public:0']); // pas de close : la session est remplacee
    expect(model.nodes.get('s:public')!.status).toBe('loaded');
  });

  it('CA-L3-26 : une connexion refusée (AUTH_FAILED) ouvre la boîte d’authentification d’elle-même, une seule fois', async () => {
    const asked: string[] = [];
    const api = new FakeApi();
    const { model } = make(api, {
      authenticate: async (c: string) => {
        asked.push(c);
        return true;
      }
    });
    api.failNext = apiError('AUTH_FAILED');
    await model.setConnection('prod');
    await new Promise(r => setTimeout(r, 20));
    expect(asked).toEqual(['prod']);
    expect(model.rootStatus).toBe('loaded'); // relu après l'authentification
    // un nouvel échec plus tard rouvre la boîte (la précédente a réussi)
    api.failNext = apiError('AUTH_FAILED');
    await model.retry(null);
    await new Promise(r => setTimeout(r, 20));
    expect(asked).toEqual(['prod', 'prod']);
  });

  it('CA-L3-26 : boîte annulée ou échec persistant : pas de boucle, « Se connecter » reste', async () => {
    const asked: string[] = [];
    const api = new FakeApi();
    const { model } = make(api, {
      authenticate: async (c: string) => {
        asked.push(c);
        return false;
      }
    });
    api.failNext = apiError('AUTH_FAILED');
    await model.setConnection('prod');
    await new Promise(r => setTimeout(r, 20));
    expect(asked).toEqual(['prod']);
    expect(model.rootStatus).toBe('error');
    api.failNext = apiError('AUTH_FAILED');
    await model.retry(null); // réessayer à la main ne rouvre pas la boîte
    await new Promise(r => setTimeout(r, 20));
    expect(asked).toEqual(['prod']);
    expect(model.canAuthenticate).toBe(true);
  });

  it('CA-L3-26 : une autre erreur n’ouvre pas la boîte', async () => {
    const asked: string[] = [];
    const api = new FakeApi();
    const { model } = make(api, {
      authenticate: async (c: string) => {
        asked.push(c);
        return true;
      }
    });
    api.failNext = apiError('QUERY_FAILED');
    await model.setConnection('prod');
    await new Promise(r => setTimeout(r, 20));
    expect(asked).toEqual([]);
  });

  it('S’authentifier annule : rien n’est relance', async () => {
    const { api, model } = make(new FakeApi(), {
      authenticate: async () => false
    });
    await model.setConnection('prod');
    api.failNext = apiError('AUTH_FAILED');
    await model.toggle('s:public');
    api.calls.length = 0;
    await model.authenticate('s:public');
    expect(api.calls).toEqual([]);
    expect(model.nodes.get('s:public')!.status).toBe('error');
  });

  it('erreur de la racine : état dédié, puis relance', async () => {
    const api = new FakeApi();
    api.failNext = apiError('CONNECTION_FAILED');
    const { model } = make(api);
    await model.setConnection('prod');
    expect(model.rootStatus).toBe('error');
    await model.retry(null);
    expect(model.rootStatus).toBe('loaded');
  });
});

describe('CA-L3-09 clavier', () => {
  it('ouvre, descend, ouvre une table, la referme sans souris', async () => {
    const { model } = make();
    await model.setConnection('prod');
    model.select('s:public');
    await model.handleKey('ArrowRight'); // ouvre le schéma
    expect(model.nodes.get('s:public')!.expanded).toBe(true);
    await model.handleKey('ArrowRight'); // descend sur Tables
    expect(model.selectedId).toBe('g:public:table');
    await model.handleKey('ArrowDown'); // clients
    expect(model.selectedId).toBe('o:public:table:clients');
    await model.handleKey('ArrowRight'); // ouvre la table
    expect(model.nodes.get('o:public:table:clients')!.expanded).toBe(true);
    await model.handleKey('ArrowDown');
    expect(model.selectedId).toMatch(/^c:/);
    await model.handleKey('ArrowLeft'); // retour au parent
    expect(model.selectedId).toBe('o:public:table:clients');
    await model.handleKey('ArrowLeft'); // referme
    expect(model.nodes.get('o:public:table:clients')!.expanded).toBe(false);
  });

  it('Entrée ouvre/ferme et notifie les actions (lots 4+)', async () => {
    const { model } = make();
    const seen: string[] = [];
    model.onActivated(n => seen.push(n.id));
    await model.setConnection('prod');
    model.select('s:public');
    await model.handleKey('Enter');
    expect(model.nodes.get('s:public')!.expanded).toBe(true);
    expect(seen).toEqual(['s:public']);
  });

  it('les noeuds exposent leur chemin qualifié', async () => {
    const { model } = make();
    await model.setConnection('prod');
    await model.toggle('s:public');
    expect(model.nodes.get('o:public:view:vue_clients')!.path).toEqual({
      connection: 'prod',
      schema: 'public',
      object: 'vue_clients',
      kind: 'view'
    });
  });
});

describe('CA-L3-10 chargement lent', () => {
  it('le noeud passe en « loading » sans bloquer', async () => {
    const api = new FakeApi();
    const { model } = make(api);
    await model.setConnection('prod');
    api.delayMs = 50;
    const pending = model.toggle('s:public');
    expect(model.nodes.get('s:public')!.status).toBe('loading');
    expect(model.nodes.get('s:public')!.expanded).toBe(true);
    await pending;
    expect(model.nodes.get('s:public')!.status).toBe('loaded');
  });

  it('une réponse tardive d’une ancienne connexion est ignorée', async () => {
    const api = new FakeApi();
    const { model } = make(api);
    await model.setConnection('prod');
    api.delayMs = 40;
    const slow = model.toggle('s:public');
    api.delayMs = 0;
    await model.setConnection('dev');
    await slow;
    expect(model.connection).toBe('dev');
    expect(model.nodes.get('s:public')!.status).toBe('idle');
  });
});

describe('CA-L3-11 états vides', () => {
  it('schéma sans objet : état vide dédié', async () => {
    const { model } = make();
    await model.setConnection('prod');
    await model.toggle('s:ventes');
    const node = model.nodes.get('s:ventes')!;
    expect(node.status).toBe('loaded');
    expect(node.empty).toBe(true);
  });

  it('aucun schéma visible', async () => {
    const api = new FakeApi();
    api.schemas = [];
    const { model } = make(api);
    await model.setConnection('prod');
    expect(model.rootStatus).toBe('loaded');
    expect(model.rootChildren).toEqual([]);
  });
});

describe('portée et contexte du filtre (lot 3, EXG-L3-05, 11 à 15)', () => {
  const big = (n: number): IObjectItem[] =>
    Array.from({ length: n }, (_, i) => ({
      name: `t_${String(i).padStart(4, '0')}`,
      kind: 'table' as const,
      comment: null
    }));
  const flush = async () => {
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }
  };
  const tables = (m: TreeModel) =>
    m
      .visibleNodes()
      .filter(v => v.node.type === 'table')
      .map(v => v.node.label);

  it('CA-L3-12 : un seul type à la fois, ou tout', async () => {
    const { model } = make(undefined, { searchDelayMs: 1e9 });
    await model.setConnection('prod');
    await model.toggle('s:public');
    await model.toggle('o:public:table:clients');
    expect(model.scopeKind).toBe('all'); // défaut : tout
    expect(model.perimeter).toBe('all'); // défaut : tous les schémas
    model.setFilter('pub');
    expect(labelsOf(model)).toContain('public'); // schéma retenu par « Tout »
    model.setScopeKind('table');
    expect(labelsOf(model)).toEqual([]); // aucune table ne contient « pub »
    model.setFilter('clients');
    expect(tables(model)).toEqual(['clients']);
    expect(labelsOf(model)).not.toContain('vue_clients'); // Tables : pas les vues
    model.setScopeKind('view');
    expect(labelsOf(model)).toContain('vue_clients');
    expect(tables(model)).toEqual([]);
    model.setScopeKind('schema');
    model.setFilter('pub');
    expect(level1(model)).toEqual(['public']); // seule la liste des schémas est filtrée
    model.setScopeKind('column');
    model.setFilter('clients');
    expect(labelsOf(model)).toEqual([]); // les noms de tables ne comptent pas
    model.setFilter('nom');
    expect(tables(model)).toEqual(['clients']);
    expect(labelsOf(model)).toContain('nom');
    expect(labelsOf(model)).not.toContain('id');
  });

  it('CA-L3-13 : épingler un schéma le remonte dans une section à part', async () => {
    const { api, model, pins } = make(undefined, { searchDelayMs: 1e9 });
    api.objects.ventes = [{ name: 'factures', kind: 'table', comment: null }];
    await model.setConnection('prod');
    expect(model.pinned).toEqual([]);
    expect(model.visibleNodes().every(v => !v.section)).toBe(true); // rien d'épinglé : pas de section
    model.togglePin('ventes');
    const v = model.visibleNodes().filter(x => x.level === 1);
    expect(v.map(x => x.node.label)).toEqual(['ventes', 'public']);
    expect(v.map(x => x.section)).toEqual(['pinned', 'others']);
    expect(model.isPinned('ventes')).toBe(true);
    expect(pins.value).toEqual({ prod: ['ventes'] }); // mémorisé par connexion
    model.togglePin('inconnu'); // un schéma absent est ignoré
    expect(model.pinned).toEqual(['ventes']);
    model.togglePin('ventes'); // désépingler
    expect(level1(model)).toEqual(['public', 'ventes']);
    expect(pins.value).toEqual({});
  });

  it('CA-L3-14 : le périmètre « épinglés » limite le filtre aux schémas épinglés', async () => {
    const { api, model } = make(undefined, { searchDelayMs: 1e9 });
    api.objects.ventes = [{ name: 'factures', kind: 'table', comment: null }];
    await model.setConnection('prod');
    model.setPerimeter('pinned'); // rien d'épinglé : reste sur « tous »
    expect(model.perimeter).toBe('all');
    model.togglePin('public');
    model.setPerimeter('pinned');
    expect(model.perimeter).toBe('pinned');
    expect(level1(model)).toEqual(['public']); // sans saisie : seuls les épinglés
    model.setScopeKind('table');
    model.setFilter('c');
    await flush();
    expect(level1(model)).toEqual(['public']);
    expect(tables(model)).toEqual(['clients']);
    model.setFilter('fact'); // « factures » est dans un schéma non épinglé
    await flush();
    expect(tables(model)).toEqual([]);
    model.setPerimeter('all');
    await model.loadAll('ventes');
    expect(tables(model)).toEqual(['factures']); // hors périmètre « épinglés », trouvé avec « tous »
    model.setPerimeter('pinned');
    model.togglePin('public'); // plus rien d'épinglé : retour à « tous »
    expect(model.perimeter).toBe('all');
  });

  it('CA-L3-21 : la portée Schémas ne filtre pas le contenu des schémas', async () => {
    const { model } = make(undefined, { searchDelayMs: 1e9 });
    await model.setConnection('prod');
    expect(level1(model)).toEqual(['public', 'ventes']);
    await model.toggle('s:public'); // ouvert à la main
    model.setScopeKind('schema');
    model.setFilter('pub');
    expect(level1(model)).toEqual(['public']);
    expect(labelsOf(model)).toContain('clients'); // le contenu reste entier
    expect(labelsOf(model)).toContain('vue_clients');
    model.setFilter('ven');
    expect(level1(model)).toEqual(['ventes']);
    model.setFilter('pub');
    await model.toggle('s:public'); // refermé : rien ne le rouvre de lui-même
    expect(labelsOf(model)).toEqual(['public']);
  });

  it('CA-L3-25 : le droit de chaque schéma est gardé et le périmètre « écriture » ne liste que les schémas modifiables (E-06)', async () => {
    const { api, model } = make(undefined, { searchDelayMs: 1e9 });
    api.schemas = ['public', 'ventes', 'archives'];
    api.access = { public: 'read', ventes: 'write', archives: 'none' };
    await model.setConnection('prod');
    const access = (label: string) =>
      model.visibleNodes().find(v => v.node.label === label)?.node.access;
    expect(access('public')).toBe('read');
    expect(access('ventes')).toBe('write');
    expect(access('archives')).toBe('none');
    expect(model.writableSchemas()).toEqual(['ventes']);
    model.setPerimeter('write');
    expect(model.perimeter).toBe('write');
    expect(level1(model)).toEqual(['ventes']);
    expect(model.contextSchemas()).toEqual(['ventes']); // la recherche serveur est limitée à ces schémas
    model.togglePin('ventes'); // une épingle n'annule pas le périmètre
    expect(model.perimeter).toBe('write');
    model.togglePin('ventes');
    model.setPerimeter('all');
    expect(level1(model)).toEqual(['public', 'ventes', 'archives']);
  });
  it('CA-L33-02 : le périmètre « schéma courant » suit le schéma sélectionné (D-136)', async () => {
    const { model } = make(undefined, { searchDelayMs: 1e9 });
    await model.setConnection('prod');
    expect(model.currentSchema()).toBeNull();
    model.setPerimeter('current'); // rien de sélectionné : refusé
    expect(model.perimeter).toBe('all');
    model.select('s:ventes');
    expect(model.currentSchema()).toBe('ventes');
    model.setPerimeter('current');
    expect(model.perimeter).toBe('current');
    expect(level1(model)).toEqual(['ventes']);
    expect(model.contextSchemas()).toEqual(['ventes']);
    model.select('s:public'); // la sélection change de schéma : le filtre suit
    expect(level1(model)).toEqual(['public']);
    expect(model.contextSchemas()).toEqual(['public']);
    model.togglePin('public'); // une épingle ne crée pas de section dans ce périmètre
    expect(model.visibleNodes().every(v => !v.section)).toBe(true);
    model.select(null); // sélection effacée : le dernier schéma reste
    expect(model.contextSchemas()).toEqual(['public']);
    model.setPerimeter('all');
    expect(level1(model)).toContain('ventes');
  });
  it('CA-L3-25 : sans schéma modifiable (droits inconnus), le périmètre « écriture » est refusé', async () => {
    const { model } = make(undefined, { searchDelayMs: 1e9 });
    await model.setConnection('prod');
    expect(model.writableSchemas()).toEqual([]);
    model.setPerimeter('write');
    expect(model.perimeter).toBe('all');
  });
  it('CA-L3-24 : un schéma épinglé déplié garde sa section jusque dans ses enfants (R-01)', async () => {
    const { model } = make(undefined, { searchDelayMs: 1e9 });
    await model.setConnection('prod');
    model.togglePin('ventes');
    model.togglePin('public');
    await model.toggle('s:public'); // premier épinglé déplié
    const v = model.visibleNodes();
    expect(v.length).toBeGreaterThan(2);
    expect(v.every(x => x.section === 'pinned')).toBe(true);
    // un en-tête de section par rupture de section (règle de TreeView) : un seul « pinned »
    const headings = v.filter((x, i) => x.section !== v[i - 1]?.section);
    expect(headings.map(x => x.section)).toEqual(['pinned']);
  });
  it('CA-L3-22 : les schémas épinglés restent en tête et conservent leur contenu', async () => {
    const { model } = make(undefined, { searchDelayMs: 1e9 });
    await model.setConnection('prod');
    await model.toggle('s:public');
    model.togglePin('ventes');
    expect(level1(model)).toEqual(['ventes', 'public']);
    model.setScopeKind('schema');
    model.setFilter('pub');
    expect(level1(model)).toEqual(['public']);
    expect(labelsOf(model)).toContain('clients'); // contenu non filtré
    model.setFilter('');
    model.togglePin('public');
    expect(model.pinned).toEqual(['ventes', 'public']);
    expect(model.pinnedSchemas()).toEqual(['public', 'ventes']); // ordre de la liste
  });

  it('CA-L3-23 : les portées Tables et Vues ne filtrent pas les colonnes', async () => {
    const { api, model } = make(undefined, { searchDelayMs: 1e9 });
    api.columns['public.vue_clients'] = [
      { name: 'ref', type: 'int', nullable: false, position: 1 },
      { name: 'libelle', type: 'varchar(20)', nullable: true, position: 2 }
    ];
    await model.setConnection('prod');
    await model.toggle('s:public');
    await model.toggle('o:public:table:clients');
    model.setScopeKind('table');
    model.setFilter('clients');
    expect(tables(model)).toEqual(['clients']);
    expect(labelsOf(model)).toContain('id'); // table ouverte : colonnes entières
    expect(labelsOf(model)).toContain('nom');
    await model.toggle('o:public:table:clients'); // refermée : rien ne la rouvre
    expect(labelsOf(model)).not.toContain('id');
    model.setScopeKind('view');
    model.setFilter('vue');
    await model.toggle('o:public:view:vue_clients');
    expect(labelsOf(model)).toContain('vue_clients');
    expect(labelsOf(model)).toContain('ref'); // colonnes de la vue ouverte, non filtrées
    expect(labelsOf(model)).toContain('libelle');
    model.setScopeKind('column'); // la portée Colonnes, elle, filtre
    model.setFilter('nom');
    expect(labelsOf(model)).toContain('nom');
    expect(labelsOf(model)).not.toContain('id');
  });

  it('les épingles sont propres à la connexion et retirées si le schéma disparaît', async () => {
    const { api, model } = make();
    await model.setConnection('prod');
    model.togglePin('ventes');
    model.togglePin('public');
    api.schemas = ['public'];
    await model.refreshAll();
    expect(model.pinned).toEqual(['public']);
    await model.setConnection('dev');
    expect(model.pinned).toEqual([]);
    expect(model.perimeter).toBe('all');
    await model.setConnection('prod');
    expect(model.pinned).toEqual(['public']); // retrouvées au retour
    model.applyPins({ prod: ['inconnu'] });
    expect(model.pinned).toEqual([]); // schéma inexistant ignoré
    model.applyPins({ prod: ['public'] }); // réglage modifié à la main
    expect(model.pinned).toEqual(['public']);
    model.applyPins({});
    expect(model.pinned).toEqual([]);
  });

  it('CA-L3-15 : charge tout le schéma (3 pages) avec progression', async () => {
    const { api, model } = make(undefined, { searchDelayMs: 1e9 });
    api.objects.public = big(450);
    await model.setConnection('prod');
    model.togglePin('public');
    model.setPerimeter('pinned');
    model.setFilter('t_0449');
    await flush();
    await flush();
    expect(api.calls.filter(c => c.startsWith('objects:public'))).toEqual([
      'objects:public:0',
      'objects:public:200',
      'objects:public:400'
    ]);
    expect(tables(model)).toEqual(['t_0449']);
    expect(model.loadingAll).toBeNull();
    expect(model.loadCapped).toBe(false);
  });

  it('CA-L3-16 : colonnes avec contexte — tables concernées dépliées', async () => {
    const { api, model } = make(undefined, { searchDelayMs: 0 });
    api.columnItems = [
      {
        schema: 'public',
        object: 'clients',
        kind: 'table',
        column: 'nom',
        type: 'varchar(80)',
        position: 2
      }
    ];
    await model.setConnection('prod');
    model.togglePin('public');
    model.setPerimeter('pinned');
    model.setScopeKind('column');
    model.setFilter('nom');
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 1));
    }
    expect(api.calls).toContain('searchColumns:public');
    expect(tables(model)).toEqual(['clients']);
    expect(labelsOf(model)).toContain('nom');
    expect(labelsOf(model)).not.toContain('id');
    expect(labelsOf(model)).not.toContain('vue_clients');
    expect(model.columnsOverflow).toBe(false);
  });

  it('CA-L3-17 : colonnes sans contexte — liste globale et reveal', async () => {
    const { api, model } = make(undefined, { searchDelayMs: 0 });
    api.columnItems = [
      {
        schema: 'public',
        object: 'clients',
        kind: 'table',
        column: 'nom',
        type: 'varchar(80)',
        position: 2
      }
    ];
    await model.setConnection('prod');
    model.setScopeKind('column');
    model.setFilter('nom');
    for (let i = 0; i < 10; i++) {
      await new Promise(r => setTimeout(r, 1));
    }
    expect(api.calls).toContain('searchColumns:*');
    expect(api.calls).not.toContain('search');
    expect(model.columnResults).toHaveLength(1);
    await model.reveal({ schema: 'public', name: 'clients', kind: 'table' });
    expect(model.selectedId).toBe('o:public:table:clients');
  });

  it('CA-L3-18 : erreur serveur — message conservé, filtre local actif, réessai', async () => {
    const { api, model } = make(undefined, { searchDelayMs: 0 });
    await model.setConnection('prod');
    await model.toggle('s:public');
    api.failNext = apiError('QUERY_FAILED', 'syntax error at or near "schema"');
    model.setFilter('cli');
    for (let i = 0; i < 10; i++) {
      await new Promise(r => setTimeout(r, 1));
    }
    expect(model.searchStatus).toBe('error');
    expect(model.searchError?.message).toContain('syntax error');
    expect(tables(model)).toEqual(['clients']); // filtre local toujours actif
    api.searchItems = [{ schema: 'public', name: 'clients', kind: 'table' }];
    model.retrySearch();
    for (let i = 0; i < 10; i++) {
      await new Promise(r => setTimeout(r, 1));
    }
    expect(model.searchStatus).toBe('done');
    expect(model.searchResults).toHaveLength(1);
  });
});

describe('CA-L3-19 actualisation complète (P-01, P-02)', () => {
  it('un nouveau schéma apparaît même quand une table est sélectionnée ; l’état ouvert est gardé', async () => {
    const { api, model } = make();
    await model.setConnection('prod');
    await model.toggle('s:public');
    await model.toggle('o:public:table:clients');
    model.select('o:public:table:clients');
    api.schemas = ['public', 'ventes', 'nouveau'];
    api.objects.nouveau = [{ name: 'neuve', kind: 'table', comment: null }];
    api.objects.public = [
      ...api.objects.public,
      { name: 'ajoutee', kind: 'table', comment: null }
    ];
    api.columns['public.clients'] = [
      ...api.columns['public.clients'],
      { name: 'ville', type: 'varchar(40)', nullable: true, position: 3 }
    ];
    await model.refreshAll();
    expect(model.rootChildren).toEqual(['s:public', 's:ventes', 's:nouveau']);
    expect(model.selectedId).toBe('o:public:table:clients');
    expect(model.nodes.get('s:public')!.expanded).toBe(true);
    expect(model.nodes.get('o:public:table:clients')!.expanded).toBe(true);
    expect(labelsOf(model)).toContain('ajoutee');
    expect(labelsOf(model)).toContain('ville');
    expect(labelsOf(model)).toContain('nouveau');
  });

  it('les objets et schémas disparus sont retirés, la sélection devenue invalide aussi', async () => {
    const { api, model } = make();
    await model.setConnection('prod');
    await model.toggle('s:public');
    model.select('o:public:table:clients');
    api.objects.public = [{ name: 'vue_clients', kind: 'view', comment: null }];
    await model.refreshAll();
    expect(model.nodes.has('o:public:table:clients')).toBe(false);
    expect(model.selectedId).toBeNull();
    api.schemas = ['public'];
    await model.refreshAll();
    expect(model.rootChildren).toEqual(['s:public']);
  });

  it('prévient les abonnés (vidage des caches d’auto-complétion) et reste sans effet sans connexion', async () => {
    const { model } = make();
    let calls = 0;
    model.onRefreshed(() => calls++);
    await model.refreshAll(); // pas de connexion
    expect(calls).toBe(0);
    await model.setConnection('prod');
    await model.refreshAll();
    expect(calls).toBe(1);
  });

  it('une erreur sur un schéma n’empêche pas l’actualisation des autres', async () => {
    const { api, model } = make();
    await model.setConnection('prod');
    await model.toggle('s:public');
    api.failNext = apiError('CONNECTION_FAILED', 'réseau');
    await model.refreshAll(); // la lecture des schémas échoue
    expect(model.rootStatus).toBe('error');
    await model.refreshAll();
    expect(model.rootStatus).toBe('loaded');
  });
});

describe('CA-L19-08 menu État du catalogue', () => {
  it('s’ouvre en demandant la taille, se ferme, et se ferme au changement de connexion', async () => {
    const { api, model } = make();
    await model.init();
    await model.setConnection('prod');
    expect(model.catalogDetails.open).toBe(false);
    api.statusCalls.length = 0;
    await model.openCatalogDetails();
    expect(api.statusCalls).toEqual([true]);
    expect(model.catalogDetails.open).toBe(true);
    expect(model.catalogDetails.status?.sizeBytes).toBe(4096);
    model.closeCatalogDetails();
    expect(model.catalogDetails.open).toBe(false);
    await model.openCatalogDetails();
    await model.setConnection('dev');
    expect(model.catalogDetails.open).toBe(false);
  });
});

describe('CA-L21-05 voyant des schémas aux colonnes en cache', () => {
  it('suit la liste du statut et se met à jour à l’ouverture d’un schéma', async () => {
    const { api, model } = make();
    await model.init();
    await model.setConnection('prod');
    expect(model.columnsCached('public')).toBe(false);
    api.cachedSchemas = ['public'];
    api.statusCalls.length = 0;
    await model.expand('s:public');
    await model.loadCatalogStatus();
    expect(api.statusCalls.length).toBeGreaterThan(0);
    expect(model.columnsCached('public')).toBe(true);
    expect(model.columnsCached('ventes')).toBe(false);
  });
});

describe('CA-L21-07 icône d’actualisation d’un schéma', () => {
  it('le schéma est signalé pendant l’actualisation, puis retiré, même en cas d’erreur', async () => {
    const { api, model } = make();
    await model.setConnection('prod');
    let release: () => void = () => undefined;
    const gate = new Promise<void>(r => (release = r));
    api.refreshSchemaCatalog = async () => {
      await gate;
      return { status: 'ready', loadedAt: null, expiresAt: null, counts: null };
    };
    const running = model.refreshSchema('public');
    expect(model.refreshingSchemas.has('public')).toBe(true);
    release();
    await running;
    expect(model.refreshingSchemas.has('public')).toBe(false);
    api.refreshSchemaCatalog = async () => {
      throw new Error('boom');
    };
    await model.refreshSchema('public');
    expect(model.refreshingSchemas.size).toBe(0);
    expect(model.catalogStatusError).not.toBeNull();
  });
});

describe('CA-L22-08 : état du ticket Kerberos sous la connexion', () => {
  const ticketOk = {
    available: true,
    reason: null,
    state: 'ok',
    principal: 'alice@EXEMPLE.TEST',
    expiresInS: 36000,
    renewalFailed: false
  };

  afterEach(() => {
    jest.useRealTimers();
  });

  it('CA-L22-08 : l’état est lu au choix de la connexion puis chaque minute', async () => {
    jest.useFakeTimers();
    const api = new FakeApi();
    api.ticket = ticketOk;
    const { model } = make(api);
    await model.setConnection('prod');
    expect(api.ticketCalls).toBe(1);
    expect(model.ticket?.state).toBe('ok');
    await jest.advanceTimersByTimeAsync(60_000);
    expect(api.ticketCalls).toBe(2);
    await jest.advanceTimersByTimeAsync(60_000);
    expect(api.ticketCalls).toBe(3);
    model.dispose();
    await jest.advanceTimersByTimeAsync(120_000);
    expect(api.ticketCalls).toBe(3); // la fermeture du panneau arrête la relecture
  });

  it('CA-L22-08 : sans Kerberos sur le serveur, rien n’est relu', async () => {
    jest.useFakeTimers();
    const api = new FakeApi();
    const { model } = make(api);
    await model.setConnection('prod');
    expect(api.ticketCalls).toBe(1);
    await jest.advanceTimersByTimeAsync(300_000);
    expect(api.ticketCalls).toBe(1);
    model.dispose();
  });

  it('CA-L22-08 : changer de connexion relance la lecture et efface l’ancien état', async () => {
    jest.useFakeTimers();
    const api = new FakeApi();
    api.ticket = ticketOk;
    const { model } = make(api);
    await model.setConnection('prod');
    api.ticket = { ...ticketOk, state: 'absent', expiresInS: 0 };
    await model.setConnection('dev');
    expect(api.ticketCalls).toBe(2);
    expect(model.ticket?.state).toBe('absent');
    await model.setConnection('');
    expect(model.ticket).toBeNull();
    await jest.advanceTimersByTimeAsync(120_000);
    expect(api.ticketCalls).toBe(2);
    model.dispose();
  });

  it('CA-L22-08 : une erreur de lecture n’affiche rien et la lecture reprend', async () => {
    jest.useFakeTimers();
    const api = new FakeApi();
    api.ticket = new Error('réseau coupé');
    const { model } = make(api);
    await model.setConnection('prod');
    expect(model.ticket).toBeNull();
    api.ticket = ticketOk;
    await jest.advanceTimersByTimeAsync(60_000);
    expect(model.ticket?.state).toBe('ok');
    model.dispose();
  });

  it('CA-L22-08 : « Se connecter » ouvre la boîte puis relit l’état', async () => {
    jest.useFakeTimers();
    const api = new FakeApi();
    api.ticket = { ...ticketOk, state: 'absent', expiresInS: null };
    const asked: string[] = [];
    const { model } = make(api, {
      authenticate: async (c: string) => {
        asked.push(c);
        api.ticket = ticketOk;
        return true;
      }
    });
    await model.setConnection('prod');
    expect(model.ticket?.state).toBe('absent');
    await model.signIn();
    expect(asked).toEqual(['prod']);
    expect(model.ticket?.state).toBe('ok');
    model.dispose();
  });

  it('CA-L22-08 : « Se connecter » annulé ne relit rien', async () => {
    jest.useFakeTimers();
    const api = new FakeApi();
    api.ticket = { ...ticketOk, state: 'absent', expiresInS: null };
    const { model } = make(api, { authenticate: async () => false });
    await model.setConnection('prod');
    const before = api.ticketCalls;
    await model.signIn();
    expect(api.ticketCalls).toBe(before);
    model.dispose();
  });
});

describe('CA-L32-04 grand schéma (3500 vues)', () => {
  it('ouvre, filtre et recalcule la vue aplatie en un temps borné', async () => {
    const api = new FakeApi();
    api.objects.public = Array.from({ length: 3500 }, (_, i) => ({
      name: `vue_${i}`,
      kind: 'view' as const,
      comment: null
    }));
    const { model } = make(api, { pageSize: 500 });
    await model.setConnection('prod');
    let t = Date.now();
    await model.loadAll('public');
    await model.toggle('s:public');
    const opened = Date.now() - t;
    t = Date.now();
    model.setFilter('vue_1');
    const count = model.visibleNodes().length;
    for (let i = 0; i < 20; i++) {
      model.visibleNodes(); // memorisé : pas de recalcul sans changement
    }
    const filtered = Date.now() - t;
    expect(count).toBeGreaterThan(1000);
    expect(opened).toBeLessThan(3000);
    expect(filtered).toBeLessThan(1000);
    // la même instance est rendue tant que rien ne change
    expect(model.visibleNodes()).toBe(model.visibleNodes());
    const before = model.visibleNodes();
    model.setFilter('vue_12');
    expect(model.visibleNodes()).not.toBe(before); // un changement recalcule
  });
});

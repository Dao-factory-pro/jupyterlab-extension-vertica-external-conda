import { ActionsController, IControllerDeps } from '../actions/controller';
import { ApiError, IColumn, IExplorerApi, IObjectsPage } from '../api';
import { TreeModel } from '../tree/model';

class Api implements IExplorerApi {
  async listConnections() {
    return ['c'];
  }
  async listSchemas() {
    return [{ name: 'public' }];
  }
  async listObjects(): Promise<IObjectsPage> {
    return {
      items: [{ name: 'clients', kind: 'table', comment: null }],
      offset: 0,
      limit: 200,
      hasMore: false
    };
  }
  async listColumns(): Promise<IColumn[]> {
    return ['id', 'nom', 'ville', 'age'].map((name, i) => ({
      name,
      type: 'int',
      nullable: true,
      position: i + 1
    }));
  }
  async search() {
    return [];
  }
  async searchColumns() {
    return [];
  }
  async objectInfo() {
    return { kind: 'table' as const, temporary: false, createdAt: null };
  }
  async refreshSchemaCatalog(): Promise<any> {
    return { status: 'ready', loadedAt: null, expiresAt: null, counts: null };
  }
  async getCatalogStatus(): Promise<any> {
    return { status: 'ready', loadedAt: null, expiresAt: null, counts: null };
  }
  async refreshCatalog(): Promise<any> {
    return { status: 'ready', loadedAt: null, expiresAt: null, counts: null };
  }
  async getAuthInfo(): Promise<any> {
    return null;
  }
  async getKerberosTicket(): Promise<any> {
    return null;
  }
  async authenticate(): Promise<{ method: string }> {
    return { method: 'password' };
  }
  async closeConnection() {
    /* rien */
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
void ApiError;

async function setup(deps: Partial<IControllerDeps> = {}) {
  const model = new TreeModel({
    api: new Api(),
    pageSize: 200,
    includeSystem: false,
    defaultConnection: ''
  });
  await model.setConnection('c');
  await model.toggle('s:public');
  await model.toggle('o:public:table:clients');
  const inserted: string[] = [];
  const blocks: string[] = [];
  const copied: string[] = [];
  const notes: string[] = [];
  let action: 'insert' | 'copy' = 'insert';
  const sqlInserted: string[] = [];
  let sqlOpen = true;
  const previews: string[] = [];
  const full: IControllerDeps = {
    getTarget: () => ({
      replaceSelection: t => void inserted.push(t),
      insertBlock: t => void blocks.push(t),
      describe: () => 'analyse.ipynb, cellule 3'
    }),
    copyToClipboard: async t => void copied.push(t),
    notify: (kind, message) => void notes.push(`${kind}:${message}`),
    getDoubleClickAction: () => action,
    openPreview: id => void previews.push(id),
    insertInSql: t => {
      if (sqlOpen) {
        sqlInserted.push(t);
      }
      return sqlOpen;
    },
    buildSelect: async () => 'SELECT\n    "id"\nFROM "public"."clients"',
    ...deps
  };
  const controller = new ActionsController(model, full);
  return {
    model,
    controller,
    inserted,
    blocks,
    copied,
    notes,
    previews,
    sqlInserted,
    setSql: (open: boolean) => (sqlOpen = open),
    setAction: (a: 'insert' | 'copy') => (action = a)
  };
}

const col = (n: string) =>
  `c:o:public:table:clients:${['id', 'nom', 'ville', 'age'].indexOf(n) + 1}:${n}`;

describe('CA-L4-05 CA-L4-06 insertion et double-clic', () => {
  it('insère le nom qualifié d’une table', async () => {
    const { controller, inserted } = await setup();
    await controller.run('insert-name', { nodeId: 'o:public:table:clients' });
    expect(inserted).toEqual(['public.clients']);
  });

  it('CA-L26-02 : le double-clic insère le nom partout, sans ouvrir d’aperçu', async () => {
    const { controller, inserted, previews, model } = await setup();
    await controller.doubleClick('o:public:table:clients');
    const column = Array.from(model.nodes.values()).find(
      n => n.type === 'column' && n.label === 'nom'
    )!;
    await controller.doubleClick(column.id);
    expect(previews).toEqual([]);
    expect(inserted).toEqual(['public.clients', 'nom']);
  });

  it('CA-L26-03 : Alt + double-clic ouvre l’aperçu d’une table ; Ctrl + Alt l’insère dans l’éditeur SQL', async () => {
    const { controller, inserted, previews, sqlInserted, setSql, notes } =
      await setup();
    await controller.doubleClick('o:public:table:clients', { alt: true });
    expect(previews).toEqual(['o:public:table:clients']);
    await controller.doubleClick('o:public:table:clients', {
      alt: true,
      ctrl: true
    });
    expect(sqlInserted).toEqual(['public.clients']);
    expect(inserted).toEqual([]);
    setSql(false);
    await controller.doubleClick('o:public:table:clients', {
      alt: true,
      ctrl: true
    });
    expect(notes[notes.length - 1]).toContain('warning:');
    // Alt sur un schéma : simple insertion
    await controller.doubleClick('s:public', { alt: true });
    expect(inserted).toEqual(['public']);
  });

  it('CA-L26-01 : le glisser dépose les noms, séparés par des virgules pour plusieurs colonnes', async () => {
    const { controller, model } = await setup();
    expect(controller.dragText('o:public:table:clients')).toBe(
      'public.clients'
    );
    expect(controller.dragText('s:public')).toBe('public');
    const id = col('id');
    const nom = col('nom');
    model.select(id);
    model.toggleSelect(nom);
    expect(controller.dragText(nom)).toBe('id, nom');
    // Une ligne hors de la sélection : seule elle est déposée.
    expect(controller.dragText('o:public:table:clients')).toBe(
      'public.clients'
    );
  });

  it('le double-clic insère avec doubleClickAction = insert et copie si = copy', async () => {
    const { controller, inserted, copied, setAction } = await setup();
    await controller.doubleClick('o:public:table:clients');
    expect(inserted).toEqual(['public.clients']);
    setAction('copy');
    await controller.doubleClick('o:public:table:clients');
    expect(copied).toEqual(['public.clients']);
    expect(inserted).toHaveLength(1);
  });

  it('CA-L4-06 : le double-clic sur un schéma insère (ou copie) son nom, il ne l’épingle pas', async () => {
    const { controller, inserted, copied, previews, setAction, model } =
      await setup();
    await controller.doubleClick('s:public');
    expect(inserted).toEqual(['public']);
    setAction('copy');
    await controller.doubleClick('s:public');
    expect(copied).toEqual(['public']);
    expect(previews).toEqual([]);
    expect(model.pinned).toEqual([]); // rien n'est épinglé
  });

  it('le double-clic du modèle ne déplie pas le noeud', async () => {
    const { model } = await setup();
    const seen: string[] = [];
    model.onDoubleClick(n => seen.push(n.id));
    const table = model.nodes.get('o:public:table:clients')!;
    table.expanded = false;
    model.doubleClick('o:public:table:clients');
    expect(seen).toEqual(['o:public:table:clients']);
    expect(table.expanded).toBe(false);
  });
});

describe('CA-L4-07 CA-L4-08 sélection multiple de colonnes', () => {
  it('trois colonnes sélectionnées dans le désordre : ordre de position', async () => {
    const { model, controller, inserted } = await setup();
    model.select(col('ville'));
    model.toggleSelect(col('id'));
    model.toggleSelect(col('nom'));
    await controller.run('insert-name');
    expect(inserted).toEqual(['id, nom, ville']);
  });

  it('Maj+clic sélectionne la plage', async () => {
    const { model } = await setup();
    model.select(col('id'));
    model.selectRange(col('ville'));
    expect(model.selectedIds).toHaveLength(3);
  });

  it('une colonne d’une autre table ou un autre type remplace la sélection', async () => {
    const { model } = await setup();
    model.select(col('id'));
    model.toggleSelect(col('nom'));
    expect(model.selectedIds).toHaveLength(2);
    model.toggleSelect('o:public:table:clients'); // la table, pas une colonne
    expect(model.selectedIds).toEqual(['o:public:table:clients']);
  });

  it('Ctrl+clic sur une colonne d’une autre table remplace la sélection', async () => {
    const { model } = await setup();
    model.select(col('id'));
    // fausse seconde table : même type colonne, parent différent
    const other = {
      ...model.nodes.get(col('nom'))!,
      id: 'c:autre:1:x',
      parentId: 'o:autre'
    };
    model.nodes.set(other.id, other);
    model.toggleSelect(other.id);
    expect(model.selectedIds).toEqual(['c:autre:1:x']);
  });
});

describe('CA-L4-09 CA-L4-10 repli presse-papiers et notifications', () => {
  it('sans cible active : copie et notifie que c’est une copie', async () => {
    const { controller, copied, notes } = await setup({
      getTarget: () => null
    });
    await controller.run('insert-name', { nodeId: 'o:public:table:clients' });
    expect(copied).toEqual(['public.clients']);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/^warning:.*presse-papiers.*public\.clients/);
  });

  it('chaque copie ou insertion notifie brièvement', async () => {
    const { controller, notes } = await setup();
    await controller.run('copy-name', { nodeId: 'o:public:table:clients' });
    await controller.run('insert-name', { nodeId: 'o:public:table:clients' });
    expect(notes).toEqual([
      'info:Copié : clients',
      'info:Inséré dans analyse.ipynb, cellule 3 : public.clients'
    ]);
  });

  it('une action inapplicable ne fait rien', async () => {
    const { controller, copied, notes } = await setup();
    expect(
      await controller.run('copy-qualified-name', { nodeId: 's:public' })
    ).toBe(false);
    expect(copied).toEqual([]);
    expect(notes).toEqual([]);
  });
});

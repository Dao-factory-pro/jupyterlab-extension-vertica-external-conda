import { ActionsController, IControllerDeps } from '../actions/controller';
import {
  canSubmit,
  initialForm,
  limitError,
  limitValue,
  selectedColumns,
  setAll,
  toggleColumn
} from '../actions/select-form';
import { applyTemplate, validateTemplate } from '../actions/template';
import { ApiError, IColumn } from '../api';
import { TreeModel } from '../tree/model';

const SQL = 'SELECT\n    "id"\nFROM "public"."clients"\nLIMIT 100';

describe('CA-L5-08 gabarits d’insertion', () => {
  it('raw renvoie le SQL tel quel', () => {
    expect(applyTemplate('raw', SQL)).toBe(SQL);
    expect(validateTemplate('raw')).toBeNull();
  });

  it('%%sql\\n{sql} : ligne de magie puis le SQL', () => {
    // saisie avec la suite antislash-n (parametres) et avec un vrai saut de ligne
    expect(applyTemplate('%%sql\\n{sql}', SQL)).toBe(`%%sql\n${SQL}`);
    expect(applyTemplate('%%sql\n{sql}', SQL)).toBe(`%%sql\n${SQL}`);
  });

  it('gabarit utilisateur avec {sql} au milieu et caractères spéciaux', () => {
    expect(applyTemplate('vp.vDataFrame("""\n{sql}\n""")', SQL)).toBe(
      `vp.vDataFrame("""\n${SQL}\n""")`
    );
    expect(applyTemplate('{sql}', 'a $& b $1')).toBe('a $& b $1');
  });

  it('un gabarit sans {sql} est refusé avec un message', () => {
    expect(validateTemplate('SELECT 1')).toMatch(/\{sql\}/);
    expect(validateTemplate('')).not.toBeNull();
    expect(validateTemplate('x {sql} y')).toBeNull();
  });
});

const cols = (n: number): IColumn[] =>
  Array.from({ length: n }, (_, i) => ({
    name: `c${i}`,
    type: 'int',
    nullable: true,
    position: i + 1
  }));

describe('CA-L5-06 CA-L5-07 formulaire', () => {
  it('limite par défaut = selectDefaultLimit, « Sans limite » décoché, tout coché', () => {
    const form = initialForm(cols(3), 250);
    expect(form.limit).toBe('250');
    expect(form.unlimited).toBe(false);
    expect(selectedColumns(form)).toEqual(['c0', 'c1', 'c2']);
    expect(limitValue(form)).toBe(250);
    expect(canSubmit(form)).toBe(true);
  });

  it('décocher des colonnes les retire ; tout décocher désactive Insérer', () => {
    let form = initialForm(cols(3), 100);
    form = toggleColumn(form, 'c1');
    expect(selectedColumns(form)).toEqual(['c0', 'c2']);
    form = setAll(form, false);
    expect(selectedColumns(form)).toEqual([]);
    expect(canSubmit(form)).toBe(false);
    form = setAll(form, true);
    expect(canSubmit(form)).toBe(true);
  });

  it('limite invalide : 0, négatif, décimal, vide, texte', () => {
    for (const bad of ['0', '-1', '1.5', '', 'abc', '01']) {
      const form = { ...initialForm(cols(1), 100), limit: bad };
      expect(limitError(form)).not.toBeNull();
      expect(canSubmit(form)).toBe(false);
    }
  });

  it('« Sans limite » ignore le champ et envoie null', () => {
    const form = { ...initialForm(cols(1), 100), limit: 'zz', unlimited: true };
    expect(limitError(form)).toBeNull();
    expect(limitValue(form)).toBeNull();
    expect(canSubmit(form)).toBe(true);
  });
});

describe('CA-L5-10 table très large', () => {
  it('250 colonnes : formulaire immédiat, tout décocher fonctionne', () => {
    const start = Date.now();
    let form = initialForm(cols(250), 100);
    expect(form.columns).toHaveLength(250);
    form = setAll(form, false);
    expect(selectedColumns(form)).toHaveLength(0);
    expect(Date.now() - start).toBeLessThan(500);
  });
});

async function setup(overrides: Partial<IControllerDeps> = {}) {
  const model = new TreeModel({
    api: {
      listConnections: async () => ['c'],
      listSchemas: async () => [{ name: 'public' }],
      listObjects: async () => ({
        items: [{ name: 'clients', kind: 'table' as const, comment: null }],
        offset: 0,
        limit: 200,
        hasMore: false
      }),
      listColumns: async () => [],
      search: async () => [],
      searchColumns: async () => [],
      objectInfo: async () => ({
        kind: 'table' as const,
        temporary: false,
        createdAt: null
      }),
      closeConnection: async () => undefined,
      refreshSchemaCatalog: async () => ({
        status: 'ready',
        loadedAt: null,
        expiresAt: null,
        counts: null
      }),
      getCatalogStatus: async () => ({
        status: 'ready',
        loadedAt: null,
        expiresAt: null,
        counts: null
      }),
      refreshCatalog: async () => ({
        status: 'ready',
        loadedAt: null,
        expiresAt: null,
        counts: null
      }),
      getAuthInfo: async () => null as never,
      getKerberosTicket: async () => null as never,
      authenticate: async () => ({ method: 'password' }),
      buildSelect: async () => SQL,
      previewObject: async () => {
        throw new Error('non utilisé');
      },
      cancelExecution: async () => false,
      computeStats: async () => {
        throw new Error('non utilisé');
      },
      estimateRows: async () => null
    },
    pageSize: 200,
    includeSystem: false,
    defaultConnection: ''
  });
  await model.setConnection('c');
  await model.toggle('s:public');
  const inserted: string[] = []; // blocs : nouvelles cellules (EXG-L5-07)
  const names: string[] = [];
  const copied: string[] = [];
  const notes: string[] = [];
  const calls: unknown[][] = [];
  const deps: IControllerDeps = {
    getTarget: () => ({
      replaceSelection: t => void names.push(t),
      insertBlock: t => void inserted.push(t),
      describe: () => 'analyse.ipynb, cellule 4'
    }),
    copyToClipboard: async t => void copied.push(t),
    notify: (kind, m) => void notes.push(`${kind}:${m}`),
    getDoubleClickAction: () => 'insert',
    buildSelect: async (...args) => {
      calls.push(args);
      return SQL;
    },
    getSelectTemplate: () => 'raw',
    ...overrides
  };
  return {
    controller: new ActionsController(model, deps),
    inserted,
    names,
    copied,
    notes,
    calls
  };
}

describe('CA-L5-08 insertion avec gabarit', () => {
  it('insère le SQL brut dans la cellule active', async () => {
    const { controller, inserted, calls } = await setup();
    await controller.generateSelect(
      'o:public:table:clients',
      ['id'],
      100,
      'insert'
    );
    expect(inserted).toEqual([SQL]);
    expect(calls[0]).toEqual(['c', 'public', 'clients', ['id'], 100]);
  });

  it('applique %%sql\\n{sql}', async () => {
    const { controller, inserted } = await setup({
      getSelectTemplate: () => '%%sql\n{sql}'
    });
    await controller.generateSelect(
      'o:public:table:clients',
      [],
      null,
      'insert'
    );
    expect(inserted).toEqual([`%%sql\n${SQL}`]);
  });

  it('gabarit sans {sql} : message, repli sur raw', async () => {
    const { controller, inserted, notes } = await setup({
      getSelectTemplate: () => 'SELECT 1'
    });
    await controller.generateSelect('o:public:table:clients', [], 10, 'insert');
    expect(inserted).toEqual([SQL]);
    expect(notes[0]).toMatch(/^warning:.*\{sql\}/);
  });
});

describe('CA-L5-09 sans notebook actif', () => {
  it('copie le SQL et notifie', async () => {
    const { controller, copied, notes } = await setup({
      getTarget: () => null
    });
    await controller.generateSelect(
      'o:public:table:clients',
      ['id'],
      100,
      'insert'
    );
    expect(copied).toEqual([SQL]);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/^warning:.*presse-papiers/);
  });

  it('« Copier » copie même avec un notebook actif', async () => {
    const { controller, copied, inserted, notes } = await setup();
    await controller.generateSelect(
      'o:public:table:clients',
      ['id'],
      100,
      'copy'
    );
    expect(copied).toEqual([SQL]);
    expect(inserted).toEqual([]);
    expect(notes[0]).toMatch(/^info:SELECT copié/);
  });
});

describe('erreurs du backend', () => {
  it('notifie l’échec sans rien insérer', async () => {
    const { controller, inserted, copied, notes } = await setup({
      buildSelect: async () => {
        throw new ApiError(400, {
          code: 'INVALID_REQUEST',
          message: 'Colonne inconnue : x',
          detail: ''
        });
      }
    });
    const ok = await controller.generateSelect(
      'o:public:table:clients',
      ['x'],
      10,
      'insert'
    );
    expect(ok).toBe(false);
    expect(inserted).toEqual([]);
    expect(copied).toEqual([]);
    expect(notes[0]).toMatch(/^error:.*Colonne inconnue/);
  });
});

describe('CA-L5-13 nouvelle cellule sous la cellule active', () => {
  it('le SELECT est inséré comme bloc (nouvelle cellule), pas au curseur, et la notification dit où', async () => {
    const { controller, inserted, names, notes } = await setup();
    await controller.generateSelect(
      'o:public:table:clients',
      ['id'],
      100,
      'insert'
    );
    expect(inserted).toEqual([SQL]);
    expect(names).toEqual([]);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(
      /^info:SELECT inséré dans analyse\.ipynb, cellule 4 : SELECT/
    );
  });
});

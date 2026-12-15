import { planVerticaPy, verticapyAlias } from '../actions/verticapy';
import { ActionsController, IControllerDeps } from '../actions/controller';
import { TreeModel } from '../tree/model';

const base = { connection: 'prod', qualified: 'ventes.clients', limit: 100 };

describe('lot 28 : code VerticaPy', () => {
  it('CA-L28-01 : sans contexte, préparation puis corps', () => {
    const v = planVerticaPy('vdf', { ...base, above: '' });
    expect(v.setup).toBe('import verticapy as vp\nvp.connect("prod")');
    expect(v.body).toBe('vdf = vp.vDataFrame("ventes.clients")\nvdf');
    const m = planVerticaPy('magic', { ...base, above: 'x = 1' });
    expect(m.setup).toBe(
      'import verticapy as vp\nvp.connect("prod")\n%load_ext verticapy.sql'
    );
    expect(m.body).toBe('%%sql\nSELECT * FROM ventes.clients LIMIT 100;');
  });

  it('CA-L28-02 : tout est déjà présent au-dessus : pas de cellule de préparation', () => {
    const above =
      'import verticapy as vp\nvp.connect("prod")\n%load_ext verticapy.sql';
    expect(planVerticaPy('magic', { ...base, above }).setup).toBeNull();
    expect(planVerticaPy('vdf', { ...base, above }).setup).toBeNull();
    // seul le %load_ext manque pour la magic
    expect(
      planVerticaPy('magic', {
        ...base,
        above: 'import verticapy as vp\nvp.connect("prod")'
      }).setup
    ).toBe('%load_ext verticapy.sql');
  });

  it('CA-L28-03 : alias respecté, connexion différente = nouveau connect seul', () => {
    expect(verticapyAlias('import verticapy as v')).toBe('v');
    expect(verticapyAlias('import pandas')).toBeNull();
    const p = planVerticaPy('vdf', {
      ...base,
      above: 'import verticapy as v\nv.connect("test")'
    });
    expect(p.setup).toBe('v.connect("prod")');
    expect(p.body).toContain('v.vDataFrame(');
    // le dernier connect gagne : repasser sur « prod » après « test » le réécrit
    const q = planVerticaPy('vdf', {
      ...base,
      above: 'import verticapy as vp\nvp.connect("prod")\nvp.connect("test")'
    });
    expect(q.setup).toBe('vp.connect("prod")');
  });

  it('CA-L28-04 : insertion cellule par cellule dans un notebook, avertissement ailleurs', async () => {
    const model = new TreeModel({} as never);
    const id = 'o:ventes:table:clients';
    model.nodes.set(id, {
      id,
      type: 'table',
      label: 'clients',
      path: { connection: 'prod', schema: 'ventes', object: 'clients' }
    } as never);
    const blocks: string[] = [];
    const notes: string[] = [];
    let notebook = true;
    const deps = {
      getTarget: () =>
        notebook
          ? {
              replaceSelection: () => undefined,
              insertBlock: (t: string) => void blocks.push(t),
              describe: () => 'a.ipynb',
              codeAbove: () => ''
            }
          : {
              replaceSelection: () => undefined,
              insertBlock: () => undefined,
              describe: () => 'sql'
            },
      notify: (_k: string, m: string) => void notes.push(m)
    } as unknown as IControllerDeps;
    const c = new ActionsController(model, deps);
    expect(c.insertVerticaPy(id, 'vdf', 100)).toBe(true);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toContain('import verticapy as vp');
    expect(blocks[1]).toContain('vDataFrame');
    notebook = false;
    expect(c.insertVerticaPy(id, 'vdf', 100)).toBe(false);
    expect(blocks).toHaveLength(2);
    expect(notes[notes.length - 1]).toContain('notebook');
  });
});

import { ticketHover, ticketNeedsSignIn } from '../auth/ticket';
import { PreviewController } from '../preview/controller';

// Lecture de fichiers du dépôt : pas de types Node dans ce paquet, d'où le `require`.
declare const require: (name: string) => {
  readFileSync(file: string, enc: string): string;
};
declare const process: { cwd(): string };

const read = (...p: string[]): string =>
  require('fs').readFileSync(`${process.cwd()}/${p.join('/')}`, 'utf-8');

describe('lot 25', () => {
  it('CA-L25-01 : le crayon suit le nom du schéma', () => {
    const src = read('src', 'tree', 'TreeView.tsx');
    expect(src.indexOf('jp-VerticaExplorer-label')).toBeGreaterThan(-1);
    expect(src.indexOf('jp-VerticaExplorer-accessMark')).toBeGreaterThan(
      src.indexOf('className="jp-VerticaExplorer-label"')
    );
  });

  it('CA-L25-02 : pas de défilement horizontal, nom abrégé', () => {
    const css = read('style', 'base.css');
    const tree = /\.jp-VerticaExplorer-tree \{[^}]*\}/.exec(css)?.[0] ?? '';
    expect(tree).toContain('overflow-x: hidden');
    const label = /\.jp-VerticaExplorer-label \{[^}]*\}/.exec(css)?.[0] ?? '';
    expect(label).toContain('text-overflow: ellipsis');
  });

  it('CA-L25-03 : l’icône de colonne a trois points verticaux', () => {
    const src = read('src', 'icon.ts');
    const col = src.slice(src.indexOf("'vertica-explorer:column'"));
    expect(col.match(/<circle/g)).toHaveLength(3);
  });

  it('CA-L25-04 : ticket sain = survol avec la durée, sans bouton', () => {
    const ok = {
      state: 'ok',
      expiresInS: 3 * 3600 + 5 * 60,
      renewalFailed: false
    };
    expect(ticketNeedsSignIn(ok as never)).toBe(false);
    expect(ticketHover(ok as never)).toContain('3 h 05 min');
    const absent = { state: 'absent', expiresInS: 0, renewalFailed: false };
    expect(ticketNeedsSignIn(absent as never)).toBe(true);
  });

  it('CA-L25-05 : une vue n’est comptée qu’à la demande', async () => {
    let counts = 0;
    const make = (kind: string): PreviewController => {
      const api = {
        objectInfo: async () => ({ kind, temporary: false, createdAt: null }),
        estimateRows: async () => {
          counts += 1;
          return 7;
        }
      };
      return new PreviewController({
        api: api as never,
        target: { connection: 'c', schema: 's', object: 'o' },
        getTimeoutSeconds: () => 10,
        getMaxRows: () => 100
      });
    };
    const view = make('view');
    await view.loadInfo();
    expect(counts).toBe(0);
    expect(view.estimateStatus).toBe('idle');
    await view.estimate(true);
    expect(counts).toBe(1);
    expect(view.estimatedRows).toBe(7);
    await make('table').loadInfo();
    expect(counts).toBe(2);
  });

  it('CA-L25-06 : plus de réglage hideSystemSchemas', () => {
    const schema = JSON.parse(read('schema', 'plugin.json'));
    expect(schema.properties.hideSystemSchemas).toBeUndefined();
    expect(read('src', 'index.ts')).not.toContain('hideSystemSchemas');
  });

  it('CA-L26-04 : doubleClickAction = insert | copy, insert par défaut', () => {
    const schema = JSON.parse(read('schema', 'plugin.json'));
    const prop = schema.properties.doubleClickAction;
    expect(prop.oneOf.map((o: { const: string }) => o.const)).toEqual([
      'insert',
      'copy'
    ]);
    expect(prop.default).toBe('insert');
  });
});

declare const require: (name: string) => {
  readFileSync: (path: string, encoding: string) => string;
};
declare const process: { cwd: () => string };

const read = (...parts: string[]): string =>
  require('fs').readFileSync([process.cwd(), ...parts].join('/'), 'utf-8');

describe('lot 33 : panneau', () => {
  it('CA-L33-01 : la pastille Kerberos est à côté de la connexion, pas sous le catalogue', () => {
    const src = read('src', 'panel.tsx');
    const connection = src.indexOf('jp-VerticaExplorer-connectionRow');
    const dot = src.indexOf('<TicketDot model={model} />');
    const catalog = src.indexOf('<CatalogLine model={model} />');
    expect(connection).toBeGreaterThan(-1);
    expect(dot).toBeGreaterThan(connection);
    expect(dot).toBeLessThan(catalog);
    // Sans besoin de se connecter : plus de ligne sous la connexion.
    expect(src).not.toContain('jp-VerticaExplorer-ticket-dot');
    const css = read('style', 'base.css');
    expect(css).toContain('.jp-VerticaExplorer-ticketDot');
  });

  it('CA-L33-03 : « Filtrer sur » et « Chercher » ont la même présentation', () => {
    const src = read('src', 'panel.tsx');
    const rows = src.match(/className="jp-VerticaExplorer-filterRow"/g) ?? [];
    expect(rows).toHaveLength(2);
    expect(src).toContain('labels.scopeKindLabel');
    expect(src).toContain('value="current"');
    expect(src).not.toContain('jp-VerticaExplorer-contextRow');
    const css = read('style', 'base.css');
    expect(css).toContain('.jp-VerticaExplorer-filterRow');
  });

  it('CA-L33-04 : la ligne du catalogue est courte (mot, icône, heure) avec le texte complet au survol', () => {
    const src = read('src', 'panel.tsx');
    expect(src).toContain('labels.catalogShort');
    for (const icon of ["'✓'", "'⟳'", "'○'", "'⚠'", "'◐'"]) {
      expect(src).toContain(`icon = ${icon}`);
    }
    expect(src).toContain('aria-label={full}');
    expect(src).not.toContain('`${labels.catalogReady} · ${when}`');
  });
});

describe('D-139 : clic sur un résultat de recherche', () => {
  it("l'arbre fait défiler la ligne sélectionnée à l'écran", () => {
    const src = read('src', 'tree', 'TreeView.tsx');
    expect(src).toContain('[model.revealTick]');
    expect(src).toContain('scrollIntoView');
  });
});

import { expect, test } from '@jupyterlab/galata';

const PLUGIN_ID = 'jupyterlab-vertica-explorer:plugin';
const TAB = '.jp-SideBar .lm-TabBar-tab[data-id="vertica-explorer:panel"]';

test('CA-L0-02 : icône Vertica dans la barre latérale gauche, panneau « Vertica »', async ({
  page
}) => {
  const tab = page.locator(TAB);
  await expect(tab).toHaveCount(1);
  await tab.click();
  const panel = page.locator('#vertica-explorer\\:panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.jp-VerticaExplorer-title')).toHaveText(
    'Vertica'
  );
});

for (const theme of ['JupyterLab Light', 'JupyterLab Dark']) {
  test(`CA-L0-03 : panneau lisible en thème « ${theme} »`, async ({ page }) => {
    await page.theme.setTheme(theme);
    await page.locator(TAB).click();
    const panel = page.locator('#vertica-explorer\\:panel');
    await expect(panel).toBeVisible();
    // Le fond et le texte viennent des variables de thème : ils doivent différer.
    const [bg, fg] = await panel.evaluate(el => {
      const s = getComputedStyle(el);
      return [s.backgroundColor, s.color];
    });
    expect(bg).not.toEqual(fg);
    const dark = theme.includes('Dark');
    const lum = (c: string) => {
      const [r, g, b] = (c.match(/\d+(\.\d+)?/g) ?? ['0', '0', '0']).map(
        Number
      );
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    expect(lum(bg) < lum(fg)).toBe(dark);
  });
}

test('CA-L0-05 : paramètres présents avec leurs valeurs par défaut', async ({
  page
}) => {
  // Valeurs par défaut telles que servies par le registre de paramètres.
  const defaults = await page.evaluate(async id => {
    const app = (window as any).jupyterapp;
    const bundle = await app.serviceManager.settings.fetch(id);
    const props = bundle.schema.properties as Record<
      string,
      { default: unknown }
    >;
    return Object.fromEntries(
      Object.entries(props).map(([k, v]) => [k, v.default])
    );
  }, PLUGIN_ID);
  expect(defaults).toEqual({
    defaultConnection: '',
    hideSystemSchemas: true,
    pageSize: 200,
    doubleClickAction: 'preview',
    selectDefaultLimit: 100,
    selectInsertTemplate: 'raw',
    previewDefaultRows: 100,
    previewMaxRows: 1000,
    language: 'auto',
    sqlDefaultRows: 1000,
    sqlMaxRows: 10000,
    queryTimeoutSeconds: 1800,
    statsTimeoutSeconds: 120,
    statsSampleRows: 10000,
    statsMaxSampleRows: 10000000
  });

  // Et l'extension apparaît dans l'éditeur de paramètres de JupyterLab.
  await page.evaluate(() =>
    (window as any).jupyterapp.commands.execute('settingeditor:open')
  );
  await expect(page.getByText('Vertica Explorer').first()).toBeVisible();
});

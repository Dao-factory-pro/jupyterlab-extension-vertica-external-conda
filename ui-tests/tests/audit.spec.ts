import { expect, test } from '@jupyterlab/galata';
import type { Page } from '@playwright/test';

import { IMock, mockApi } from './mock-api';

test.use({ autoGoto: false });

const TAB = '.jp-SideBar .lm-TabBar-tab[data-id="vertica-explorer:panel"]';
const row = (page: Page, label: string) =>
  page.locator('[role="treeitem"]', { hasText: label }).first();

async function openTree(page: Page): Promise<IMock> {
  const mock = await mockApi(page);
  await page.goto();
  await page.locator(TAB).click();
  await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
  await row(page, 'public').click();
  await row(page, 'public').press('ArrowRight');
  await expect(row(page, 'clients')).toBeVisible();
  return mock;
}

async function preview(page: Page, table = 'clients') {
  await row(page, table).click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Prévisualiser', exact: true })
    .click();
  return page.locator('.jp-VerticaExplorer-previewWidget:visible');
}

async function newSql(page: Page) {
  await page.getByRole('button', { name: 'Nouvelle requête SQL' }).click();
  const tab = page.locator('.jp-VerticaExplorer-sqlTab:visible');
  await expect(tab).toBeVisible();
  return tab;
}

async function write(page: Page, text: string): Promise<void> {
  await page.locator('.jp-VerticaExplorer-sqlEditor .cm-content').click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
}

const clipboard = (page: Page): Promise<string> =>
  page.evaluate(() => navigator.clipboard.readText());

test('CA-L12-04 : accueil avant le choix d’une connexion, menu « ⋯ » de l’en-tête', async ({
  page
}) => {
  await mockApi(page);
  await page.goto();
  await page.locator(TAB).click();
  const body = page.locator('.jp-VerticaExplorer-body');
  await expect(body.locator('.jp-VerticaExplorer-welcome li')).toHaveCount(3);
  await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
  await expect(body.locator('.jp-VerticaExplorer-welcome')).toHaveCount(0);
  const more = page.getByRole('button', { name: 'Plus d’actions' });
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await expect(
    page.getByRole('menuitem', { name: 'Actualiser' })
  ).toBeVisible();
  await expect(
    page.getByRole('menuitem', { name: 'Reconnecter' })
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitem', { name: 'Reconnecter' })).toHaveCount(
    0
  );
});

test('CA-L12-05 : menu contextuel groupé par séparateurs ; la boîte SELECT a Insérer en principal et pas de « › » sur les cases', async ({
  page
}) => {
  await openTree(page);
  await row(page, 'clients').click({ button: 'right' });
  const menu = page.locator('.lm-Menu.jp-ContextMenu, .lm-Menu').last();
  await expect(menu).toBeVisible();
  expect(
    await menu.locator('.lm-Menu-item[data-type="separator"]').count()
  ).toBeGreaterThanOrEqual(2);
  await page.getByRole('menuitem', { name: /Générer un SELECT/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Générer un SELECT');
  // Pas d'indicateur « › » sur les lignes à cocher (A1).
  const mark = await dialog
    .locator('.jp-VerticaExplorer-columnItem')
    .first()
    .evaluate(el => getComputedStyle(el, '::after').content);
  expect(['none', 'normal']).toContain(mark);
  // Pied : Annuler, Copier, Insérer (principal) sur une ligne (D1).
  const footer = dialog.locator('.jp-VerticaExplorer-dialogFooter');
  await expect(footer.getByRole('button')).toHaveText([
    'Annuler',
    'Copier',
    'Insérer'
  ]);
  await expect(footer.getByRole('button', { name: 'Insérer' })).toHaveClass(
    /jp-VerticaExplorer-primaryBtn/
  );
  await footer.getByRole('button', { name: 'Annuler' }).click();
  await expect(dialog).toHaveCount(0);
  // Échap ferme aussi la boîte.
  await row(page, 'clients').click({ button: 'right' });
  await page.getByRole('menuitem', { name: /Générer un SELECT/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('CA-L12-06 : recherche : résultats groupés, terme en gras, Échap efface', async ({
  page
}) => {
  await openTree(page);
  const search = page.getByPlaceholder('Rechercher un objet…');
  await search.fill('clients');
  const region = page.getByRole('region', {
    name: 'Résultats dans tous les schémas'
  });
  await expect(region.getByText('Objets (1)')).toBeVisible();
  await expect(region.getByText('Colonnes (1)')).toBeVisible();
  await expect(
    region.locator('strong.jp-VerticaExplorer-match').first()
  ).toHaveText('clients');
  await expect(page.locator('.jp-VerticaExplorer-treeHint')).toBeVisible();
  await search.press('ArrowDown');
  await expect(
    region.locator('.jp-VerticaExplorer-result').first()
  ).toBeFocused();
  await search.focus();
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(region).toHaveCount(0);
});

test('CA-L12-07 : copie d’une cellule, d’une ligne, d’une colonne et d’une sélection', async ({
  page
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await openTree(page);
  const widget = await preview(page);
  await expect(widget.getByRole('table')).toBeVisible();
  const cell = (r: number, c: number) =>
    widget.locator(`[role="cell"][data-row="${r}"][data-col="${c}"]`);
  // Cellule : clic puis Ctrl+C.
  await cell(1, 1).click();
  await expect(cell(1, 1)).toHaveClass(/jp-mod-focus/);
  await page.keyboard.press('Control+c');
  await expect.poll(() => clipboard(page)).toBe('NULL'); // la chaîne « NULL » de la ligne 2
  // Flèches : étend la sélection (Maj) et copie le rectangle.
  await cell(0, 0).click();
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(cell(1, 1)).toHaveClass(/jp-mod-selected/);
  await page.keyboard.press('Control+c');
  await expect.poll(() => clipboard(page)).toBe('1\t\n2\tNULL');
  // Menu contextuel : ligne, colonne.
  await cell(0, 2).click({ button: 'right' });
  await widget.getByRole('menuitem', { name: 'Copier la ligne' }).click();
  await expect.poll(() => clipboard(page)).toBe('1\t\tcourt');
  await cell(0, 0).click({ button: 'right' });
  await widget.getByRole('menuitem', { name: 'Copier la colonne' }).click();
  await expect
    .poll(async () => (await clipboard(page)).split('\n').length)
    .toBe(100);
});

test('CA-L12-08 : colonnes redimensionnables (glisser, double-clic) et ligne de filtres repliable', async ({
  page
}) => {
  await openTree(page);
  const widget = await preview(page);
  const head = widget.getByRole('columnheader').nth(1);
  const width = async (): Promise<number> =>
    Number.parseFloat(
      await head.evaluate(el => (el as HTMLElement).style.width)
    );
  expect(await width()).toBe(160);
  const handle = head.getByRole('separator');
  const box = (await handle.boundingBox()) as {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  await page.mouse.move(box.x + 3, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 63, box.y + 10, { steps: 4 });
  await page.mouse.up();
  expect(await width()).toBe(220);
  await handle.dblclick();
  expect(await width()).not.toBe(220);
  // Ligne de filtres : repliée, ouverte par le bouton, imposée par un filtre.
  const toggle = widget.getByRole('button', { name: /Filtres$/ });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(widget.getByLabel('Filtrer la colonne id')).toHaveCount(0);
  await toggle.click();
  await expect(widget.getByLabel('Filtrer la colonne id')).toBeVisible();
  await widget.getByLabel('Filtrer la colonne id').fill('5');
  await expect(toggle).toHaveAttribute('aria-disabled', 'true'); // imposée par le filtre
  await expect(widget.getByLabel('Filtrer la colonne id')).toBeVisible();
});

test('CA-L12-09 : erreur détaillée (code, détails, copie), zone fautive soulignée, compteur de temps', async ({
  page
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await openTree(page);
  const tab = await newSql(page);
  await write(page, 'SELECT boum FROM x');
  await page.keyboard.press('Control+Enter');
  const alert = tab.getByRole('alert');
  await expect(alert).toContainText('Syntax error');
  await expect(alert.locator('.jp-VerticaExplorer-errorCode')).toHaveText(
    'QUERY_FAILED'
  );
  await alert.getByText('Détails techniques').click();
  await expect(alert).toContainText('Sqlstate: 42601');
  await alert.getByRole('button', { name: 'Copier l’erreur' }).click();
  await expect.poll(() => clipboard(page)).toContain('QUERY_FAILED');
  // « boum » (à partir du caractère 8) est souligné dans l'éditeur ; modifier le texte efface la marque.
  await expect(page.locator('.vexp-sql-error')).toHaveText('boum');
  await page.locator('.jp-VerticaExplorer-sqlEditor .cm-content').click();
  await page.keyboard.type(' ');
  await expect(page.locator('.vexp-sql-error')).toHaveCount(0);
  // Aperçu lent : compteur de temps écoulé pendant l'exécution.
  const widget = await preview(page, 'lente');
  await expect(widget.locator('.jp-VerticaExplorer-elapsed')).toBeVisible();
  await widget.getByRole('button', { name: 'Annuler' }).click();
});

test('CA-L12-10 : la requête active est repérée dans la marge quand il y en a plusieurs', async ({
  page
}) => {
  await openTree(page);
  await newSql(page);
  await write(page, 'SELECT 1; SELECT 2;');
  const active = page.locator('.cm-line.vexp-active-statement');
  await expect(active).toHaveCount(1);
  await write(page, 'SELECT 1');
  await expect(active).toHaveCount(0); // une seule requête : rien à repérer
});

test('CA-L12-11 : l’enregistrement montre le dossier cible et propose de l’ouvrir', async ({
  page
}) => {
  await openTree(page);
  await page.contents.createDirectory('vexp-audit-dossier');
  await page.evaluate(async () => {
    const app = (window as unknown as { jupyterapp: any }).jupyterapp;
    await app.commands.execute('filebrowser:go-to-path', {
      path: 'vexp-audit-dossier',
      dontShowBrowser: true
    });
  });
  const tab = await newSql(page);
  await write(page, 'SELECT 1');
  await tab
    .getByRole('button', { name: 'Enregistrer le script (.sql)' })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.jp-VerticaExplorer-saveFolderPath')).toHaveText(
    'vexp-audit-dossier/'
  );
  await expect(
    dialog.getByRole('button', { name: 'Changer de dossier…' })
  ).toBeVisible();
  await expect(dialog.getByRole('textbox')).toHaveValue(
    /^requete_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.sql$/
  );
  await dialog
    .getByRole('button', { name: 'Enregistrer', exact: true })
    .click();
  await expect(
    page.getByText(/Enregistré : vexp-audit-dossier\/requete_/)
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Ouvrir le dossier' })
  ).toBeVisible();
  await page.contents.deleteDirectory('vexp-audit-dossier');
});

test('CA-L12-13 : « Changer de dossier… » ferme la boîte, ouvre le sélecteur une seule fois, puis la boîte revient', async ({
  page
}) => {
  await openTree(page);
  const tab = await newSql(page);
  await write(page, 'SELECT 1');
  await tab
    .getByRole('button', { name: 'Enregistrer le script (.sql)' })
    .click();
  const change = page
    .getByRole('dialog')
    .getByRole('button', { name: 'Changer de dossier…' });
  await change.dblclick(); // plusieurs clics : un seul sélecteur
  const picker = page.getByRole('dialog', { name: /dossier/i });
  await expect(picker).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await picker.getByRole('button', { name: 'Annuler' }).click();
  // La boîte « Enregistrer sous » revient avec le nom conservé, sans autre sélecteur empilé.
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(
    page.getByRole('dialog').locator('.jp-VerticaExplorer-saveFolderPath')
  ).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Annuler' })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

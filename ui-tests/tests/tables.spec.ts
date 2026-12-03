import { expect, test } from '@jupyterlab/galata';
import type { IJupyterLabPageFixture } from '@jupyterlab/galata';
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

async function preview(page: Page) {
  await row(page, 'clients').click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Prévisualiser', exact: true })
    .click();
  const widget = page.locator('.jp-VerticaExplorer-previewWidget:visible');
  await expect(widget.locator('.jp-VerticaExplorer-previewInfo')).toContainText(
    '100 lignes'
  );
  return widget;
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
  await page.keyboard.press('Escape'); // ferme la completion eventuelle
}

/** Affiche la ligne de filtres (repliée par défaut, E2). */
async function showFilters(scope: ReturnType<Page['locator']>): Promise<void> {
  const toggle = scope.getByRole('button', { name: /Filtres$/ }).first();
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') {
    await toggle.click();
  }
}

const filterBox = (scope: ReturnType<Page['locator']>, column: string) =>
  scope.getByLabel(`Filtrer la colonne ${column}`, { exact: true });

const columnHead = (scope: ReturnType<Page['locator']>, column: string) =>
  scope.getByRole('columnheader', {
    name: new RegExp(`^Trier selon la colonne ${column}\\b`)
  });

/** Premiere cellule du tableau : colonne `id` de la premiere ligne affichee. */
const firstCell = (scope: ReturnType<Page['locator']>) =>
  scope.getByRole('cell').first();

async function goTo(page: Page, path: string): Promise<void> {
  await page.evaluate(async p => {
    const app = (window as unknown as { jupyterapp: any }).jupyterapp;
    await app.commands.execute('filebrowser:go-to-path', {
      path: p,
      dontShowBrowser: true
    });
  }, path);
}

async function readFile(page: Page, path: string): Promise<string> {
  return page.evaluate(async p => {
    const app = (window as unknown as { jupyterapp: any }).jupyterapp;
    const model = await app.serviceManager.contents.get(p, {
      content: true,
      type: 'file',
      format: 'text'
    });
    return model.content as string;
  }, path);
}

async function listFiles(
  page: IJupyterLabPageFixture,
  dir: string,
  pattern: RegExp
): Promise<string[]> {
  const model = await page.contents.getContentMetadata(dir, 'directory');
  const content = (model?.content ?? []) as { name: string }[];
  return content.map(f => f.name).filter(n => pattern.test(n));
}

test('CA-L11-09 : filtres par colonne dans l’aperçu (contient, NULL, comparaison, deux colonnes, auto-complétion)', async ({
  page
}) => {
  await openTree(page);
  const widget = await preview(page);
  const grid = widget.getByRole('table');
  await expect(grid).toHaveAttribute('aria-rowcount', '101');
  await expect(widget.locator('.jp-VerticaExplorer-filterBar')).toHaveCount(0);
  await expect(filterBox(widget, 'nom')).toHaveCount(0); // repliée par défaut
  await showFilters(widget);
  // « Contient » : « Nom 1 » = Nom 10 à Nom 19 sur les 100 premières lignes.
  const nom = filterBox(widget, 'nom');
  await nom.fill('nom 1');
  const bar = widget.locator('.jp-VerticaExplorer-filterBar');
  await expect(bar).toContainText('10 sur 100 lignes');
  await expect(bar).toContainText('échantillon');
  await expect(grid).toHaveAttribute('aria-rowcount', '11');
  // NULL = la valeur absente, pas la chaîne « NULL ».
  await nom.fill('NULL');
  await expect(bar).toContainText('1 sur 100 lignes');
  await expect(firstCell(widget)).toHaveText('1');
  // Deux colonnes : id > 95 ET nom égal à « Nom 97 ».
  await nom.fill('=Nom 97');
  await filterBox(widget, 'id').fill('>95');
  await expect(bar).toContainText('1 sur 100 lignes');
  await expect(firstCell(widget)).toHaveText('98');
  // Aucune ligne : message, mais la zone de filtre reste utilisable.
  await nom.fill('introuvable');
  await expect(bar).toContainText('0 sur 100 lignes');
  await expect(bar).toContainText('Aucune ligne ne correspond aux filtres.');
  await expect(nom).toBeVisible();
  // Auto-complétion par les valeurs de l’échantillon.
  await nom.fill('Nom 9');
  await nom.focus();
  await expect(widget.locator('datalist option[value="Nom 91"]')).toHaveCount(
    1
  );
  // Effacer filtres et tri.
  await bar.getByRole('button', { name: 'Effacer filtres et tri' }).click();
  await expect(widget.locator('.jp-VerticaExplorer-filterBar')).toHaveCount(0);
  await expect(nom).toHaveValue('');
  await expect(grid).toHaveAttribute('aria-rowcount', '101');
});

test('CA-L11-09 : le filtre survit à « Lignes suivantes » et se remet à zéro à « Relancer »', async ({
  page
}) => {
  await openTree(page);
  const widget = await preview(page);
  await showFilters(widget);
  await filterBox(widget, 'nom').fill('Nom 1');
  const bar = widget.locator('.jp-VerticaExplorer-filterBar');
  await expect(bar).toContainText('10 sur 100 lignes');
  await widget.getByRole('button', { name: 'Lignes suivantes' }).click();
  // Les 100 lignes suivantes (Nom 100 à Nom 199) contiennent toutes « Nom 1 ».
  await expect(bar).toContainText('110 sur 200 lignes');
  await widget.getByRole('button', { name: 'Relancer' }).click();
  await expect(widget.locator('.jp-VerticaExplorer-filterBar')).toHaveCount(0);
  await showFilters(widget);
  await expect(filterBox(widget, 'nom')).toHaveValue('');
});

test('CA-L11-10 : tri par clic sur le nom de la colonne (aperçu, résultat SQL, statistiques)', async ({
  page
}) => {
  await openTree(page);
  const widget = await preview(page);
  const grid = widget.getByRole('table');
  const id = columnHead(widget, 'id');
  await expect(firstCell(widget)).toHaveText('1');
  await id.getByRole('button', { name: /Trier selon la colonne id/ }).click();
  await expect(id).toHaveAttribute('aria-sort', 'ascending');
  await id.getByRole('button', { name: /Trier selon la colonne id/ }).click();
  await expect(id).toHaveAttribute('aria-sort', 'descending');
  await expect(firstCell(widget)).toHaveText('100');
  await id.getByRole('button', { name: /Trier selon la colonne id/ }).click();
  await expect(id).not.toHaveAttribute('aria-sort', /./);
  await expect(firstCell(widget)).toHaveText('1');
  await expect(grid).toHaveAttribute('aria-rowcount', '101');
  // Statistiques : tri et filtre sur le tableau (une ligne par colonne).
  await widget.getByRole('button', { name: 'Statistiques' }).click();
  const stats = widget.locator('.jp-VerticaExplorer-statsTable');
  await expect(stats).toBeVisible();
  const names = () => stats.locator('tbody tr th[scope="row"]');
  await expect(names().first()).toContainText('age');
  await stats
    .getByRole('button', { name: /Trier selon la colonne Colonne/ })
    .click();
  await stats
    .getByRole('button', { name: /Trier selon la colonne Colonne/ })
    .click();
  await expect(names().first()).toContainText('ref'); // décroissant
  await showFilters(widget);
  await filterBox(widget, 'Type').fill('varchar');
  await expect(names()).toHaveCount(1);
  await expect(names().first()).toContainText('nom');
  await expect(widget.locator('.jp-VerticaExplorer-filterBar')).toContainText(
    '1 sur 4 lignes'
  );
  // Résultat SQL : tri sur nom, les valeurs absentes toujours en dernier.
  const tab = await newSql(page);
  await write(page, 'SELECT id, nom FROM public.clients');
  await page.keyboard.press('Control+Enter');
  await expect(tab.getByRole('table')).toBeVisible();
  const nomHead = columnHead(tab, 'nom');
  await nomHead
    .getByRole('button', { name: /Trier selon la colonne nom/ })
    .click();
  await expect(firstCell(tab)).toHaveText('1'); // Adam
  await nomHead
    .getByRole('button', { name: /Trier selon la colonne nom/ })
    .click();
  await expect(firstCell(tab)).toHaveText('2'); // Zoé
  await expect(tab.getByRole('cell').nth(-2)).toHaveText('3'); // NULL en dernier
});

test('CA-L11-10 : « Exporter en CSV » suit le filtre et le tri', async ({
  page
}) => {
  await openTree(page);
  await page.contents.createDirectory('vexp-test-filtre');
  await goTo(page, 'vexp-test-filtre');
  const widget = await preview(page);
  await showFilters(widget);
  await filterBox(widget, 'nom').fill('Nom 9');
  await columnHead(widget, 'id')
    .getByRole('button', { name: /Trier selon la colonne id/ })
    .click();
  await columnHead(widget, 'id')
    .getByRole('button', { name: /Trier selon la colonne id/ })
    .click(); // décroissant
  await widget
    .getByRole('button', { name: 'Exporter en CSV', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Enregistrer sous');
  await dialog.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText(/Enregistré : vexp-test-filtre\//)).toBeVisible();
  const [file] = await listFiles(page, 'vexp-test-filtre', /_preview_.*\.csv$/);
  const lines = (await readFile(page, `vexp-test-filtre/${file}`)).split('\n');
  // Nom 9 et Nom 90 à Nom 99 : ids 10 et 91 à 100, du plus grand au plus petit.
  expect(lines[0]).toBe('id,nom,commentaire');
  expect(lines[1]).toBe('100,Nom 99,court');
  expect(lines.filter(l => l !== '')).toHaveLength(1 + 11);
  expect(lines[lines.length - 2]).toBe('10,Nom 9,court');
  await page.contents.deleteDirectory('vexp-test-filtre');
});

test('CA-L11-11 : plusieurs requêtes dans l’éditeur : sélection, sinon curseur, sinon la première', async ({
  page
}) => {
  const mock = await openTree(page);
  const tab = await newSql(page);
  await write(page, 'SELECT 1 AS a; SELECT 2 AS b; SELECT 3 AS c; ');
  const lastSql = () => String(mock.sqlBodies[mock.sqlBodies.length - 1].sql);
  const run = async (): Promise<void> => {
    const before = mock.sqlBodies.length;
    await page.keyboard.press('Control+Enter');
    await expect.poll(() => mock.sqlBodies.length).toBe(before + 1);
    // attend la fin de l'exécution : un lancement pendant « running » serait ignoré
    await expect(tab.getByRole('button', { name: 'Exécuter' })).toBeEnabled();
  };
  // Curseur dans la deuxième requête.
  await page.keyboard.press('Control+Home');
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('ArrowRight');
  }
  await run();
  expect(lastSql()).toBe('SELECT 2 AS b');
  await expect(tab.locator('.jp-VerticaExplorer-infoCard')).toContainText(
    'SELECT 2 AS b'
  );
  // Une sélection est lancée telle quelle.
  await page.keyboard.press('Control+Home');
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press('Shift+ArrowRight');
  }
  await run();
  expect(lastSql()).toBe('SELECT 1 AS a;');
  // Curseur après la dernière requête : la première.
  await page.keyboard.press('Control+End');
  await run();
  expect(lastSql()).toBe('SELECT 1 AS a');
  // Seules les requêtes lancées sont dans l’historique (3 lancements, 3 textes distincts).
  await expect(
    tab.getByRole('button', { name: /^Historique \(\d+\)/ })
  ).toContainText('Historique (3)');
});

test('CA-L11-12 : « Ouvrir un script (.sql) » met tout le fichier dans l’éditeur sans toucher à l’historique', async ({
  page
}) => {
  await openTree(page);
  await page.contents.uploadContent(
    "SELECT 1;\n-- commentaire ; seul\nSELECT 'a;b' AS t;\nSELECT 3 FROM public.clients;\n",
    'text',
    'vexp-script.sql'
  );
  await page.contents.uploadContent('   \n', 'text', 'vexp-blanc.sql');
  const tab = await newSql(page);
  await write(page, 'SELECT brouillon');
  await tab.getByRole('button', { name: 'Ouvrir un script (.sql)' }).click();
  await page
    .locator('.jp-Open-Dialog .jp-DirListing-itemText', {
      hasText: 'vexp-script.sql'
    })
    .dblclick();
  await expect(
    page.getByText(/Fichier chargé dans l’éditeur : 3 requête\(s\)/)
  ).toBeVisible();
  const editor = page.locator('.jp-VerticaExplorer-sqlEditor .cm-content');
  await expect(editor).toContainText('-- commentaire ; seul');
  await expect(editor).toContainText("SELECT 'a;b' AS t;");
  await expect(editor).toContainText('SELECT 3 FROM public.clients;');
  await expect(editor).not.toContainText('brouillon');
  // Rien dans l’historique : ni le fichier, ni le brouillon remplacé.
  await expect(tab.getByRole('button', { name: /^Historique/ })).toContainText(
    'Historique (0)'
  );
  // Un fichier sans texte : message, l’éditeur reste inchangé.
  await tab.getByRole('button', { name: 'Ouvrir un script (.sql)' }).click();
  await page
    .locator('.jp-Open-Dialog .jp-DirListing-itemText', {
      hasText: 'vexp-blanc.sql'
    })
    .dblclick();
  await expect(
    page.getByText('Ce fichier ne contient aucune instruction SQL.')
  ).toBeVisible();
  await expect(editor).toContainText('SELECT 3 FROM public.clients;');
  await page.contents.deleteFile('vexp-script.sql');
  await page.contents.deleteFile('vexp-blanc.sql');
});

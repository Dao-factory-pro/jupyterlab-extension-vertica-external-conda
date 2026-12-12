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
}

/** Affiche le panneau Vertica (il peut deja etre ouvert apres un rechargement). */
async function showPanel(page: Page): Promise<void> {
  const select = page.getByLabel('Connexion', { exact: true });
  await expect(async () => {
    if (!(await select.isVisible())) {
      await page.locator(TAB).click();
    }
    await expect(select).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20000 });
}

/** Repertoire courant de l'explorateur de fichiers, sans changer le panneau affiche. */
async function goTo(page: Page, path: string): Promise<void> {
  await page.evaluate(async p => {
    const app = (window as unknown as { jupyterapp: any }).jupyterapp;
    await app.commands.execute('filebrowser:go-to-path', {
      path: p,
      dontShowBrowser: true
    });
  }, path);
}

/** Texte d'un fichier du serveur, lu par l'API de contenus de JupyterLab. */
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

/** Fichiers d'un dossier du serveur dont le nom correspond a `pattern`. */
async function listFiles(
  page: IJupyterLabPageFixture,
  dir: string,
  pattern: RegExp
): Promise<string[]> {
  const model = await page.contents.getContentMetadata(dir, 'directory');
  const content = (model?.content ?? []) as { name: string }[];
  return content.map(f => f.name).filter(n => pattern.test(n));
}

/** Boite « Enregistrer sous » : on garde le nom propose ou on en tape un. */
async function confirmSave(page: Page, name?: string): Promise<void> {
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Enregistrer sous');
  if (name !== undefined) {
    await dialog.getByRole('textbox').fill(name);
  }
  await dialog.getByRole('button', { name: 'Enregistrer' }).click();
}

function noDownload(page: Page): () => number {
  let count = 0;
  page.on('download', () => count++);
  return () => count;
}

test('CA-L9-07 : « Enregistrer le script (.sql) » écrit la requête dans un fichier .sql du répertoire courant, sans téléchargement ni écrasement', async ({
  page
}) => {
  const downloads = noDownload(page);
  await openTree(page);
  // Répertoire courant de l'explorateur de fichiers : un sous-dossier.
  await page.contents.createDirectory('vexp-test-sql');
  await goTo(page, 'vexp-test-sql');
  const tab = await newSql(page);
  await write(page, 'SELECT id, nom\nFROM public.clients;');
  await tab
    .getByRole('button', { name: 'Enregistrer le script (.sql)' })
    .click();
  await confirmSave(page, 'ma_requete');
  await expect(
    page.getByText(/Enregistré : vexp-test-sql\/ma_requete\.sql/)
  ).toBeVisible();
  expect(await page.contents.fileExists('vexp-test-sql/ma_requete.sql')).toBe(
    true
  );
  expect(await readFile(page, 'vexp-test-sql/ma_requete.sql')).toBe(
    'SELECT id, nom\nFROM public.clients;'
  );
  // L'onglet prend le nom du fichier sans « .sql » (CA-L9-12).
  await expect(
    page.locator('.lm-TabBar-tabLabel', { hasText: /^ma_requete$/ })
  ).toBeVisible();
  // Même nom : jamais d'écrasement, un suffixe est ajouté et signalé.
  await write(page, 'SELECT 2');
  await tab
    .getByRole('button', { name: 'Enregistrer le script (.sql)' })
    .click();
  await confirmSave(page, 'ma_requete.sql');
  await expect(page.getByText(/ma_requete-1\.sql/).first()).toBeVisible();
  expect(await readFile(page, 'vexp-test-sql/ma_requete.sql')).toContain(
    'FROM public.clients'
  );
  expect(await readFile(page, 'vexp-test-sql/ma_requete-1.sql')).toBe(
    'SELECT 2'
  );
  // Nom refusé : rien n'est écrit.
  await tab
    .getByRole('button', { name: 'Enregistrer le script (.sql)' })
    .click();
  await confirmSave(page, '../sortie');
  await expect(page.getByText(/Nom de fichier refusé/).first()).toBeVisible();
  expect(await page.contents.fileExists('sortie.sql')).toBe(false);
  // Annuler la boîte n'écrit rien.
  await tab
    .getByRole('button', { name: 'Enregistrer le script (.sql)' })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Annuler' })
    .click();
  expect((await listFiles(page, 'vexp-test-sql', /\.sql$/)).sort()).toEqual([
    'ma_requete-1.sql',
    'ma_requete.sql'
  ]);
  expect(downloads()).toBe(0);
  await page.contents.deleteDirectory('vexp-test-sql');
});

test('CA-L9-08 : « Exporter en CSV » écrit l’aperçu (lignes suivantes comprises), les statistiques et le résultat SQL', async ({
  page
}) => {
  const downloads = noDownload(page);
  await openTree(page);
  await page.contents.createDirectory('vexp-test-csv');
  await goTo(page, 'vexp-test-csv');
  // Aperçu : 100 lignes puis 100 de plus.
  await row(page, 'clients').click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Prévisualiser', exact: true })
    .click();
  const widget = page.locator('.jp-VerticaExplorer-previewWidget:visible');
  await expect(widget.locator('.jp-VerticaExplorer-previewInfo')).toContainText(
    '100 lignes'
  );
  await widget.getByRole('button', { name: 'Lignes suivantes' }).click();
  await expect(widget.locator('.jp-VerticaExplorer-previewInfo')).toContainText(
    '200 lignes'
  );
  await widget
    .getByRole('button', { name: 'Exporter en CSV', exact: true })
    .click();
  await confirmSave(page);
  await expect(
    page.getByText(/Enregistré : vexp-test-csv\/public\.clients_preview_/)
  ).toBeVisible();
  const [previewFile] = await listFiles(
    page,
    'vexp-test-csv',
    /_preview_.*\.csv$/
  );
  const preview = (await readFile(page, `vexp-test-csv/${previewFile}`)).split(
    '\n'
  );
  expect(preview[0]).toBe('id,nom,commentaire');
  expect(preview[1]).toBe('1,,court'); // NULL = champ vide
  expect(preview[2]).toBe('2,NULL,court'); // la chaîne « NULL » est conservée
  expect(preview).toHaveLength(202); // en-tête + 200 lignes + fin de ligne
  expect(preview[3].length).toBeGreaterThan(1000); // la valeur tronquée à 1 000 caractères
  expect(preview[201]).toBe('');
  // Statistiques : une ligne par colonne, en-têtes stables.
  await widget.getByRole('button', { name: 'Statistiques' }).click();
  await expect(widget.locator('.jp-VerticaExplorer-statsTable')).toBeVisible();
  await widget
    .getByRole('button', { name: 'Exporter en CSV', exact: true })
    .click();
  await confirmSave(page);
  await expect(page.getByText(/_stats_/).first()).toBeVisible();
  const [statsFile] = await listFiles(page, 'vexp-test-csv', /_stats_.*\.csv$/);
  const stats = (await readFile(page, `vexp-test-csv/${statsFile}`)).split(
    '\n'
  );
  expect(stats[0]).toBe(
    'column,type,family,non_null,nulls,null_rate,distinct,min,max,avg,stddev,min_length,max_length,trues,falses'
  );
  expect(stats.filter(l => l.startsWith('age,')).length).toBe(1);
  expect(stats.find(l => l.startsWith('age,'))).toContain(',0.0088,');
  // Résultat d'une requête SQL.
  const tab = await newSql(page);
  await write(page, 'SELECT id, nom FROM public.clients');
  await page.keyboard.press('Control+Enter');
  await expect(tab.getByRole('table')).toBeVisible();
  await tab
    .getByRole('button', { name: 'Exporter en CSV', exact: true })
    .first()
    .click();
  await confirmSave(page);
  await expect(page.getByText(/requete_result_/).first()).toBeVisible();
  const [sqlFile] = await listFiles(
    page,
    'vexp-test-csv',
    /requete_result_.*\.csv$/
  );
  expect(await readFile(page, `vexp-test-csv/${sqlFile}`)).toBe(
    'id,nom\n1,Adam\n2,Zoé\n3,\n'
  );
  expect(downloads()).toBe(0);
  await page.contents.deleteDirectory('vexp-test-csv');
});

test('CA-L9-09 : historique des requêtes, rappel, recherche, effacement', async ({
  page
}) => {
  const mock = await openTree(page);
  const tab = await newSql(page);
  await write(page, 'SELECT 1');
  await page.keyboard.press('Control+Enter');
  await expect(tab.getByRole('table')).toBeVisible();
  await write(page, 'SELECT nom FROM public.clients');
  await page.keyboard.press('Control+Enter');
  await expect.poll(() => mock.sqlBodies.length).toBe(2);
  const open = tab.getByRole('button', { name: /^Historique \(\d+\)$/ });
  await expect(open).toHaveText('Historique (2)');
  await open.click();
  const panel = page.getByRole('region', { name: 'Historique des requêtes' });
  const items = panel.locator('.jp-VerticaExplorer-historyItem');
  await expect(items).toHaveCount(2);
  await expect(items.first()).toContainText('SELECT nom FROM public.clients'); // la plus récente d'abord
  await expect(items.nth(1)).toContainText('SELECT 1');
  // Recherche insensible à la casse.
  await panel.getByLabel('Rechercher dans l’historique').fill('CLIENTS');
  await expect(items).toHaveCount(1);
  await panel.getByLabel('Rechercher dans l’historique').fill('absent');
  await expect(panel).toContainText('Aucune requête ne correspond.');
  await panel.getByLabel('Rechercher dans l’historique').fill('');
  // Rappel : le texte revient dans l'éditeur, sans exécution.
  await items.nth(1).click();
  await expect(panel).toHaveCount(0);
  await expect(
    page.locator('.jp-VerticaExplorer-sqlEditor .cm-content')
  ).toHaveText('SELECT 1');
  expect(mock.sqlBodies).toHaveLength(2);
  // Un autre onglet SQL partage l'historique.
  const second = await newSql(page);
  await expect(
    second.getByRole('button', { name: /^Historique \(2\)$/ })
  ).toBeVisible();
  // Effacer demande confirmation.
  await second.getByRole('button', { name: /^Historique/ }).click();
  const panel2 = page.getByRole('region', { name: 'Historique des requêtes' });
  await panel2.getByRole('button', { name: 'Effacer l’historique' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Annuler' })
    .click();
  await expect(panel2.locator('.jp-VerticaExplorer-historyItem')).toHaveCount(
    2
  );
  await panel2.getByRole('button', { name: 'Effacer l’historique' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Effacer l’historique' })
    .click();
  await expect(panel2).toContainText('Aucune requête dans l’historique.');
  await expect(
    second.getByRole('button', { name: 'Historique (0)' })
  ).toBeVisible();
});

test.describe('persistance de l’historique', () => {
  test.use({ mockState: false });

  test('CA-L9-09 : l’historique survit au rechargement de la page', async ({
    page
  }) => {
    await mockApi(page);
    await page.goto(`workspaces/vexp-hist-${Date.now()}`);
    await showPanel(page);
    await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
    const tab = await newSql(page);
    await write(page, 'SELECT 41');
    await page.keyboard.press('Control+Enter');
    await expect(tab.getByRole('table')).toBeVisible();
    await expect(
      tab.getByRole('button', { name: 'Historique (1)' })
    ).toBeVisible();
    // Attend l'enregistrement de l'état dans l'espace de travail, puis recharge.
    await page.waitForResponse(
      r =>
        r.request().method() === 'PUT' &&
        r.url().includes('/api/workspaces') &&
        (r.request().postData() ?? '').includes('SELECT 41'),
      { timeout: 20000 }
    );
    await page.reload();
    await showPanel(page);
    await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
    const again = await newSql(page);
    await expect(
      again.getByRole('button', { name: 'Historique (1)' })
    ).toBeVisible();
  });
});

test('CA-L10-05 : « Ouvrir un script (.sql) » ne propose que les fichiers .sql (et les dossiers)', async ({
  page
}) => {
  await openTree(page);
  await page.contents.uploadContent('SELECT 1;', 'text', 'vexp-filtre.sql');
  await page.contents.uploadContent('SELECT 2;', 'text', 'vexp-MAJ.SQL');
  await page.contents.uploadContent('pas du sql', 'text', 'vexp-note.txt');
  await page.contents.uploadContent('a,b', 'text', 'vexp-donnees.csv');
  const tab = await newSql(page);
  await tab.getByRole('button', { name: 'Ouvrir un script (.sql)' }).click();
  const dialog = page.locator('.jp-Open-Dialog');
  await expect(dialog).toBeVisible();
  const names = dialog.locator('.jp-DirListing-itemText');
  await expect(names.filter({ hasText: 'vexp-filtre.sql' })).toHaveCount(1);
  await expect(names.filter({ hasText: 'vexp-MAJ.SQL' })).toHaveCount(1);
  await expect(names.filter({ hasText: 'vexp-note.txt' })).toHaveCount(0);
  await expect(names.filter({ hasText: 'vexp-donnees.csv' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  for (const name of [
    'vexp-filtre.sql',
    'vexp-MAJ.SQL',
    'vexp-note.txt',
    'vexp-donnees.csv'
  ]) {
    await page.contents.deleteFile(name);
  }
});

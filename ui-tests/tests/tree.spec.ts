import { expect, test } from '@jupyterlab/galata';
import type { Page } from '@playwright/test';

import { mockApi } from './mock-api';

test.use({ autoGoto: false });

async function open(page: Page): Promise<void> {
  await page.goto();
  await page
    .locator('.jp-SideBar .lm-TabBar-tab[data-id="vertica-explorer:panel"]')
    .click();
}

const row = (page: Page, label: string) =>
  page.locator('[role="treeitem"]', { hasText: label }).first();

test.describe('CA-L3-01 : mémorisation de la connexion', () => {
  // L'état de JupyterLab (IStateDB) doit réellement survivre au rechargement.
  test.use({ mockState: false });

  test('CA-L3-01 : connexions listées et dernière connexion présélectionnée', async ({
    page
  }) => {
    await mockApi(page);
    // Espace de travail dédié : aucun état hérité d'une exécution précédente.
    await page.goto(`workspaces/vexp-ci-${Date.now()}`);
    const tab = page.locator(
      '.jp-SideBar .lm-TabBar-tab[data-id="vertica-explorer:panel"]'
    );
    const select = page.getByLabel('Connexion', { exact: true });
    await tab.click();
    await expect(select.locator('option')).toHaveText([
      '— Choisir une connexion —',
      'dev',
      'prod'
    ]);
    const target = 'prod';
    // Attend que JupyterLab ait réellement enregistré la connexion dans l'espace de travail.
    const saved = page.waitForRequest(
      r =>
        r.method() === 'PUT' &&
        r.url().includes('/api/workspaces') &&
        (r.postData() ?? '').includes(
          `"vertica-explorer:lastConnection":"${target}"`
        ),
      { timeout: 20000 }
    );
    await select.selectOption(target);
    await expect(row(page, 'public')).toBeVisible();
    await saved;
    // Le panneau est restauré ouvert par JupyterLab : on ne clique pas sur l'onglet.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByLabel('Connexion', { exact: true })).toHaveValue(
      target
    );
  });
});

test('CA-L3-03 : une table ouverte affiche ses colonnes et leur type', async ({
  page
}) => {
  await mockApi(page);
  await open(page);
  await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
  await row(page, 'public').click();
  await row(page, 'public').press('ArrowRight');
  await row(page, 'clients')
    .locator('.jp-VerticaExplorer-caret')
    .first()
    .click();
  await expect(row(page, 'id')).toContainText('int NOT NULL');
  await expect(row(page, 'nom')).toContainText('varchar(80)');
});

test('CA-L3-09 : navigation clavier et attributs ARIA', async ({ page }) => {
  await mockApi(page);
  await open(page);
  await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
  const tree = page.getByRole('tree');
  await expect(tree).toBeVisible();
  const schema = row(page, 'public');
  await schema.focus();
  await expect(schema).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('ArrowRight');
  await expect(schema).toHaveAttribute('aria-expanded', 'true');
  await expect(schema).toHaveAttribute('aria-level', '1');
  await expect(row(page, 'Tables')).toBeVisible(); // attend le chargement
  await page.keyboard.press('ArrowRight'); // groupe Tables
  await page.keyboard.press('ArrowDown'); // clients
  const table = row(page, 'clients');
  await expect(table).toBeFocused();
  await expect(table).toHaveAttribute('aria-level', '3');
  await page.keyboard.press('ArrowRight');
  await expect(table).toHaveAttribute('aria-expanded', 'true');
  await expect(row(page, 'id')).toBeVisible();
  await page.keyboard.press('ArrowLeft'); // sur la table : la referme
  await page.keyboard.press('ArrowLeft'); // sinon remonte
  await expect(table).toHaveAttribute('aria-expanded', 'false');
});

test('CA-L3-10 : chargement lent, indicateur sur le noeud, interface réactive', async ({
  page
}) => {
  const mock = await mockApi(page);
  await open(page);
  await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
  await expect(row(page, 'public')).toBeVisible();
  mock.delayMs = 2000;
  await row(page, 'public').click();
  await row(page, 'public').press('ArrowRight');
  await expect(
    page.getByRole('status').filter({ hasText: 'Chargement' })
  ).toBeVisible();
  // L'interface reste reactive : on peut encore saisir dans la recherche.
  await page.getByLabel('Rechercher dans l’arbre').fill('cl');
  await expect(page.getByLabel('Rechercher dans l’arbre')).toHaveValue('cl');
  await expect(row(page, 'clients')).toBeVisible({ timeout: 10000 });
});

test('CA-L3-07 / CA-L3-11 : état erreur avec Réessayer, état vide dédié', async ({
  page
}) => {
  const mock = await mockApi(page);
  await open(page);
  await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
  mock.failObjectsWith = { status: 502, code: 'CONNECTION_FAILED' };
  await row(page, 'public').click();
  await row(page, 'public').press('ArrowRight');
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Échec simulé');
  await alert.getByRole('button', { name: 'Réessayer' }).click();
  await expect(row(page, 'clients')).toBeVisible();
  // Schema vide
  await row(page, 'ventes').click();
  await row(page, 'ventes').press('ArrowRight');
  await expect(page.getByText('Aucun objet dans ce schéma.')).toBeVisible();
});

test('CA-L3-08 : AUTH_FAILED propose Reconnecter (close puis rechargement)', async ({
  page
}) => {
  const mock = await mockApi(page);
  await open(page);
  await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
  mock.failObjectsWith = { status: 401, code: 'AUTH_FAILED' };
  await row(page, 'public').click();
  await row(page, 'public').press('ArrowRight');
  const alert = page.getByRole('alert');
  await expect(alert).toBeVisible();
  await alert.getByRole('button', { name: 'Reconnecter' }).click();
  await expect(row(page, 'clients')).toBeVisible();
  expect(mock.calls).toContain('POST connections/prod/close');
});

async function limitTo(page: Page, label: string): Promise<void> {
  await row(page, label).click({ button: 'right' });
  await page
    .getByRole('menuitem', {
      name: 'Limiter le filtre à ce schéma',
      exact: true
    })
    .click();
}

test('CA-L3-12 à CA-L3-17 : portée par type et limitation du filtre à un schéma par le menu contextuel', async ({
  page
}) => {
  const mock = await mockApi(page);
  await open(page);
  await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
  const search = page.getByLabel('Rechercher dans l’arbre');
  const scope = page.getByLabel('Filtrer sur');
  const indication = page.locator('.jp-VerticaExplorer-schemaScope');
  const remove = page.getByRole('button', {
    name: 'Retirer ce schéma du filtre'
  });
  // Par défaut : « (tous les schémas) » ; ni interrupteur, ni épinglage, ni liste « Limiter à ».
  await expect(indication).toHaveText('Tous les schémas');
  await expect(remove).toHaveCount(0);
  await expect(page.getByRole('switch')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Épingler' })).toHaveCount(0);
  await expect(page.getByLabel('Limiter à')).toHaveCount(0);
  await expect(scope.locator('option')).toHaveText([
    'Tout',
    'Table',
    'Vue',
    'Schéma',
    'Colonne'
  ]);

  // Le double-clic n'a aucun effet sur le filtre.
  await row(page, 'public').dblclick();
  await expect(indication).toHaveText('Tous les schémas');
  // Menu contextuel d'un schéma : il apparaît à côté de « Filtrer sur », sans déplier le nœud.
  await limitTo(page, 'public');
  await expect(indication).toContainText('public');
  await expect(indication).not.toContainText('tous les schémas');
  await expect(remove).toBeVisible();
  await expect(row(page, 'public')).toHaveAttribute('aria-expanded', 'false');

  await search.fill('vue');
  await expect(row(page, 'vue_clients')).toBeVisible();
  await expect(row(page, 'ventes')).toHaveCount(0); // seul le schéma public

  // Un seul type : « Table » retire les vues.
  await scope.selectOption('table');
  await search.fill('clients');
  await expect(row(page, 'clients').first()).toBeVisible();
  await expect(row(page, 'vue_clients')).toHaveCount(0);
  await scope.selectOption('view');
  await expect(row(page, 'vue_clients')).toBeVisible();

  // Colonne avec limitation : tables concernées, dépliées.
  await scope.selectOption('column');
  await search.fill('nom');
  await expect(row(page, 'varchar(80)')).toBeVisible();
  expect(mock.calls.some(c => c.includes('columns/search'))).toBe(true);

  // Un autre schéma remplace le premier.
  await search.fill('');
  await limitTo(page, 'ventes');
  await expect(indication).toContainText('ventes');
  await expect(indication).not.toContainText('public');

  // La croix retire la limitation : tous les schémas, résultats globaux.
  await remove.click();
  await expect(indication).toHaveText('Tous les schémas');
  await expect(remove).toHaveCount(0);
  await search.fill('nom');
  await expect(
    page.getByRole('region', { name: 'Résultats dans tous les schémas' })
  ).toContainText('public.clients.nom');
});

test('CA-L3-19 : l’actualisation fait apparaître un nouveau schéma, même avec une table sélectionnée', async ({
  page
}) => {
  const mock = await mockApi(page);
  await open(page);
  await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
  await row(page, 'public').click();
  await row(page, 'public').press('ArrowRight');
  await row(page, 'clients').click(); // une table est sélectionnée
  await expect(row(page, 'clients')).toHaveAttribute('aria-selected', 'true');
  await expect(row(page, 'nouveau')).toHaveCount(0);
  mock.schemas = ['public', 'ventes', 'nouveau'];
  await page.getByRole('button', { name: 'Actualiser' }).click();
  await expect(row(page, 'nouveau')).toBeVisible();
  // L'état ouvert et la sélection sont conservés.
  await expect(row(page, 'public')).toHaveAttribute('aria-expanded', 'true');
  await expect(row(page, 'clients')).toHaveAttribute('aria-selected', 'true');
});

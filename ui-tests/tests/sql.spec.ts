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

test('CA-L8-10 : exécuter envoie le texte et affiche le résultat en tableau', async ({
  page
}) => {
  const mock = await openTree(page);
  const tab = await newSql(page);
  await write(page, 'SELECT id, nom FROM public.clients');
  await page.keyboard.press('Control+Enter');
  await expect(tab.getByRole('table')).toBeVisible();
  await expect(tab).toContainText('Adam');
  await expect(tab).toContainText('3');
  await expect(tab).toContainText('lignes');
  expect(mock.sqlBodies.at(-1)).toMatchObject({
    connection: 'prod',
    sql: 'SELECT id, nom FROM public.clients',
    confirmWrite: false
  });
});

test('CA-L8-10 : seule la sélection est exécutée', async ({ page }) => {
  const mock = await openTree(page);
  const tab = await newSql(page);
  await write(page, 'SELECT 1; SELECT 2');
  // Sélectionne « SELECT 2 » (les 8 derniers caractères).
  await page.keyboard.press('End');
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Shift+ArrowLeft');
  }
  await tab.getByRole('button', { name: 'Exécuter' }).click();
  await expect(tab.getByRole('table')).toBeVisible();
  expect(mock.sqlBodies.at(-1)).toMatchObject({ sql: 'SELECT 2' });
});

test('CA-L8-10 : une erreur de la base affiche son message', async ({
  page
}) => {
  await openTree(page);
  const tab = await newSql(page);
  await write(page, 'SELECT boum');
  await page.keyboard.press('Control+Enter');
  await expect(tab.getByRole('alert')).toContainText('Syntax error');
});

test('CA-L8-11 : une modification demande confirmation ; refuser n’exécute rien', async ({
  page
}) => {
  const mock = await openTree(page);
  const tab = await newSql(page);
  await write(page, 'DELETE FROM public.clients');
  await page.keyboard.press('Control+Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Confirmer la modification');
  await expect(dialog).toContainText('DELETE FROM public.clients');
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  expect(mock.sqlBodies.map(b => b.confirmWrite)).toEqual([false]);
  await expect(tab.getByRole('table')).toHaveCount(0);

  await page.keyboard.press('Control+Enter');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Exécuter la modification' })
    .click();
  await expect(tab).toContainText('2 ligne(s) affectée(s).');
  expect(mock.sqlBodies.at(-1)).toMatchObject({ confirmWrite: true });
  // Pas de statistiques sur une modification.
  await expect(
    tab.getByRole('button', { name: 'Statistiques' })
  ).toBeDisabled();
});

test('CA-L8-12 : bascule Résultat / Statistiques sur la requête exécutée', async ({
  page
}) => {
  const mock = await openTree(page);
  const tab = await newSql(page);
  await expect(
    tab.getByRole('button', { name: 'Statistiques' })
  ).toBeDisabled();
  await write(page, 'SELECT id, nom FROM public.clients');
  await page.keyboard.press('Control+Enter');
  await expect(tab.getByRole('table')).toBeVisible();
  await tab.getByRole('button', { name: 'Statistiques' }).click();
  await expect(tab.locator('.jp-VerticaExplorer-statsTable')).toBeVisible();
  await expect(tab.getByRole('group', { name: 'Légende' })).toBeVisible();
  expect(mock.sqlStatsBodies.at(-1)).toMatchObject({
    sql: 'SELECT id, nom FROM public.clients',
    mode: 'sample'
  });
  // Le texte change après coup : les statistiques gardent la requête exécutée.
  await write(page, 'SELECT 42');
  await tab.getByRole('button', { name: 'Résultat' }).click();
  await expect(tab.getByRole('table')).toBeVisible();
  await tab.getByRole('button', { name: 'Statistiques' }).click();
  expect(mock.sqlStatsBodies).toHaveLength(1);
});

test('CA-L8-13 : l’auto-complétion propose schémas, tables et mots-clés', async ({
  page
}) => {
  await openTree(page);
  await newSql(page);
  await write(page, 'SEL');
  const popup = page.locator('.cm-tooltip-autocomplete');
  await expect(popup).toContainText('SELECT', { timeout: 15000 });
  await write(page, 'SELECT * FROM pub');
  await expect(popup).toContainText('public', { timeout: 15000 });
  await popup
    .getByRole('option', { name: /^public/ })
    .first()
    .click();
  await expect(
    page.locator('.jp-VerticaExplorer-sqlEditor .cm-content')
  ).toContainText('FROM public');
  await page.keyboard.type('.cl');
  await expect(popup).toContainText('clients', { timeout: 15000 });
});

test('CA-L8-15 : « Requête SQL » du menu contextuel pré-remplit un SELECT ; fermer détruit l’onglet', async ({
  page
}) => {
  await openTree(page);
  await row(page, 'clients').click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Requête SQL', exact: true })
    .click();
  const editor = page.locator('.jp-VerticaExplorer-sqlEditor .cm-content');
  await expect(editor).toContainText('SELECT *');
  await expect(editor).toContainText('"public"."clients"');
  await expect(editor).not.toContainText('LIMIT');
  await page
    .locator('.lm-DockPanel-tabBar .lm-TabBar-tab', { hasText: 'SQL 1' })
    .locator('.lm-TabBar-tabCloseIcon')
    .click();
  await expect(page.locator('.jp-VerticaExplorer-sqlTab')).toHaveCount(0);
  await row(page, 'clients').click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Requête SQL', exact: true })
    .click();
  await expect(page.locator('.jp-VerticaExplorer-sqlTab')).toHaveCount(1);
});

test('CA-L8-16 : « Exécuter » est mis en évidence par la couleur d’accent du thème', async ({
  page
}) => {
  await openTree(page);
  const tab = await newSql(page);
  await write(page, 'SELECT 1');
  const colors = await tab.evaluate(root => {
    const style = (el: Element | null) =>
      el ? getComputedStyle(el).backgroundColor : '';
    const run = root.querySelector('.jp-VerticaExplorer-runBtn');
    const other = Array.from(root.querySelectorAll('button')).find(
      b => b !== run && !b.classList.contains('jp-VerticaExplorer-switchBtn')
    );
    const probe = document.createElement('span');
    probe.style.backgroundColor = 'var(--jp-brand-color1)';
    root.appendChild(probe);
    const brand = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return { run: style(run), other: style(other ?? null), brand };
  });
  expect(colors.run).toBe(colors.brand);
  expect(colors.run).not.toBe('rgba(0, 0, 0, 0)');
  expect(colors.run).not.toBe(colors.other);
});

import { galata, expect, test } from '@jupyterlab/galata';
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

async function openDialog(page: Page, table: string) {
  await row(page, table).click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Générer un SELECT', exact: true })
    .click();
  const dialog = page.locator('.jp-VerticaExplorer-selectDialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

async function notebookReady(page: Page): Promise<void> {
  await page.notebook.createNew();
  await page.notebook.enterCellEditingMode(0);
}

const SQL_ID_NOM =
  'SELECT\n    "id",\n    "nom"\nFROM "public"."clients"\nLIMIT 100';

test('CA-L5-06 : limite par défaut, « Sans limite » décoché, colonnes cochées', async ({
  page
}) => {
  await openTree(page);
  const dialog = await openDialog(page, 'clients');
  await expect(dialog.getByLabel('Limite (LIMIT)')).toHaveValue('100');
  await expect(dialog.getByLabel('Sans limite')).not.toBeChecked();
  const boxes = dialog.locator(
    '.jp-VerticaExplorer-columnList input[type="checkbox"]'
  );
  await expect(boxes).toHaveCount(2);
  for (const box of await boxes.all()) {
    await expect(box).toBeChecked();
  }
  await expect(dialog.getByRole('button', { name: 'Insérer' })).toBeEnabled();
});

test('CA-L5-07 : décocher une colonne la retire ; tout décocher désactive Insérer', async ({
  page
}) => {
  const mock = await openTree(page);
  await notebookReady(page);
  const dialog = await openDialog(page, 'clients');

  await dialog.getByLabel('nom').uncheck();
  await dialog.getByRole('button', { name: 'Insérer' }).click();
  await expect
    .poll(() => page.notebook.getCellTextInput(1))
    .toBe('SELECT\n    "id"\nFROM "public"."clients"\nLIMIT 100');
  expect(mock.selectBodies.at(-1)).toMatchObject({
    object: 'clients',
    columns: ['id'],
    limit: 100
  });

  const again = await openDialog(page, 'clients');
  await again.getByRole('button', { name: 'Tout décocher' }).click();
  await expect(again.getByRole('button', { name: 'Insérer' })).toBeDisabled();
  await expect(again.getByRole('button', { name: 'Copier' })).toBeDisabled();
});

test('CA-L5-05 (interface) : limite personnalisée, invalide, ou sans limite', async ({
  page
}) => {
  const mock = await openTree(page);
  await notebookReady(page);
  const dialog = await openDialog(page, 'clients');
  const limit = dialog.getByLabel('Limite (LIMIT)');
  await limit.fill('0');
  await expect(dialog.getByRole('button', { name: 'Insérer' })).toBeDisabled();
  await expect(dialog.getByText(/entier supérieur ou égal à 1/)).toBeVisible();
  await limit.fill('50');
  await dialog.getByRole('button', { name: 'Insérer' }).click();
  await expect.poll(() => mock.selectBodies.at(-1)?.limit).toBe(50);

  const again = await openDialog(page, 'clients');
  await again.getByLabel('Sans limite').check();
  await expect(again.getByLabel('Limite (LIMIT)')).toBeDisabled();
  await again.getByRole('button', { name: 'Insérer' }).click();
  await expect.poll(() => mock.selectBodies.at(-1)?.limit).toBeNull();
  // Chaque insertion crée une nouvelle cellule sous la cellule active : la 1re garde LIMIT 50.
  await expect
    .poll(() => page.notebook.getCellTextInput(1))
    .toBe('SELECT\n    "id",\n    "nom"\nFROM "public"."clients"\nLIMIT 50');
  await expect
    .poll(() => page.notebook.getCellTextInput(2))
    .toBe('SELECT\n    "id",\n    "nom"\nFROM "public"."clients"');
});

test.describe('gabarit %%sql', () => {
  test.use({
    mockSettings: {
      ...galata.DEFAULT_SETTINGS,
      'jupyterlab-vertica-explorer:plugin': {
        language: 'fr',
        selectInsertTemplate: '%%sql\n{sql}'
      }
    }
  });

  test('CA-L5-08 : la cellule reçoit la ligne de magie puis le SQL', async ({
    page
  }) => {
    await openTree(page);
    await notebookReady(page);
    const dialog = await openDialog(page, 'clients');
    await dialog.getByRole('button', { name: 'Insérer' }).click();
    await expect
      .poll(() => page.notebook.getCellTextInput(1))
      .toBe(`%%sql\n${SQL_ID_NOM}`);
  });
});

test.describe('gabarit invalide', () => {
  test.use({
    mockSettings: {
      ...galata.DEFAULT_SETTINGS,
      'jupyterlab-vertica-explorer:plugin': {
        language: 'fr',
        selectInsertTemplate: 'SELECT 1'
      }
    }
  });

  test('CA-L5-08 : un gabarit sans {sql} est refusé avec un message, le SQL brut est inséré', async ({
    page
  }) => {
    // Réglages refusés : les valeurs par défaut s'appliquent, langue comprise (« auto » : anglais
    // dans Galata). Les libellés sont donc cherchés dans les deux langues.
    await mockApi(page);
    await page.goto();
    await page.locator(TAB).click();
    await page.getByLabel(/^(Connexion|Connection)$/).selectOption('prod');
    await row(page, 'public').click();
    await row(page, 'public').press('ArrowRight');
    await expect(row(page, 'clients')).toBeVisible();
    // Configuration refusée : message visible dès le chargement des paramètres.
    await expect(
      page
        .getByText(
          /Paramètres de Vertica Explorer refusés|Vertica Explorer settings rejected/
        )
        .first()
    ).toBeVisible();
    await notebookReady(page);
    await row(page, 'clients').click({ button: 'right' });
    await page
      .getByRole('menuitem', {
        name: /^(Générer un SELECT|Generate a SELECT)$/
      })
      .click();
    const dialog = page.locator('.jp-VerticaExplorer-selectDialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /^(Insérer|Insert)$/ }).click();
    // Les valeurs par défaut s'appliquent : SQL brut.
    await expect.poll(() => page.notebook.getCellTextInput(1)).toBe(SQL_ID_NOM);
  });
});

test('CA-L5-09 : sans notebook actif, le SQL est copié et l’utilisateur notifié', async ({
  page,
  context
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openTree(page);
  const dialog = await openDialog(page, 'clients');
  await dialog.getByRole('button', { name: 'Insérer' }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(SQL_ID_NOM);
  await expect(page.getByText(/presse-papiers/).first()).toBeVisible();
});

test('CA-L5-10 : table de 250 colonnes, ouverture rapide, défilement, tout décocher', async ({
  page
}) => {
  await openTree(page);
  const start = Date.now();
  const dialog = await openDialog(page, 'large');
  const boxes = dialog.locator(
    '.jp-VerticaExplorer-columnList input[type="checkbox"]'
  );
  await expect(boxes).toHaveCount(250);
  expect(Date.now() - start).toBeLessThan(2000);

  const list = dialog.locator('.jp-VerticaExplorer-columnList');
  const scrolls = await list.evaluate(el => el.scrollHeight > el.clientHeight);
  expect(scrolls).toBe(true);

  await dialog.getByRole('button', { name: 'Tout décocher' }).click();
  await expect(dialog.locator('input[type="checkbox"]:checked')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Insérer' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Tout cocher' }).click();
  await expect(dialog.getByRole('button', { name: 'Insérer' })).toBeEnabled();
});

test('CA-L5-13 : « Insérer » crée une nouvelle cellule sous la cellule active, qui garde son contenu', async ({
  page
}) => {
  await openTree(page);
  await page.notebook.createNew();
  await page.notebook.setCell(0, 'code', 'SELECT 1');
  await page.notebook.enterCellEditingMode(0);
  const dialog = await openDialog(page, 'clients');
  await dialog.getByRole('button', { name: 'Insérer' }).click();
  // La notification se ferme vite : on la vérifie en premier. Elle dit où.
  await expect(
    page.getByText(/SELECT inséré dans Untitled\d*\.ipynb, cellule 2/).first()
  ).toBeVisible();
  await expect.poll(() => page.notebook.getCellCount()).toBe(2);
  expect(await page.notebook.getCellTextInput(0)).toBe('SELECT 1');
  await expect.poll(() => page.notebook.getCellTextInput(1)).toBe(SQL_ID_NOM);
  expect(await page.notebook.getCellType(1)).toBe('code');
  // La nouvelle cellule est active.
  const active = await page.evaluate(
    () => (window as any).jupyterapp.shell.currentWidget.content.activeCellIndex
  );
  expect(active).toBe(1);
});

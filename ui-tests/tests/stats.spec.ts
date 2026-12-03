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

async function openStats(page: Page, table: string) {
  await row(page, table).click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Statistiques', exact: true })
    .click();
  const widget = page.locator('.jp-VerticaExplorer-previewWidget:visible');
  await expect(widget).toBeVisible();
  return widget;
}

test('CA-L7-12 : bandeau « estimées » visible en mode échantillon, absent en mode complet', async ({
  page
}) => {
  const mock = await openTree(page);
  const widget = await openStats(page, 'clients');
  const banner = widget.getByRole('note');
  await expect(banner).toContainText(
    'Statistiques estimées sur un échantillon'
  );
  expect(mock.statsBodies.at(-1)).toMatchObject({
    mode: 'sample',
    sampleRows: 10000,
    confirm: false,
    timeoutSeconds: 120
  });
  const info = widget.locator('.jp-VerticaExplorer-previewInfo');
  await expect(info).toContainText(
    'Échantillon : les premières lignes de la table'
  );
  await expect(info).toContainText('10000 lignes lues');
  await expect(info).toContainText('830 ms');

  // Passage au mode complet : confirmation, puis le bandeau disparaît.
  await widget
    .getByRole('button', { name: 'Calculer sur la table complète…' })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Statistiques sur la table complète');
  await dialog.getByRole('button', { name: 'Lancer le calcul' }).click();
  await expect(info).toContainText('Table complète');
  await expect(info).toContainText('1234567 lignes lues');
  await expect(widget.getByRole('note')).toHaveCount(0);
  expect(mock.statsBodies.at(-1)).toMatchObject({
    mode: 'full',
    confirm: true
  });

  // Retour à l'échantillon : le bandeau revient.
  await widget.getByRole('button', { name: 'Revenir à l’échantillon' }).click();
  await expect(widget.getByRole('note')).toBeVisible();
});

test('CA-L7-07 : « Annuler » dans la confirmation ne lance aucun calcul', async ({
  page
}) => {
  const mock = await openTree(page);
  const widget = await openStats(page, 'clients');
  await expect(widget.getByRole('note')).toBeVisible();
  const before = mock.statsBodies.length;

  await widget
    .getByRole('button', { name: 'Calculer sur la table complète…' })
    .click();
  const dialog = page.getByRole('dialog');
  // P-15 : la taille n'est estimée qu'à la demande.
  await expect(
    dialog.getByRole('button', { name: 'Estimer la taille' })
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Estimer la taille' }).click();
  // La taille estimée de la table est affichée (1 234 567, séparateurs français).
  await expect(dialog).toContainText(/1\s234\s567/);
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  await expect(dialog).toHaveCount(0);
  expect(mock.statsBodies.length).toBe(before);
  expect(mock.statsBodies.some(b => b.mode === 'full')).toBe(false);
  await expect(widget.getByRole('note')).toBeVisible(); // toujours en mode échantillon
});

test('tableau colonnes × métriques : valeurs, alignement et tirets', async ({
  page
}) => {
  await openTree(page);
  const widget = await openStats(page, 'clients');
  const age = widget.locator('tbody tr', { hasText: 'age' });
  await expect(age).toContainText('99120');
  await expect(age).toContainText('0,88 %');
  await expect(age).toContainText('41.7');
  const nom = widget.locator('tbody tr', { hasText: 'nom' }).first();
  await expect(nom).toContainText('Adam');
  await expect(nom).toContainText('Zoé');
  // Type non géré : seules les métriques communes, le reste en tiret.
  const photo = widget.locator('tbody tr', { hasText: 'photo' });
  await expect(photo).toContainText('99990');
  const cells = await photo.locator('td').allTextContents();
  expect(cells.filter(c => c === '—').length).toBeGreaterThanOrEqual(7);
  const align = await age
    .locator('td')
    .nth(1)
    .evaluate(el => getComputedStyle(el).textAlign);
  expect(['right', 'end']).toContain(align);
});

test('changer la taille de l’échantillon relance et remplace le résultat', async ({
  page
}) => {
  const mock = await openTree(page);
  const widget = await openStats(page, 'clients');
  const size = widget.getByLabel('Taille de l’échantillon', { exact: true });
  await size.fill('500');
  await widget.getByRole('button', { name: 'Relancer' }).click();
  await expect(widget.locator('.jp-VerticaExplorer-previewInfo')).toContainText(
    '500 lignes lues'
  );
  expect(mock.statsBodies.at(-1)).toMatchObject({
    mode: 'sample',
    sampleRows: 500
  });
  await expect(page.locator('.jp-VerticaExplorer-previewWidget')).toHaveCount(
    1
  );
  for (const bad of ['0', '10000001', '-1', '2.5']) {
    await size.fill(bad);
    await expect(
      widget.getByRole('button', { name: 'Relancer' })
    ).toBeDisabled();
    await expect(widget.getByText(/entier entre 1 et 10000000/)).toBeVisible();
  }
});

test('CA-L7-09 : « Annuler » arrête le calcul lent et affiche « Annulé »', async ({
  page
}) => {
  const mock = await openTree(page);
  const widget = await openStats(page, 'lente');
  await expect(widget.getByText('Exécution en cours')).toBeVisible();
  await widget.getByRole('button', { name: 'Annuler' }).click();
  await expect(widget.getByText('Annulé', { exact: true })).toBeVisible();
  const id = (mock.statsBodies.at(-1) as { executionId: string }).executionId;
  expect(mock.calls).toContain(`POST executions/${id}/cancel`);
});

test('erreur du serveur : message et « Réessayer »', async ({ page }) => {
  await openTree(page);
  const widget = await openStats(page, 'erreur');
  const alert = widget
    .getByRole('alert')
    .filter({ hasText: 'Délai simulé dépassé' });
  await expect(alert).toBeVisible();
  await expect(alert.getByRole('button', { name: 'Réessayer' })).toBeVisible();
});

test('onglet de statistiques : fermé puis rouvert, il s’affiche de nouveau', async ({
  page
}) => {
  const mock = await openTree(page);
  const widget = await openStats(page, 'clients');
  await expect(widget.getByRole('note')).toBeVisible();
  await page
    .locator('.lm-DockPanel-tabBar .lm-TabBar-tab', {
      hasText: 'public.clients'
    })
    .locator('.lm-TabBar-tabCloseIcon')
    .click();
  await expect(page.locator('.jp-VerticaExplorer-previewWidget')).toHaveCount(
    0
  );
  const before = mock.statsBodies.length;
  const again = await openStats(page, 'clients');
  await expect(again.getByRole('note')).toBeVisible();
  expect(mock.statsBodies.length).toBe(before + 1);
});

test('CA-L7-16 : les éléments clés sont mis en évidence, avec légende et infobulle', async ({
  page
}) => {
  await openTree(page);
  const widget = await openStats(page, 'clients');
  await expect(widget.getByRole('group', { name: 'Légende' })).toBeVisible();
  // age : 0,88 % de nulles → niveau « quelques nulles » avec barre et infobulle explicative.
  const rate = widget
    .locator('tbody tr', { hasText: 'age' })
    .locator('td.jp-mod-null-low')
    .first();
  await expect(rate).toHaveAttribute('title', /Quelques valeurs nulles/);
  // La colonne `ref` a toutes ses valeurs distinctes : clé potentielle.
  await expect(
    widget.locator('.jp-VerticaExplorer-badge.jp-mod-key').first()
  ).toBeVisible();
  // Pastille de type par famille.
  await expect(
    widget.locator('.jp-VerticaExplorer-typeChip.jp-mod-numeric').first()
  ).toBeVisible();
});

test('CA-L7-15 : « Aperçu » bascule le même onglet vers l’aperçu', async ({
  page
}) => {
  await openTree(page);
  const widget = await openStats(page, 'clients');
  await widget.getByRole('button', { name: 'Aperçu' }).click();
  await expect(
    page.locator('.lm-DockPanel-tabBar .lm-TabBar-tabLabel', {
      hasText: 'public.clients'
    })
  ).toHaveCount(1);
  await expect(page.locator('.jp-VerticaExplorer-previewWidget')).toHaveCount(
    1
  );
});

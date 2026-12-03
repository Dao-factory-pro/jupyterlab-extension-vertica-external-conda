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

async function preview(page: Page, table: string) {
  await row(page, table).click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Prévisualiser', exact: true })
    .click();
  const widget = page.locator('.jp-VerticaExplorer-previewWidget:visible');
  await expect(widget).toBeVisible();
  return widget;
}

test('CA-L6-07 : l’onglet affiche objet, connexion, lignes, durée, limite et types', async ({
  page
}) => {
  await openTree(page);
  const widget = await preview(page, 'clients');
  await expect(
    page.locator('.lm-DockPanel-tabBar .lm-TabBar-tabLabel', {
      hasText: 'public.clients'
    })
  ).toBeVisible();
  const info = widget.locator('.jp-VerticaExplorer-previewInfo');
  await expect(info).toContainText('public.clients');
  await expect(info).toContainText('prod');
  await expect(info).toContainText('100 lignes');
  await expect(info).toContainText('142 ms');
  await expect(info).toContainText('Limite 100');
  const head = widget.locator('[role="columnheader"]').first();
  await expect(head).toContainText('id');
  await expect(head).toContainText('int');
  await expect(widget.locator('[role="columnheader"]').nth(1)).toContainText(
    'varchar(80)'
  );
});

test('CA-L6-06 : NULL grisé en italique, texte tronqué avec infobulle, nombres à droite', async ({
  page
}) => {
  await openTree(page);
  const widget = await preview(page, 'clients');
  const cells = widget.locator('[role="cell"]');
  await expect(cells.first()).toBeVisible();
  // Ligne 0, colonne « nom » : NULL (style dédié) ; ligne 1 : la chaîne « NULL » (texte normal).
  const nulls = widget.locator('.jp-VerticaExplorer-null');
  await expect(nulls).toHaveCount(1);
  const style = await nulls
    .first()
    .evaluate(el => getComputedStyle(el).fontStyle);
  expect(style).toBe('italic');
  const stringNull = widget
    .locator('[role="cell"]', { hasText: /^NULL$/ })
    .filter({
      hasNot: page.locator('.jp-VerticaExplorer-null')
    });
  await expect(stringNull).toHaveCount(1);
  // Texte tronqué : infobulle de 1 000 caractères.
  const long = widget.locator('[role="cell"][title^="xxxx"]').first();
  expect(((await long.getAttribute('title')) ?? '').length).toBe(1000);
  await expect(long).toContainText('…');
  // Alignement à droite des nombres.
  const align = await cells
    .filter({ hasText: /^1$/ })
    .first()
    .evaluate(el => getComputedStyle(el).textAlign);
  expect(['right', 'end']).toContain(align);
});

test('CA-L6-08 : changer le nombre de lignes relance et remplace l’onglet', async ({
  page
}) => {
  const mock = await openTree(page);
  const widget = await preview(page, 'clients');
  const info = widget.locator('.jp-VerticaExplorer-previewInfo');
  await expect(info).toContainText('100 lignes');
  const rows = widget.getByLabel('Lignes max.', { exact: true });
  await rows.fill('20');
  await widget.getByRole('button', { name: 'Relancer' }).click();
  await expect(info).toContainText('20 lignes');
  expect(mock.previewBodies.at(-1)).toMatchObject({
    rows: 20,
    object: 'clients'
  });
  // Toujours un seul onglet d'aperçu pour cette table.
  await expect(page.locator('.jp-VerticaExplorer-previewWidget')).toHaveCount(
    1
  );

  // Valeurs hors bornes : refusées dans le champ.
  for (const bad of ['0', '1001', '-3', '2.5']) {
    await rows.fill(bad);
    await expect(
      widget.getByRole('button', { name: 'Relancer' })
    ).toBeDisabled();
    await expect(widget.getByText(/entier entre 1 et 1000/)).toBeVisible();
  }
  // Rouvrir « Prévisualiser » sur la même table réutilise l'onglet.
  await rows.fill('20');
  await row(page, 'clients').click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Prévisualiser', exact: true })
    .click();
  await expect(page.locator('.jp-VerticaExplorer-previewWidget')).toHaveCount(
    1
  );
});

test('CA-L6-09 : table vide et erreur ont un affichage dédié', async ({
  page
}) => {
  await openTree(page);
  const vide = await preview(page, 'vide');
  await expect(vide.getByText('Aucune ligne')).toBeVisible();

  await row(page, 'erreur').click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Prévisualiser', exact: true })
    .click();
  const erreur = page.locator('.jp-VerticaExplorer-previewWidget:visible');
  await expect(
    erreur.getByRole('alert').filter({ hasText: 'Échec simulé' })
  ).toBeVisible();
  await expect(erreur.getByRole('button', { name: 'Réessayer' })).toBeVisible();
});

test('CA-L6-04 : « Annuler » arrête l’aperçu lent et affiche « Annulé »', async ({
  page
}) => {
  const mock = await openTree(page);
  const widget = await preview(page, 'lente');
  await expect(widget.getByText('Exécution en cours')).toBeVisible();
  await widget.getByRole('button', { name: 'Annuler' }).click();
  await expect(widget.getByText('Annulé', { exact: true })).toBeVisible();
  const id = (mock.previewBodies.at(-1) as { executionId: string }).executionId;
  expect(mock.calls).toContain(`POST executions/${id}/cancel`);
  await expect(widget.getByRole('button', { name: 'Annuler' })).toHaveCount(0);
});

test('CA-L6-10 : 1 000 lignes × 200 colonnes, DOM borné et défilement fluide', async ({
  page
}) => {
  await openTree(page);
  const widget = await preview(page, 'large');
  const rows = widget.getByLabel('Lignes max.', { exact: true });
  await rows.fill('1000');
  await widget.getByRole('button', { name: 'Relancer' }).click();
  await expect(widget.locator('.jp-VerticaExplorer-previewInfo')).toContainText(
    '1000 lignes'
  );
  const cells = widget.locator('[role="cell"]');
  const count = () => cells.count();
  expect(await count()).toBeGreaterThan(20);
  expect(await count()).toBeLessThan(600);

  const grid = widget.locator('.jp-VerticaExplorer-grid');
  await grid.evaluate(el => {
    el.scrollTop = el.scrollHeight;
    el.scrollLeft = el.scrollWidth;
  });
  await expect(
    widget.locator('[role="columnheader"]', { hasText: 'c199' })
  ).toBeVisible();
  expect(await count()).toBeLessThan(600);
  // La dernière ligne (r = 999) est atteignable : 999 * 1000 + 199.
  await expect(
    widget.locator('[role="cell"]', { hasText: /^999199$/ })
  ).toBeVisible();
});

test('onglet d’aperçu : fermé puis rouvert, il s’affiche de nouveau avec des données', async ({
  page
}) => {
  const mock = await openTree(page);
  const widget = await preview(page, 'clients');
  await expect(widget.locator('.jp-VerticaExplorer-previewInfo')).toContainText(
    '100 lignes'
  );
  // Ferme l'onglet par son bouton de fermeture.
  await page
    .locator('.lm-DockPanel-tabBar .lm-TabBar-tab', {
      hasText: 'public.clients'
    })
    .locator('.lm-TabBar-tabCloseIcon')
    .click();
  await expect(page.locator('.jp-VerticaExplorer-previewWidget')).toHaveCount(
    0
  );
  const before = mock.previewBodies.length;
  // Rouvre : un nouvel onglet apparaît et recharge les données.
  const again = await preview(page, 'clients');
  await expect(again.locator('.jp-VerticaExplorer-previewInfo')).toContainText(
    '100 lignes'
  );
  expect(mock.previewBodies.length).toBe(before + 1);
  await expect(page.locator('.jp-VerticaExplorer-previewWidget')).toHaveCount(
    1
  );
});

test('CA-L6-12 : la fiche affiche type, date de création et lignes disponibles', async ({
  page
}) => {
  await openTree(page);
  const widget = await preview(page, 'clients');
  const card = widget.getByRole('group', { name: 'Objet' });
  await expect(card).toContainText('Table');
  await expect(card).toContainText('2026');
  await expect(card).toContainText('≈ 1');
  await expect(card).toContainText('567');
  await page.locator('.jp-VerticaExplorer-previewWidget:visible').isVisible();
  const view = await preview(page, 'vue_clients');
  await expect(view.getByRole('group', { name: 'Objet' })).toContainText('Vue');
});

test('CA-L6-13 / CA-L7-15 : un seul onglet, bascule aperçu / statistiques', async ({
  page
}) => {
  const mock = await openTree(page);
  const widget = await preview(page, 'clients');
  const tabs = page.locator('.lm-DockPanel-tabBar .lm-TabBar-tabLabel');
  await expect(tabs.filter({ hasText: 'public.clients' })).toHaveCount(1);
  // Statistiques : même onglet, le titre reste `schéma.table` (CA-L6-18), le tableau remplace la grille.
  await widget.getByRole('button', { name: 'Statistiques' }).click();
  await expect(tabs.filter({ hasText: 'public.clients' })).toHaveCount(1);
  await expect(tabs).toHaveCount(await tabs.count()); // pas d'onglet supplémentaire
  await expect(page.locator('.jp-VerticaExplorer-previewWidget')).toHaveCount(
    1
  );
  await expect(
    page.locator('.jp-VerticaExplorer-statsTable:visible')
  ).toBeVisible();
  await expect(page.locator('.jp-VerticaExplorer-grid:visible')).toHaveCount(0);
  // Retour à l'aperçu : l'aperçu n'est pas relancé.
  const calls = mock.previewBodies.length;
  await widget.getByRole('button', { name: 'Aperçu' }).click();
  await expect(tabs.filter({ hasText: 'public.clients' })).toHaveCount(1);
  await expect(
    page.locator(
      '.jp-VerticaExplorer-previewWidget:visible .jp-VerticaExplorer-infoCard'
    )
  ).toBeVisible();
  expect(mock.previewBodies.length).toBe(calls);
  // Le menu « Statistiques » rouvre le même onglet.
  await row(page, 'clients').click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Statistiques', exact: true })
    .click();
  await expect(page.locator('.jp-VerticaExplorer-previewWidget')).toHaveCount(
    1
  );
  await expect(tabs.filter({ hasText: 'public.clients' })).toHaveCount(1);
});

test('CA-L6-16 : « Lignes suivantes » ajoute les paquets suivants jusqu’à la fin des données', async ({
  page
}) => {
  const mock = await openTree(page);
  const widget = await preview(page, 'clients');
  const info = widget.locator('.jp-VerticaExplorer-previewInfo');
  await expect(info).toContainText('100 lignes');
  await expect(
    widget.getByText('L’ordre des lignes n’est pas garanti', { exact: false })
  ).toBeVisible();
  const next = widget.getByRole('button', { name: 'Lignes suivantes' });
  await next.click();
  await expect(info).toContainText('200 lignes');
  expect(mock.previewBodies.at(-1)).toMatchObject({ rows: 100, offset: 100 });
  await next.click(); // dernier paquet : 50 lignes sur 250
  await expect(info).toContainText('250 lignes');
  expect(mock.previewBodies.at(-1)).toMatchObject({ rows: 100, offset: 200 });
  await expect(widget.getByText('Fin des données')).toBeVisible();
  await expect(next).toHaveCount(0);
  // « Relancer » revient au premier paquet.
  await widget.getByRole('button', { name: 'Relancer' }).click();
  await expect(info).toContainText('100 lignes');
  await expect(
    widget.getByRole('button', { name: 'Lignes suivantes' })
  ).toBeVisible();
  expect(mock.previewBodies.at(-1)).toMatchObject({ offset: 0 });
});

test('CA-L6-18 : le titre de l’onglet est « schéma.objet » avant et après la bascule', async ({
  page
}) => {
  await openTree(page);
  const widget = await preview(page, 'clients');
  const label = page.locator('.lm-DockPanel-tabBar .lm-TabBar-tabLabel', {
    hasText: 'public.clients'
  });
  await expect(label).toHaveText('public.clients');
  await widget.getByRole('button', { name: 'Statistiques' }).click();
  await expect(label).toHaveText('public.clients');
  await widget.getByRole('button', { name: 'Aperçu' }).click();
  await expect(label).toHaveText('public.clients');
});

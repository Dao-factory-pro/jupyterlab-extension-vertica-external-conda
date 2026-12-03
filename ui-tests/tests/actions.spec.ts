import { galata, expect, test } from '@jupyterlab/galata';
import type { Page } from '@playwright/test';

import { mockApi } from './mock-api';

test.use({ autoGoto: false });

const TAB = '.jp-SideBar .lm-TabBar-tab[data-id="vertica-explorer:panel"]';

const row = (page: Page, label: string) =>
  page.locator('[role="treeitem"]', { hasText: label }).first();

/** Ouvre le panneau, choisit « prod », ouvre public puis la table clients. */
async function openTree(page: Page): Promise<void> {
  await mockApi(page);
  await page.goto();
  await page.locator(TAB).click();
  await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
  await row(page, 'public').click();
  await row(page, 'public').press('ArrowRight');
  await expect(row(page, 'clients')).toBeVisible();
  await row(page, 'clients')
    .locator('.jp-VerticaExplorer-caret')
    .first()
    .click();
  await expect(row(page, 'nom')).toBeVisible();
}

async function menuLabels(page: Page): Promise<string[]> {
  const menu = page.locator('.lm-Menu.jp-ContextMenu, .lm-Menu').last();
  await expect(menu).toBeVisible();
  // JupyterLab ajoute une ligne d'aide « Shift+Right Click… » : ce n'est pas une action.
  return (await menu.locator('.lm-Menu-itemLabel').allTextContents())
    .map(t => t.trim())
    .filter(t => t !== '' && !t.startsWith('Shift+')); // séparateurs : libellé vide
}

test('CA-L4-01 : le menu contextuel propose exactement les actions de chaque type', async ({
  page
}) => {
  await openTree(page);
  const cases: [string, string[]][] = [
    [
      'public',
      [
        'Copier le nom',
        'Insérer le nom',
        'Limiter le filtre à ce schéma',
        'Actualiser ce schéma'
      ]
    ],
    // Les lots 5 à 8 ajoutent « Générer un SELECT », « Prévisualiser », « Statistiques » et « Requête SQL »

    [
      'clients',
      [
        'Copier le nom',
        'Copier le nom avec schéma',
        'Insérer le nom',
        'Générer un SELECT',
        'Prévisualiser',
        'Statistiques',
        'Requête SQL',
        'Limiter le filtre à ce schéma'
      ]
    ],
    [
      'vue_clients',
      [
        'Copier le nom',
        'Copier le nom avec schéma',
        'Insérer le nom',
        'Générer un SELECT',
        'Prévisualiser',
        'Statistiques',
        'Requête SQL',
        'Limiter le filtre à ce schéma'
      ]
    ],
    [
      'nom',
      [
        'Copier le nom',
        'Copier le nom avec schéma',
        'Insérer le nom',
        'Limiter le filtre à ce schéma'
      ]
    ]
  ];
  for (const [label, expected] of cases) {
    await row(page, label).click({ button: 'right' });
    expect(await menuLabels(page), label).toEqual(expected);
    await page.keyboard.press('Escape');
  }
});

test('CA-L4-12 : les trois commandes sont dans la palette', async ({
  page
}) => {
  await openTree(page);
  await page.evaluate(() =>
    (window as any).jupyterapp.commands.execute(
      'apputils:activate-command-palette'
    )
  );
  const palette = page.locator('#command-palette');
  await expect(palette).toBeVisible();
  await palette.locator('input').fill('Vertica');
  for (const name of [
    'Copier le nom',
    'Copier le nom avec schéma',
    'Insérer le nom'
  ]) {
    await expect(
      palette.locator('.lm-CommandPalette-itemLabel', { hasText: name }).first()
    ).toBeVisible();
  }
});

test.describe('avec un notebook actif', () => {
  async function notebookWith(page: Page, text: string): Promise<void> {
    await page.notebook.createNew();
    await page.notebook.setCell(0, 'code', text);
  }

  test('CA-L4-04 : insertion au curseur sans écraser, ou à la place de la sélection', async ({
    page
  }) => {
    await openTree(page);
    await notebookWith(page, 'SELECT  FROM x');
    // Curseur juste après « SELECT ».
    await page.notebook.enterCellEditingMode(0);
    await page.keyboard.press('Control+Home');
    for (let i = 0; i < 7; i++) {
      await page.keyboard.press('ArrowRight');
    }
    await row(page, 'clients').click({ button: 'right' });
    await page
      .getByRole('menuitem', { name: 'Insérer le nom', exact: true })
      .click();
    await expect
      .poll(() => page.notebook.getCellTextInput(0))
      .toBe('SELECT public.clients FROM x');

    // Avec une sélection : remplacée.
    await page.notebook.setCell(0, 'code', 'abc XXX def');
    await page.notebook.enterCellEditingMode(0);
    await page.keyboard.press('Control+Home');
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('ArrowRight');
    }
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Shift+ArrowRight');
    }
    await row(page, 'nom').click({ button: 'right' });
    await page
      .getByRole('menuitem', { name: 'Insérer le nom', exact: true })
      .click();
    await expect
      .poll(() => page.notebook.getCellTextInput(0))
      .toBe('abc nom def');
  });

  test('CA-L4-05 : schéma, table, colonne donnent nom, nom qualifié, nom de colonne', async ({
    page
  }) => {
    await openTree(page);
    await notebookWith(page, '');
    const expected: [string, string][] = [
      ['public', 'public'],
      ['clients', 'public.clients'],
      ['nom', 'nom']
    ];
    for (const [label, text] of expected) {
      // Tout sélectionner : l'insertion remplace le contenu précédent.
      await page.notebook.enterCellEditingMode(0);
      await page.keyboard.press('Control+A');
      await row(page, label).click({ button: 'right' });
      await page
        .getByRole('menuitem', { name: 'Insérer le nom', exact: true })
        .click();
      await expect.poll(() => page.notebook.getCellTextInput(0)).toBe(text);
    }
  });

  test.use({
    mockSettings: {
      ...galata.DEFAULT_SETTINGS,
      'jupyterlab-vertica-explorer:plugin': {
        language: 'fr',
        doubleClickAction: 'insert'
      }
    }
  });

  test('CA-L4-06 : le double-clic insère (réglage insert) et ne déplie pas', async ({
    page
  }) => {
    await openTree(page);
    await notebookWith(page, '');
    await page.notebook.enterCellEditingMode(0);
    const view = row(page, 'vue_clients');
    await view.dblclick();
    await expect
      .poll(() => page.notebook.getCellTextInput(0))
      .toBe('public.vue_clients');
    await expect(view).toHaveAttribute('aria-expanded', 'false');
  });
});

test.describe('doubleClickAction = copy', () => {
  test.use({
    mockSettings: {
      ...galata.DEFAULT_SETTINGS,
      'jupyterlab-vertica-explorer:plugin': {
        language: 'fr',
        doubleClickAction: 'copy'
      }
    }
  });

  test('CA-L4-06 : le double-clic copie et ne déplie pas', async ({
    page,
    context
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openTree(page);
    const view = row(page, 'vue_clients');
    await view.dblclick();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe('public.vue_clients');
    await expect(view).toHaveAttribute('aria-expanded', 'false');
  });
});

test('CA-L4-09 / CA-L4-10 : sans document actif, copie dans le presse-papiers et notifie', async ({
  page,
  context
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openTree(page);
  await row(page, 'clients').click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Insérer le nom', exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('public.clients');
  await expect(
    page.getByText(/presse-papiers.*public\.clients/).first()
  ).toBeVisible();

  // Chaque copie notifie aussi.
  await row(page, 'nom').click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Copier le nom', exact: true })
    .click();
  await expect(page.getByText('Copié : nom').first()).toBeVisible();
});

test('CA-L4-13 : insertion dans le dernier notebook utilisé, même sous un onglet d’aperçu', async ({
  page
}) => {
  await openTree(page);
  await page.notebook.createNew();
  await page.notebook.setCell(0, 'code', '');
  await page.notebook.enterCellEditingMode(0);
  // Un onglet d'aperçu passe devant le notebook.
  await row(page, 'clients').click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Prévisualiser', exact: true })
    .click();
  await expect(
    page.locator('.jp-VerticaExplorer-previewWidget:visible')
  ).toBeVisible();
  // L'insertion depuis l'arbre atteint quand même le notebook, qui revient au premier plan.
  await row(page, 'vue_clients').click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Insérer le nom', exact: true })
    .click();
  // La notification se ferme vite : on la vérifie en premier.
  await expect(
    page
      .getByText(
        /Inséré dans Untitled\d*\.ipynb, cellule 1 : public\.vue_clients/
      )
      .first()
  ).toBeVisible();
  await expect
    .poll(() => page.notebook.getCellTextInput(0))
    .toBe('public.vue_clients');
  await expect(page.locator('.jp-NotebookPanel:visible')).toBeVisible();
  await expect(
    page.locator('.jp-VerticaExplorer-previewWidget:visible')
  ).toHaveCount(0);
});

const EMPTY_NOTEBOOK = JSON.stringify({
  cells: [
    {
      cell_type: 'code',
      execution_count: null,
      metadata: {},
      outputs: [],
      source: []
    }
  ],
  metadata: {
    kernelspec: {
      display_name: 'Python 3',
      language: 'python',
      name: 'python3'
    }
  },
  nbformat: 4,
  nbformat_minor: 5
});

test('CA-L4-14 : avec deux notebooks, l’insertion va dans le dernier utilisé', async ({
  page,
  tmpPath
}) => {
  await openTree(page);
  await page.contents.uploadContent(
    EMPTY_NOTEBOOK,
    'text',
    `${tmpPath}/un.ipynb`
  );
  await page.contents.uploadContent(
    EMPTY_NOTEBOOK,
    'text',
    `${tmpPath}/deux.ipynb`
  );
  for (const name of ['un.ipynb', 'deux.ipynb']) {
    await page.evaluate(async path => {
      await (window as any).jupyterapp.commands.execute('docmanager:open', {
        path
      });
    }, `${tmpPath}/${name}`);
    await expect(
      page.locator('.lm-DockPanel-tabBar .lm-TabBar-tab', { hasText: name })
    ).toBeVisible();
  }
  const tab = (name: string) =>
    page.locator('.lm-DockPanel-tabBar .lm-TabBar-tab', { hasText: name });
  // « un » devient le dernier notebook utilisé.
  await tab('un.ipynb').click();
  await page.notebook.enterCellEditingMode(0);
  await row(page, 'clients').click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Insérer le nom', exact: true })
    .click();
  await expect(
    page.getByText(/Inséré dans un\.ipynb, cellule 1 : public\.clients/).first()
  ).toBeVisible();
  await expect
    .poll(() => page.notebook.getCellTextInput(0))
    .toBe('public.clients');

  // Puis on revient sur le second : il devient le dernier utilisé.
  await tab('deux.ipynb').click();
  await page.notebook.enterCellEditingMode(0);
  await row(page, 'nom').click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Insérer le nom', exact: true })
    .click();
  await expect(
    page.getByText(/Inséré dans deux\.ipynb, cellule 1 : nom/).first()
  ).toBeVisible();
  await expect.poll(() => page.notebook.getCellTextInput(0)).toBe('nom');
});

test('CA-L4-06 : par défaut, le double-clic sur une table ouvre l’aperçu', async ({
  page
}) => {
  await openTree(page);
  await row(page, 'vue_clients').dblclick();
  await expect(
    page.locator('.lm-DockPanel-tabBar .lm-TabBar-tabLabel', {
      hasText: 'public.vue_clients'
    })
  ).toBeVisible();
  await expect(row(page, 'vue_clients')).toHaveAttribute(
    'aria-expanded',
    'false'
  );
});

test('P-12 : « Actualiser ce schéma » vide le cache de ce schéma seulement', async ({
  page
}) => {
  const mock = await mockApi(page);
  await page.goto();
  await page.locator(TAB).click();
  await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
  await row(page, 'public').click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Actualiser ce schéma', exact: true })
    .click();
  await expect
    .poll(() =>
      mock.calls.some(
        c => c === 'POST connections/prod/schemas/public/catalog/refresh'
      )
    )
    .toBe(true);
  // Le catalogue entier n'est pas relu : pas de POST sur connections/prod/catalog/refresh.
  expect(
    mock.calls.some(c => c === 'POST connections/prod/catalog/refresh')
  ).toBe(false);
});

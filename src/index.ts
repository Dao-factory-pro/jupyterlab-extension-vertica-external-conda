import {
  ILayoutRestorer,
  JupyterFrontEnd,
  JupyterFrontEndPlugin
} from '@jupyterlab/application';
import { ICommandPalette, Notification } from '@jupyterlab/apputils';
import * as React from 'react';
import { INotebookTracker } from '@jupyterlab/notebook';
import { ISettingRegistry } from '@jupyterlab/settingregistry';
import { IStateDB } from '@jupyterlab/statedb';
import type { ReadonlyPartialJSONValue } from '@lumino/coreutils';

import { HttpExplorerApi, IExplorerApi, IServerLimits, getHealth } from './api';
import { watchExternalRequests } from './network-guard';
import { Dialog, showDialog } from '@jupyterlab/apputils';
import { IEditorServices } from '@jupyterlab/codeeditor';
import { IDocumentManager } from '@jupyterlab/docmanager';
import { IDefaultFileBrowser } from '@jupyterlab/filebrowser';
import { ITranslator } from '@jupyterlab/translation';
import {
  labels,
  onLanguageChange,
  resolveLanguage,
  setLanguage
} from './labels';
// Le panneau est ajoute des l'activation : pas de chargement differe possible.
/* eslint-disable jupyter/prefer-lazy-imports */
import { ActionsController, copyToClipboard } from './actions/controller';
import { TargetResolver } from './actions/insert';
import { openSelectDialog } from './actions/select-dialog';
import { PreviewController } from './preview/controller';
import { StatsController } from './stats/controller';
import { confirmFullDialog } from './stats/StatsView';
import { ObjectWidget, TabMode } from './object-tab';
import { NAME_ACTIONS, NameAction, actionsFor } from './actions/names';
import { capped } from './server-limits';
import { FileDialog } from '@jupyterlab/filebrowser';
import { loadFilter } from './load/form';
import { openLoadDialog } from './load/dialog';
import { PANEL_ID, VerticaPanel } from './panel';
import { INodePath, TreeModel } from './tree/model';
import { quoteIdent } from './quoting';
import { createFileService, ICsvPrefs } from './files/service';
import { ApiCompletionData } from './sql/completion';
import { SqlHistory } from './sql/history';
import { SqlController } from './sql/controller';
import { SqlWidget } from './sql/SqlWidget';
/* eslint-enable jupyter/prefer-lazy-imports */

const PLUGIN_ID = 'jupyterlab-vertica-explorer:plugin';
const LAST_CONNECTION_KEY = 'vertica-explorer:lastConnection';
const LAST_LOGIN_KEY = 'vertica-explorer:lastLogin';

/**
 * Ordre des entrees du menu contextuel, par theme (P-17, decoupage valide) :
 * Copier | Inserer et generer | Explorer | Filtrer | Catalogue (schema seulement).
 */
const MENU_RANK = {
  'copy-name': 10,
  'copy-qualified-name': 11,
  'insert-name': 12,
  select: 13,
  verticapy: 13.2,
  preview: 14,
  stats: 15,
  'sql-here': 16,
  'pin-schema': 17,
  'refresh-schema': 18,
  'load-file': 16.8
} as const;

/** Separateurs du menu contextuel entre les themes. */
const MENU_SEPARATORS = [11.5, 13.5, 16.5] as const;
const MENU_SEPARATOR_CATALOG = 17.5;

/**
 * Plugin principal : panneau lateral gauche, arbre des objets et parametres.
 */
const plugin: JupyterFrontEndPlugin<void> = {
  id: PLUGIN_ID,
  description: 'Panneau JupyterLab pour explorer une base Vertica',
  autoStart: true,
  optional: [
    ISettingRegistry,
    ILayoutRestorer,
    IStateDB,
    INotebookTracker,
    ICommandPalette,
    IEditorServices,
    ITranslator,
    IDefaultFileBrowser,
    IDocumentManager
  ],
  activate: (
    app: JupyterFrontEnd,
    settingRegistry: ISettingRegistry | null,
    restorer: ILayoutRestorer | null,
    state: IStateDB | null,
    notebooks: INotebookTracker | null,
    palette: ICommandPalette | null,
    editorServices: IEditorServices | null,
    translator: ITranslator | null,
    fileBrowser: IDefaultFileBrowser | null,
    docManager: IDocumentManager | null
  ) => {
    // Langue : `auto` suit celle de JupyterLab (reglage `language`, lot 0).
    setLanguage(resolveLanguage('auto', translator?.languageCode));
    // D-72 : toute requête de données de la page vers une autre origine est signalée (une fois par hôte).
    watchExternalRequests(({ host, url }) => {
      console.warn(`[vertica-explorer] ${labels.networkWatch} ${url}`);
      Notification.warning(`${labels.networkWatch} ${host}`, {
        autoClose: 10000
      });
    });
    const httpApi = new HttpExplorerApi();
    const api: IExplorerApi = httpApi;
    const loginStore = state
      ? {
          get: async () =>
            ((await state.fetch(LAST_LOGIN_KEY)) as string | undefined) ?? null,
          set: async (value: string) => {
            await state.save(LAST_LOGIN_KEY, value);
          }
        }
      : undefined;
    const authenticate = (
      connection: string,
      write = false
    ): Promise<boolean> =>
      import('./auth/dialog').then(m =>
        m.openAuthDialog({ api, connection, write, loginStore })
      );
    let pinSettings: ISettingRegistry.ISettings | null = null;
    const model = new TreeModel({
      api,
      authenticate: connection => authenticate(connection),
      pageSize: 200,
      includeSystem: false,
      defaultConnection: '',
      storage: state
        ? {
            get: async () =>
              ((await state.fetch(LAST_CONNECTION_KEY)) as
                string | undefined) ?? null,
            set: async value => {
              await state.save(LAST_CONNECTION_KEY, value);
            }
          }
        : undefined,
      // Epingles : reglage utilisateur `pinnedSchemas` (charge avant model.init(), voir start()).
      pinStorage: {
        get: async () =>
          (pinSettings?.get('pinnedSchemas').composite as
            Record<string, string[]> | undefined) ?? {},
        set: async value => {
          await pinSettings?.set('pinnedSchemas', value);
        }
      }
    });
    // Fichiers (lot 9) : ecriture dans le repertoire courant de l'explorateur de fichiers, sans
    // telechargement ; historique SQL partage, conserve dans l'espace de travail (EXG-L9-05).
    // Preferences d'export CSV : mises a jour par les reglages utilisateur (E-05).
    const csvPrefs: ICsvPrefs = {
      ask: 'risk',
      delimiter: ',',
      quoteAll: false,
      special: 'keep'
    };
    const files = createFileService({
      getCsvPrefs: () => csvPrefs,
      contents: app.serviceManager.contents,
      getDirectory: () => fileBrowser?.model.path ?? '',
      docManager,
      openDirectory: path => {
        void app.commands.execute('filebrowser:go-to-path', { path });
      }
    });
    const HISTORY_KEY = 'vertica-explorer:sqlHistory';
    const sqlHistory = new SqlHistory(
      state
        ? {
            load: () => state.fetch(HISTORY_KEY),
            save: entries =>
              state.save(
                HISTORY_KEY,
                entries as unknown as ReadonlyPartialJSONValue
              )
          }
        : null
    );
    const panel = new VerticaPanel(model);
    app.shell.add(panel, 'left', { rank: 700 });
    restorer?.add(panel, PANEL_ID);

    // Copie et insertion de noms (lot 4).
    let doubleClickAction: 'insert' | 'copy' = 'insert';
    let selectDefaultLimit = 100;
    let previewDefaultRows = 1000;
    let userPreviewMaxRows = 100000;
    // Plafonds annoncés par le serveur (lot 29) ; le plus bas de ceux du serveur et de l'utilisateur s'applique.
    let serverLimits: IServerLimits | null = null;
    let previewMaxRows = 100000;
    let queryTimeoutSeconds = 1800;
    let statsTimeoutSeconds = 120;
    let statsSampleRows = 10000;
    let userStatsMaxSampleRows = 10000000;
    let statsMaxSampleRows = 10000000;
    let sqlDefaultRows = 1000;
    let userSqlMaxRows = 100000;
    let sqlMaxRows = 100000;
    // Cible d'insertion (P-14) : la fenêtre active seulement (notebook ou fenêtre SQL).
    const resolver = new TargetResolver(
      app.shell as unknown as ConstructorParameters<typeof TargetResolver>[0],
      notebooks,
      () => sqlWidgets
    );
    const controller = new ActionsController(model, {
      getTarget: () => resolver.resolve(),
      copyToClipboard,
      notify: (kind, message) => {
        Notification[kind](message, { autoClose: 2500 });
      },
      getDoubleClickAction: () => doubleClickAction,
      insertInSql: text => {
        const target = resolver.resolveSql();
        if (!target) {
          return false;
        }
        target.replaceSelection(text);
        return true;
      },
      openPreview: nodeId => {
        const node = model.nodes.get(nodeId);
        if (node) {
          model.select(nodeId);
          void app.commands.execute(PREVIEW_COMMAND, { nodeId });
        }
      },
      buildSelect: (connection, schema, object, columns, limit) =>
        api.buildSelect(connection, schema, object, columns, limit)
    });
    model.onDoubleClick(
      (node, mods) => void controller.doubleClick(node.id, mods)
    );
    model.dragText = id => controller.dragText(id);

    const commandLabels: Record<NameAction, () => string> = {
      'copy-name': () => labels.copyName,
      'copy-qualified-name': () => labels.copyQualifiedName,
      'insert-name': () => labels.insertName
    };
    for (const action of NAME_ACTIONS) {
      const id = `vertica-explorer:${action}`;
      app.commands.addCommand(id, {
        label: commandLabels[action],
        describedBy: {
          args: {
            type: 'object',
            properties: {
              nodeId: {
                type: 'string',
                description:
                  "Identifiant du noeud de l'arbre (défaut : sélection)"
              }
            }
          }
        },
        isEnabled: () => controller.isEnabled(action),
        execute: args => {
          const nodeId = (args as { nodeId?: string }).nodeId;
          return controller.run(action, { nodeId });
        }
      });
      palette?.addItem({ command: id, category: labels.paletteCategory });
    }
    // Actualisation d'un schema (P-12) : vide le cache de ce schema et relit son niveau.
    const REFRESH_SCHEMA_COMMAND = 'vertica-explorer:refresh-schema';
    app.commands.addCommand(REFRESH_SCHEMA_COMMAND, {
      label: () => labels.refreshSchema,
      describedBy: {
        args: {
          type: 'object',
          properties: {
            nodeId: {
              type: 'string',
              description: 'Identifiant du schéma (défaut : sélection)'
            }
          }
        }
      },
      isEnabled: () =>
        model.nodes.get(model.selectedId ?? '')?.type === 'schema',
      execute: args => {
        const id = (args as { nodeId?: string }).nodeId ?? model.selectedId;
        const schema = id ? model.nodes.get(id)?.path.schema : undefined;
        if (schema) {
          void model.refreshSchema(schema);
        }
      }
    });
    app.contextMenu.addItem({
      type: 'separator',
      selector: '.jp-VerticaExplorer-row[data-node-type="schema"]',
      rank: MENU_SEPARATOR_CATALOG
    });
    app.contextMenu.addItem({
      command: REFRESH_SCHEMA_COMMAND,
      selector: '.jp-VerticaExplorer-row[data-node-type="schema"]',
      rank: MENU_RANK['refresh-schema']
    });

    // Chargement d'un fichier local dans un schema en ecriture (lot 31).
    const LOAD_COMMAND = 'vertica-explorer:load-file';
    const writableSchema = (args?: unknown) => {
      const id =
        (args as { nodeId?: string } | undefined)?.nodeId ?? model.selectedId;
      const node = id ? model.nodes.get(id) : undefined;
      return node?.type === 'schema' && node.access === 'write'
        ? node
        : undefined;
    };
    app.commands.addCommand(LOAD_COMMAND, {
      label: () => labels.loadFileMenu,
      describedBy: {
        args: {
          type: 'object',
          properties: {
            nodeId: {
              type: 'string',
              description:
                'Identifiant du schéma en écriture (défaut : sélection)'
            }
          }
        }
      },
      isEnabled: () => writableSchema() !== undefined && docManager !== null,
      execute: async args => {
        const node = writableSchema(args);
        const schema = node?.path.schema;
        if (!node || !schema || !docManager) {
          return;
        }
        const chosen = await FileDialog.getOpenFiles({
          manager: docManager,
          title: labels.loadPickTitle,
          defaultPath: fileBrowser?.model.path ?? '',
          filter: loadFilter
        });
        const file = chosen.button.accept ? chosen.value?.[0] : undefined;
        if (!file) {
          return;
        }
        openLoadDialog({
          api: httpApi,
          connection: node.path.connection,
          schema,
          path: file.path,
          onLoaded: () => void model.refreshSchema(schema)
        });
      }
    });
    palette?.addItem({
      command: LOAD_COMMAND,
      category: labels.paletteCategory
    });
    app.contextMenu.addItem({
      command: LOAD_COMMAND,
      selector: '.jp-VerticaExplorer-row[data-node-type="schema"]',
      rank: MENU_RANK['load-file']
    });

    // Epingles (lot 3, EXG-L3-11) : menu contextuel et palette uniquement.
    const PIN_COMMAND = 'vertica-explorer:pin-schema';
    const schemaOf = (args?: unknown) => {
      const id =
        (args as { nodeId?: string } | undefined)?.nodeId ?? model.selectedId;
      return id ? model.nodes.get(id)?.path.schema : undefined;
    };
    app.commands.addCommand(PIN_COMMAND, {
      label: args => {
        const schema = schemaOf(args);
        return schema && model.isPinned(schema)
          ? labels.unpinCommand
          : labels.pinCommand;
      },
      describedBy: {
        args: {
          type: 'object',
          properties: {
            nodeId: {
              type: 'string',
              description: 'Identifiant du noeud (défaut : sélection)'
            }
          }
        }
      },
      isEnabled: () => !!model.selectedId,
      execute: args => {
        const schema = schemaOf(args);
        if (schema) {
          model.togglePin(schema);
        }
      }
    });
    palette?.addItem({
      command: PIN_COMMAND,
      category: labels.paletteCategory
    });
    for (const type of ['schema', 'table', 'view', 'column'] as const) {
      app.contextMenu.addItem({
        command: PIN_COMMAND,
        selector: `.jp-VerticaExplorer-row[data-node-type="${type}"]`,
        rank: MENU_RANK['pin-schema']
      });
    }

    // Generation de SELECT (lot 5) : table et vue, avec boite de dialogue.
    const SELECT_COMMAND = 'vertica-explorer:generate-select';
    const selectableNode = (nodeId?: string) => {
      const node = nodeId
        ? model.nodes.get(nodeId)
        : model.selectedNodes().length === 1
          ? model.selectedNodes()[0]
          : undefined;
      return node && (node.type === 'table' || node.type === 'view')
        ? node
        : undefined;
    };
    app.commands.addCommand(SELECT_COMMAND, {
      label: () => labels.generateSelect,
      describedBy: {
        args: {
          type: 'object',
          properties: {
            nodeId: {
              type: 'string',
              description: 'Identifiant de la table ou vue (défaut : sélection)'
            }
          }
        }
      },
      isEnabled: () => selectableNode() !== undefined,
      execute: args => {
        const node = selectableNode((args as { nodeId?: string }).nodeId);
        if (!node) {
          return;
        }
        const { connection, schema, object } = node.path;
        openSelectDialog({
          title: `${labels.generateSelect} — ${schema}.${object}`,
          loadColumns: () =>
            api.listColumns(connection, schema as string, object as string),
          defaultLimit: selectDefaultLimit,
          onSubmit: (columns, limit, mode) =>
            controller.generateSelect(node.id, columns, limit, mode)
        });
      }
    });
    palette?.addItem({
      command: SELECT_COMMAND,
      category: labels.paletteCategory
    });
    for (const type of ['table', 'view'] as const) {
      app.contextMenu.addItem({
        command: SELECT_COMMAND,
        selector: `.jp-VerticaExplorer-row[data-node-type="${type}"]`,
        rank: MENU_RANK.select
      });
    }

    // Code VerticaPy dans le notebook (lot 28) : vDataFrame ou magic SQL.
    for (const [id, mode, label] of [
      [
        'vertica-explorer:insert-verticapy',
        'vdf',
        () => labels.insertVerticaPy
      ],
      [
        'vertica-explorer:insert-magic-sql',
        'magic',
        () => labels.insertMagicSql
      ]
    ] as const) {
      app.commands.addCommand(id, {
        label,
        describedBy: {
          args: {
            type: 'object',
            properties: {
              nodeId: {
                type: 'string',
                description:
                  'Identifiant de la table ou vue (défaut : sélection)'
              }
            }
          }
        },
        isEnabled: () => selectableNode() !== undefined,
        execute: args => {
          const node = selectableNode((args as { nodeId?: string }).nodeId);
          if (node) {
            controller.insertVerticaPy(node.id, mode, selectDefaultLimit);
          }
        }
      });
      for (const type of ['table', 'view'] as const) {
        app.contextMenu.addItem({
          command: id,
          selector: `.jp-VerticaExplorer-row[data-node-type="${type}"]`,
          rank: MENU_RANK.verticapy
        });
      }
    }

    // Apercu des donnees (lot 6) : onglet dans la zone principale, un par table ou vue.
    const PREVIEW_COMMAND = 'vertica-explorer:preview';
    const tabs = new Map<string, ObjectWidget>();
    interface ITarget {
      connection: string;
      schema: string;
      object: string;
    }
    const keyOf = (t: ITarget) => `${t.connection}|${t.schema}|${t.object}`;
    // Un seul onglet par objet : apercu et statistiques s'y alternent (EXG-L6-12, EXG-L7-11).
    // `rerun` relance le calcul d'un onglet existant (EXG-L6-08) ; un onglet ferme mais non
    // detruit est rattache de nouveau a la zone principale.
    const openObject = (target: ITarget, mode: TabMode, rerun = true): void => {
      const key = keyOf(target);
      let widget = tabs.get(key);
      if (!widget || widget.isDisposed) {
        widget = new ObjectWidget(
          new PreviewController({
            api,
            target,
            getTimeoutSeconds: () => queryTimeoutSeconds,
            getMaxRows: () => previewMaxRows
          }),
          new StatsController(
            {
              api,
              target,
              getTimeoutSeconds: () => statsTimeoutSeconds,
              getMaxSampleRows: () => statsMaxSampleRows,
              confirmFull: confirmFullDialog
            },
            Math.min(statsSampleRows, statsMaxSampleRows)
          ),
          () => previewMaxRows,
          () => statsMaxSampleRows,
          Math.min(previewDefaultRows, previewMaxRows),
          files
        );
        tabs.set(key, widget);
        const created = widget;
        created.disposed.connect(() => tabs.delete(key));
        app.shell.add(created, 'main');
      } else if (!widget.isAttached) {
        app.shell.add(widget, 'main');
      }
      widget.showMode(mode, rerun);
      app.shell.activateById(widget.id);
    };
    const openPreview = (target: ITarget, rerun = true): void =>
      openObject(target, 'preview', rerun);
    const openStats = (target: ITarget, rerun = true): void =>
      openObject(target, 'stats', rerun);
    const targetOf = (node: { path: INodePath }): ITarget => ({
      connection: node.path.connection,
      schema: node.path.schema as string,
      object: node.path.object as string
    });
    app.commands.addCommand(PREVIEW_COMMAND, {
      label: () => labels.preview,
      describedBy: {
        args: {
          type: 'object',
          properties: {
            nodeId: {
              type: 'string',
              description: 'Identifiant de la table ou vue (défaut : sélection)'
            }
          }
        }
      },
      isEnabled: () => selectableNode() !== undefined,
      execute: args => {
        const node = selectableNode((args as { nodeId?: string }).nodeId);
        if (node) {
          openPreview(targetOf(node));
        }
      }
    });
    palette?.addItem({
      command: PREVIEW_COMMAND,
      category: labels.paletteCategory
    });
    for (const type of ['table', 'view'] as const) {
      app.contextMenu.addItem({
        command: PREVIEW_COMMAND,
        selector: `.jp-VerticaExplorer-row[data-node-type="${type}"]`,
        rank: MENU_RANK.preview
      });
    }

    // Statistiques (lot 7) : onglet par table ou vue, echantillon par defaut.
    const STATS_COMMAND = 'vertica-explorer:stats';
    app.commands.addCommand(STATS_COMMAND, {
      label: () => labels.stats,
      describedBy: {
        args: {
          type: 'object',
          properties: {
            nodeId: {
              type: 'string',
              description: 'Identifiant de la table ou vue (défaut : sélection)'
            }
          }
        }
      },
      isEnabled: () => selectableNode() !== undefined,
      execute: args => {
        const node = selectableNode((args as { nodeId?: string }).nodeId);
        if (node) {
          openStats(targetOf(node));
        }
      }
    });
    palette?.addItem({
      command: STATS_COMMAND,
      category: labels.paletteCategory
    });
    for (const type of ['table', 'view'] as const) {
      app.contextMenu.addItem({
        command: STATS_COMMAND,
        selector: `.jp-VerticaExplorer-row[data-node-type="${type}"]`,
        rank: MENU_RANK.stats
      });
    }

    // Editeur SQL (lot 8) : un onglet par requete, brouillon detruit a la fermeture.
    const SQL_NEW_COMMAND = 'vertica-explorer:sql-new';
    const SQL_HERE_COMMAND = 'vertica-explorer:sql-here';
    let sqlCounter = 0;
    const sqlWidgets = new Set<SqlWidget>();
    const sqlCompletions = new Set<ApiCompletionData>();
    // Actualisation du panneau : les listes en cache de l'auto-completion sont videes (EXG-L3-06).
    model.onRefreshed(() => sqlCompletions.forEach(c => c.clear()));
    const confirmWriteDialog = async (
      sql: string,
      connection: string,
      batch?: { writes: number; total: number }
    ): Promise<boolean> => {
      const body = batch
        ? labels.sqlConfirmBatchBody
            .replace('{writes}', String(batch.writes))
            .replace('{total}', String(batch.total))
        : labels.sqlConfirmBody;
      const [before, after] = body.split('{connection}');
      const result = await showDialog({
        title: labels.sqlConfirmTitle,
        body: React.createElement(
          'div',
          { className: 'jp-VerticaExplorer-confirm' },
          React.createElement(
            'p',
            null,
            before,
            React.createElement('strong', null, connection),
            after
          ),
          React.createElement(
            'pre',
            { className: 'jp-VerticaExplorer-sqlPreview' },
            sql
          )
        ),
        buttons: [
          Dialog.cancelButton({ label: labels.selectCancel }),
          Dialog.warnButton({ label: labels.sqlConfirmRun })
        ],
        defaultButton: 0
      });
      return result.button.accept;
    };
    const openSql = (initialSql: string, preferred?: string): void => {
      if (!editorServices) {
        return;
      }
      sqlCounter += 1;
      const n = sqlCounter;
      const connection =
        preferred ?? (model.connection || model.connections[0] || '');
      let current = connection;
      const completion = new ApiCompletionData(api, () => current);
      sqlCompletions.add(completion);
      const controller = new SqlController({
        api: httpApi,
        getConnection: () => current,
        getTimeoutSeconds: () => queryTimeoutSeconds,
        getMaxRows: () => sqlMaxRows,
        confirmWrite: confirmWriteDialog,
        authenticate,
        createStats: (conn, sql) =>
          new StatsController(
            {
              api: httpApi,
              target: {
                connection: conn,
                schema: '',
                object: '',
                sql,
                label: labels.sqlResultTab
              },
              getTimeoutSeconds: () => statsTimeoutSeconds,
              getMaxSampleRows: () => statsMaxSampleRows,
              confirmFull: confirmFullDialog
            },
            Math.min(statsSampleRows, statsMaxSampleRows)
          )
      });
      controller.rows = Math.min(sqlDefaultRows, sqlMaxRows);
      const widget: SqlWidget = new SqlWidget({
        id: `vertica-explorer:sql:${n}`,
        title: `${labels.sqlTitle} ${n}`,
        editorServices,
        controller,
        completion,
        connections: model.connections,
        connection,
        onConnectionChange: name => {
          current = name;
        },
        getMaxRows: () => sqlMaxRows,
        getMaxSampleRows: () => statsMaxSampleRows,
        files,
        history: sqlHistory,
        openTable: target => openPreview(target),
        otherTitles: (): string[] =>
          [...sqlWidgets].filter(w => w !== widget).map(w => w.title.label),
        getDefaultSchema: () => {
          const id = model.selectedId;
          const schema = id ? model.nodes.get(id)?.path.schema : undefined;
          return schema ?? 'public';
        },
        getPinnedSchemas: () => [...model.pinned],
        getSchemaNames: () =>
          model.rootChildren
            .map(id => model.nodes.get(id))
            .filter(n => n?.type === 'schema')
            .map(n => (n as { label: string }).label),
        initialSql
      });
      sqlWidgets.add(widget);
      widget.disposed.connect(() => {
        sqlWidgets.delete(widget);
        sqlCompletions.delete(completion);
      });
      app.shell.add(widget, 'main');
      app.shell.activateById(widget.id);
    };
    app.commands.addCommand(SQL_NEW_COMMAND, {
      label: () => labels.sqlNew,
      describedBy: {
        args: {
          type: 'object',
          properties: {
            sql: { type: 'string', description: 'Texte initial de la requête' }
          }
        }
      },
      isEnabled: () => editorServices !== null,
      execute: args => openSql(String((args as { sql?: string }).sql ?? ''))
    });
    palette?.addItem({
      command: SQL_NEW_COMMAND,
      category: labels.paletteCategory
    });
    model.onSqlRequested(() => void app.commands.execute(SQL_NEW_COMMAND));
    app.commands.addCommand(SQL_HERE_COMMAND, {
      label: () => labels.sqlHere,
      describedBy: {
        args: {
          type: 'object',
          properties: {
            nodeId: {
              type: 'string',
              description: 'Identifiant de la table ou vue (défaut : sélection)'
            }
          }
        }
      },
      isEnabled: () =>
        editorServices !== null && selectableNode() !== undefined,
      execute: args => {
        const node = selectableNode((args as { nodeId?: string }).nodeId);
        if (!node) {
          return;
        }
        const { connection, schema, object } = node.path;
        openSql(
          `SELECT *\nFROM ${quoteIdent(schema as string)}.${quoteIdent(object as string)}`,
          connection
        );
      }
    });
    for (const type of ['table', 'view'] as const) {
      app.contextMenu.addItem({
        command: SQL_HERE_COMMAND,
        selector: `.jp-VerticaExplorer-row[data-node-type="${type}"]`,
        rank: MENU_RANK['sql-here']
      });
    }

    // Menu contextuel par type de noeud (EXG-L4-01) ; le clic droit selectionne le noeud.
    const types = ['schema', 'table', 'view', 'column'] as const;
    for (const type of types) {
      MENU_SEPARATORS.forEach(rank =>
        app.contextMenu.addItem({
          type: 'separator',
          selector: `.jp-VerticaExplorer-row[data-node-type="${type}"]`,
          rank
        })
      );
      actionsFor(type).forEach(action => {
        app.contextMenu.addItem({
          command: `vertica-explorer:${action}`,
          selector: `.jp-VerticaExplorer-row[data-node-type="${type}"]`,
          rank: MENU_RANK[action]
        });
      });
    }

    // Changement de langue : panneau, onglets ouverts et titres sont redessines sans rechargement.
    onLanguageChange(() => {
      panel.title.caption = labels.panelCaption;
      model.refreshView();
      tabs.forEach(tab => tab.refreshLabels());
      sqlWidgets.forEach(w => w.update());
    });

    // Reglages : pageSize pilote l'arbre ; defaultConnection
    // est lu avant le premier chargement.
    const start = async (): Promise<void> => {
      if (settingRegistry) {
        try {
          const settings = await settingRegistry.load(PLUGIN_ID);
          pinSettings = settings;
          model.languageControl = {
            get: () => String(settings.get('language').composite),
            set: value => void settings.set('language', value)
          };
          const apply = (): void => {
            model.updateOptions({
              pageSize: settings.get('pageSize').composite as number
            });
          };
          model.updateOptions({
            defaultConnection: settings.get('defaultConnection')
              .composite as string
          });
          const applyAll = (): void => {
            csvPrefs.ask = settings.get('csvAsk').composite as ICsvPrefs['ask'];
            csvPrefs.delimiter = settings.get('csvDelimiter')
              .composite as string;
            csvPrefs.quoteAll = settings.get('csvQuoteAll').composite === true;
            csvPrefs.special = settings.get('csvSpecial')
              .composite as ICsvPrefs['special'];
            model.applyPins(
              settings.get('pinnedSchemas').composite as Record<
                string,
                string[]
              >
            );
            apply();
            setLanguage(
              resolveLanguage(
                settings.get('language').composite,
                translator?.languageCode
              )
            );
            const dbl = settings.get('doubleClickAction').composite;
            doubleClickAction = dbl === 'copy' ? 'copy' : 'insert';
            selectDefaultLimit = Math.max(
              1,
              Number(settings.get('selectDefaultLimit').composite) || 100
            );
            previewDefaultRows = Math.max(
              1,
              Number(settings.get('previewDefaultRows').composite) || 1000
            );
            userPreviewMaxRows = Math.max(
              1,
              Number(settings.get('previewMaxRows').composite) || 100000
            );
            previewMaxRows = capped(
              userPreviewMaxRows,
              serverLimits?.previewMaxRows
            );
            queryTimeoutSeconds = Math.max(
              1,
              Number(settings.get('queryTimeoutSeconds').composite) || 1800
            );
            statsTimeoutSeconds = Math.max(
              1,
              Number(settings.get('statsTimeoutSeconds').composite) || 120
            );
            statsSampleRows = Math.max(
              1,
              Number(settings.get('statsSampleRows').composite) || 10000
            );
            userStatsMaxSampleRows = Math.max(
              1,
              Number(settings.get('statsMaxSampleRows').composite) || 10000000
            );
            statsMaxSampleRows = capped(
              userStatsMaxSampleRows,
              serverLimits?.statsMaxSampleRows
            );
            userSqlMaxRows = Math.max(
              1,
              Number(settings.get('sqlMaxRows').composite) || 100000
            );
            sqlMaxRows = capped(userSqlMaxRows, serverLimits?.sqlMaxRows);
            sqlDefaultRows = Math.min(
              sqlMaxRows,
              Math.max(
                1,
                Number(settings.get('sqlDefaultRows').composite) || 1000
              )
            );
          };
          applyAll();
          settings.changed.connect(applyAll);
        } catch (reason) {
          console.error(
            'vertica-explorer : échec du chargement des paramètres',
            reason
          );
          // Configuration refusee : message visible.
          Notification.warning(labels.settingsInvalid, { autoClose: 8000 });
        }
      }
      // L'etat (derniere connexion) n'est lisible qu'apres la restauration de l'espace de travail.
      await app.restored;
      await sqlHistory.load();
      await model.init();
    };
    void start();

    getHealth()
      .then(h => {
        console.debug(`vertica-explorer : serveur ${h.version}`);
        // Plafonds du serveur : l'interface affiche la valeur réelle (lot 29, D-124).
        if (h.limits) {
          serverLimits = h.limits;
          previewMaxRows = capped(userPreviewMaxRows, h.limits.previewMaxRows);
          sqlMaxRows = capped(userSqlMaxRows, h.limits.sqlMaxRows);
          statsMaxSampleRows = capped(
            userStatsMaxSampleRows,
            h.limits.statsMaxSampleRows
          );
          sqlDefaultRows = Math.min(sqlDefaultRows, sqlMaxRows);
          sqlWidgets.forEach(w => w.update());
        }
      })
      .catch(reason =>
        console.error(
          'vertica-explorer : extension serveur absente ou en erreur',
          reason
        )
      );
  }
};

export default plugin;

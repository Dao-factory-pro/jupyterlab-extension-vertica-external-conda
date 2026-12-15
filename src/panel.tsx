import { ReactWidget } from '@jupyterlab/ui-components';
import * as React from 'react';

import type { ICatalogStatus } from './api';
import { detailRows } from './catalog-details';
import { ErrorBlock } from './errors';
import { HelpButton } from './help';
import { verticaIcon } from './icon';
import { labels } from './labels';
import {
  ticketHover,
  ticketNeedsSignIn,
  ticketText,
  ticketTone,
  ticketViewOfStatus
} from './auth/ticket';
import { Perimeter, SCOPE_KINDS, ScopeKind, TreeModel } from './tree/model';
import { TreeView } from './tree/TreeView';

export const PANEL_ID = 'vertica-explorer:panel';

/** Petit menu « ⋯ » de l'en-tete : actions de connexion, loin des icones d'usage courant (C3). */
function MoreMenu(props: {
  items: {
    label: string;
    title?: string;
    disabled?: boolean;
    checked?: boolean;
    onSelect(): void;
  }[];
}): JSX.Element {
  const [open, setOpen] = React.useState(false);
  const host = React.useRef<HTMLSpanElement>(null);
  React.useEffect(() => {
    if (!open) {
      return;
    }
    const outside = (event: MouseEvent): void => {
      if (host.current && !host.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return (
    <span className="jp-VerticaExplorer-moreMenu" ref={host}>
      <button
        type="button"
        className="jp-VerticaExplorer-btn"
        title={labels.moreActions}
        aria-label={labels.moreActions}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      >
        ⋯
      </button>
      {open && (
        <div className="jp-VerticaExplorer-menu" role="menu">
          {props.items.map(item => (
            <button
              key={item.label}
              type="button"
              role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
              aria-checked={item.checked}
              disabled={item.disabled}
              className="jp-VerticaExplorer-menuItem"
              title={item.title}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
            >
              {item.checked === undefined
                ? item.label
                : `${item.checked ? '● ' : '○ '}${item.label}`}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

function Explorer(props: { model: TreeModel }): JSX.Element {
  const { model } = props;
  React.useSyncExternalStore(model.subscribe, model.getVersion);
  const hasConnection = model.connection !== '';

  return (
    <div className="jp-VerticaExplorer-body">
      <div className="jp-VerticaExplorer-header">
        <span className="jp-VerticaExplorer-title">{labels.panelTitle}</span>
        <span className="jp-VerticaExplorer-toolbar">
          <HelpButton topic="panel" />
          <button
            type="button"
            className="jp-VerticaExplorer-btn"
            title={labels.sqlNew}
            aria-label={labels.sqlNew}
            onClick={() => model.requestSql()}
          >
            {labels.sqlTitle}
          </button>
          <button
            type="button"
            className="jp-VerticaExplorer-btn"
            title={labels.refresh}
            aria-label={labels.refresh}
            disabled={!hasConnection}
            onClick={() => void model.refreshAll()}
          >
            ⟳
          </button>
          <MoreMenu
            items={[
              {
                label: labels.refresh,
                disabled: !hasConnection,
                onSelect: () => void model.refreshAll()
              },
              {
                label: labels.collapseAll,
                disabled: !hasConnection,
                onSelect: () => model.collapseAll()
              },
              {
                label: labels.catalogDetailsMenu,
                disabled: !hasConnection,
                onSelect: () => void model.openCatalogDetails()
              },
              {
                label: labels.reconnect,
                title: labels.reconnectHint,
                disabled: !hasConnection,
                onSelect: () => void model.reconnect(null)
              },
              ...(model.languageControl
                ? (
                    [
                      ['auto', labels.languageAuto],
                      ['fr', 'Français'],
                      ['en', 'English']
                    ] as const
                  ).map(([value, label]) => ({
                    label: `${labels.language} : ${label}`,
                    checked: model.languageControl?.get() === value,
                    onSelect: () => model.languageControl?.set(value)
                  }))
                : [])
            ]}
          />
        </span>
      </div>

      <div className="jp-VerticaExplorer-section">
        <label className="jp-VerticaExplorer-field">
          <span className="jp-VerticaExplorer-fieldLabel">
            {labels.connectionLabel}
          </span>
          <select
            className="jp-VerticaExplorer-select"
            value={model.connection}
            aria-label={labels.connectionLabel}
            onChange={e => void model.setConnection(e.target.value)}
          >
            <option value="">{labels.connectionPlaceholder}</option>
            {model.connections.map(name => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {model.connectionsError && (
        <div className="jp-VerticaExplorer-error" role="alert">
          <span>
            {labels.errorPrefix} : {model.connectionsError.message}
          </span>
          <button
            type="button"
            className="jp-mod-styled jp-VerticaExplorer-btn"
            onClick={() => void model.init()}
          >
            {labels.retry}
          </button>
        </div>
      )}
      {!model.connectionsError && model.connections.length === 0 && (
        <div className="jp-VerticaExplorer-empty">{labels.connectionNone}</div>
      )}
      {!hasConnection && model.connections.length > 0 && (
        <div className="jp-VerticaExplorer-welcome">
          <p>{labels.connectionSelect}</p>
          <ul>
            {labels.welcomeTips.split('\n').map(tip => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        </div>
      )}

      {hasConnection && <TicketLine model={model} />}
      {hasConnection && <CatalogLine model={model} />}
      {hasConnection && model.catalogDetails.open && (
        <CatalogDetails model={model} />
      )}
      {hasConnection && <Search model={model} />}
      {hasConnection && model.filterText.trim() !== '' && (
        <div className="jp-VerticaExplorer-treeHint">
          {labels.searchTreeHint}
        </div>
      )}
      {hasConnection && <Content model={model} />}
    </div>
  );
}

/** Texte avec la partie recherchee en gras (insensible a la casse). */
function highlight(text: string, needle: string): React.ReactNode {
  const wanted = needle.trim();
  const at =
    wanted === '' ? -1 : text.toLowerCase().indexOf(wanted.toLowerCase());
  if (at < 0) {
    return text;
  }
  return (
    <>
      {text.slice(0, at)}
      <strong className="jp-VerticaExplorer-match">
        {text.slice(at, at + wanted.length)}
      </strong>
      {text.slice(at + wanted.length)}
    </>
  );
}

/**
 * Etat du ticket Kerberos, sous la connexion (lot 22) : valide, expire bientôt, absent ou non
 * renouvelable, avec « Se connecter ». Rien n'est affiché sans Kerberos ni login connu.
 */
function TicketLine(props: { model: TreeModel }): JSX.Element {
  const { model } = props;
  const view = ticketViewOfStatus(model.ticket);
  if (view === null) {
    return <></>;
  }
  if (!ticketNeedsSignIn(view)) {
    // Ticket sain : un simple point, la durée de validité est au survol (D-120).
    return (
      <div
        className="jp-VerticaExplorer-ticket jp-VerticaExplorer-ticket-dot"
        role="status"
        title={ticketHover(view)}
        aria-label={ticketHover(view)}
      />
    );
  }
  return (
    <div
      className={`jp-VerticaExplorer-ticket jp-VerticaExplorer-ticket-${ticketTone(view)}`}
      role="status"
      aria-live="polite"
    >
      <span>{ticketText(view)}</span>
      {ticketNeedsSignIn(view) && model.canAuthenticate && (
        <button
          type="button"
          className="jp-mod-styled jp-VerticaExplorer-btn"
          onClick={() => void model.signIn()}
        >
          {labels.ticketSignIn}
        </button>
      )}
    </div>
  );
}

/**
 * Etat du catalogue, sous la connexion (P-12, P-20) : on sait si le chargement est en cours,
 * pourquoi les suggestions peuvent manquer, et quand le catalogue a été lu.
 */
function CatalogLine(props: { model: TreeModel }): JSX.Element {
  const { model } = props;
  const status = model.catalogStatus;
  const failed =
    model.catalogStatusError !== null || status?.status === 'error';
  let text = '';
  let tone = 'ok';
  if (failed) {
    text = labels.catalogError;
    tone = 'error';
  } else if (status) {
    if (status.status === 'absent') {
      text = labels.catalogAbsent;
    } else if (status.status === 'loading') {
      text = labels.catalogLoading;
      tone = 'busy';
    } else if (status.status === 'objects') {
      text = labels.catalogObjects;
      tone = 'busy';
    } else {
      const when =
        status.loadedAt !== null
          ? `${labels.catalogUpdated} ${new Date(status.loadedAt * 1000).toLocaleTimeString()}`
          : '';
      text = `${labels.catalogReady} · ${when}`;
    }
  }
  if (text === '') {
    return <></>;
  }
  return (
    <div
      className={`jp-VerticaExplorer-catalog jp-VerticaExplorer-catalog-${tone}`}
      role="status"
      aria-live="polite"
    >
      {text}
    </div>
  );
}

/** Libelle du statut du cache (ligne d'etat et menu d'etat). */
function catalogStatusText(status: ICatalogStatus): string {
  switch (status.status) {
    case 'absent':
      return labels.catalogAbsent;
    case 'loading':
      return labels.catalogLoading;
    case 'objects':
      return labels.catalogObjects;
    case 'error':
      return labels.catalogError;
    default:
      return labels.catalogReady;
  }
}

/**
 * Menu « Etat du catalogue » (lot 19, D-88) : statut, dates, effectifs et taille estimee en ko.
 * Ces informations ne sont plus dans la ligne d'etat du panneau.
 */
function CatalogDetails(props: { model: TreeModel }): JSX.Element {
  const { model } = props;
  const { status, loading, error } = model.catalogDetails;
  const rows = status
    ? detailRows(status, catalogStatusText(status), {
        status: labels.catalogDetailsStatus,
        loaded: labels.catalogDetailsLoaded,
        expires: labels.catalogDetailsExpires,
        schemas: labels.catalogDetailsSchemas,
        objects: labels.catalogDetailsObjects,
        columns: labels.catalogDetailsColumns,
        columnsSchemas: labels.catalogDetailsColumnsSchemas,
        none: labels.catalogDetailsNone,
        size: labels.catalogDetailsSize,
        unit: labels.catalogDetailsUnit,
        measuring: labels.catalogDetailsMeasuring
      })
    : [];
  return (
    <div
      className="jp-VerticaExplorer-catalogDetails"
      role="region"
      aria-label={labels.catalogDetailsTitle}
    >
      <div className="jp-VerticaExplorer-catalogDetailsHead">
        <strong>{labels.catalogDetailsTitle}</strong>
        <button
          type="button"
          className="jp-VerticaExplorer-btn"
          title={labels.catalogDetailsClose}
          aria-label={labels.catalogDetailsClose}
          onClick={() => model.closeCatalogDetails()}
        >
          ✕
        </button>
      </div>
      {loading && status === null && (
        <div role="status">{labels.catalogDetailsMeasuring}</div>
      )}
      {error && (
        <div className="jp-VerticaExplorer-error" role="alert">
          {labels.errorPrefix} : {error.message}
        </div>
      )}
      {rows.length > 0 && (
        <dl className="jp-VerticaExplorer-catalogDetailsList">
          {rows.map(row => (
            <React.Fragment key={row.label}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </React.Fragment>
          ))}
        </dl>
      )}
    </div>
  );
}

/** Portees du selecteur « Filtrer sur » : tout, ou un seul type (EXG-L3-05). */
const SCOPE_LABELS: Record<ScopeKind, () => string> = {
  all: () => labels.scopeAll,
  table: () => labels.scopeTable,
  view: () => labels.scopeView,
  schema: () => labels.scopeSchema,
  column: () => labels.scopeColumn
};

function Search(props: { model: TreeModel }): JSX.Element {
  const { model } = props;
  const kindLabel = (kind: string) =>
    kind === 'table' ? labels.groupTables : labels.groupViews;
  const globalShown =
    model.searchStatus !== 'idle' &&
    (model.searchStatus !== 'done' || model.perimeter === 'all');
  return (
    <div className="jp-VerticaExplorer-section">
      <div className="jp-VerticaExplorer-searchRow">
        <input
          type="search"
          className="jp-VerticaExplorer-search"
          placeholder={labels.searchPlaceholder}
          aria-label={labels.searchLabel}
          value={model.filterText}
          onChange={e => model.setFilter(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape' && model.filterText !== '') {
              e.preventDefault();
              model.setFilter('');
            } else if (e.key === 'ArrowDown') {
              const first = e.currentTarget
                .closest('.jp-VerticaExplorer-section')
                ?.querySelector<HTMLElement>('.jp-VerticaExplorer-result');
              if (first) {
                e.preventDefault();
                first.focus();
              }
            }
          }}
        />
      </div>
      <div className="jp-VerticaExplorer-contextRow">
        <div className="jp-VerticaExplorer-field">
          <span className="jp-VerticaExplorer-fieldLabel">
            {labels.scopeLabel}{' '}
            <select
              className="jp-VerticaExplorer-schemaScope"
              aria-label={labels.filterPerimeterLabel}
              title={labels.filterPerimeterHint}
              value={model.perimeter}
              disabled={
                model.pinned.length === 0 &&
                model.writableSchemas().length === 0
              }
              onChange={e => model.setPerimeter(e.target.value as Perimeter)}
            >
              <option value="all">{labels.filterAllSchemas}</option>
              <option value="pinned">
                {`${labels.filterPinnedSchemas} (${model.pinned.length})`}
              </option>
              <option
                value="write"
                disabled={model.writableSchemas().length === 0}
              >
                {`${labels.filterWritableSchemas} (${model.writableSchemas().length})`}
              </option>
            </select>
          </span>
          <select
            className="jp-VerticaExplorer-select"
            aria-label={labels.scopeLabel}
            value={model.scopeKind}
            onChange={e => model.setScopeKind(e.target.value as ScopeKind)}
          >
            {SCOPE_KINDS.map(kind => (
              <option key={kind} value={kind}>
                {SCOPE_LABELS[kind]()}
              </option>
            ))}
          </select>
        </div>
      </div>
      {model.loadingAll && (
        <div className="jp-VerticaExplorer-status" role="status">
          {model.nodes.get(`s:${model.loadingAll}`)?.objects.length ?? 0}{' '}
          {labels.loadingAllProgress}
        </div>
      )}
      {model.loadCapped && (
        <div className="jp-VerticaExplorer-empty" role="status">
          {labels.loadCapped}
        </div>
      )}
      {model.columnsOverflow && (
        <div className="jp-VerticaExplorer-empty" role="status">
          {labels.columnsOverflow}
        </div>
      )}
      {model.searchStatus === 'error' && (
        <div className="jp-VerticaExplorer-error" role="alert">
          <span>
            {labels.errorPrefix}
            {model.searchError ? ` : ${model.searchError.message}` : ''}
          </span>
          <button
            type="button"
            className="jp-mod-styled jp-VerticaExplorer-btn"
            onClick={() => model.retrySearch()}
          >
            {labels.retry}
          </button>
        </div>
      )}
      {globalShown && model.searchStatus !== 'error' && (
        <div
          className="jp-VerticaExplorer-global"
          role="region"
          aria-label={labels.searchGlobalTitle}
        >
          <div className="jp-VerticaExplorer-globalTitle">
            {labels.searchGlobalTitle}
            {model.searchStatus === 'done' &&
              ` · ${model.searchResults.length + model.columnResults.length}`}
          </div>
          {model.searchStatus === 'loading' && (
            <div className="jp-VerticaExplorer-status" role="status">
              {labels.searchGlobalLoading}
            </div>
          )}
          {model.searchStatus === 'done' &&
            model.searchResults.length + model.columnResults.length === 0 && (
              <div className="jp-VerticaExplorer-empty">
                {labels.searchGlobalEmpty}
              </div>
            )}
          <ul
            className="jp-VerticaExplorer-results"
            onKeyDown={e => {
              const items = Array.from(
                e.currentTarget.querySelectorAll<HTMLElement>(
                  '.jp-VerticaExplorer-result'
                )
              );
              const at = items.indexOf(document.activeElement as HTMLElement);
              if (e.key === 'ArrowDown' && at < items.length - 1) {
                e.preventDefault();
                items[at + 1].focus();
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                (at > 0
                  ? items[at - 1]
                  : document.querySelector<HTMLElement>(
                      '.jp-VerticaExplorer-search'
                    )
                )?.focus();
              }
            }}
          >
            {model.searchResults.length > 0 && (
              <li className="jp-VerticaExplorer-resultGroup">
                {`${labels.searchGroupObjects} (${model.searchResults.length})`}
              </li>
            )}
            {model.searchResults.map(r => (
              <li key={`${r.schema}.${r.kind}.${r.name}`}>
                <button
                  type="button"
                  className="jp-VerticaExplorer-result"
                  onClick={() => void model.reveal(r)}
                >
                  <span>{highlight(r.name, model.filterText)}</span>
                  <span className="jp-VerticaExplorer-secondary">
                    {r.schema} · {kindLabel(r.kind)}
                  </span>
                </button>
              </li>
            ))}
            {model.columnResults.length > 0 && (
              <li className="jp-VerticaExplorer-resultGroup">
                {`${labels.searchGroupColumns} (${model.columnResults.length})`}
              </li>
            )}
            {model.columnResults.map(c => (
              <li key={`${c.schema}.${c.kind}.${c.object}.${c.column}`}>
                <button
                  type="button"
                  className="jp-VerticaExplorer-result"
                  onClick={() =>
                    void model.reveal({
                      schema: c.schema,
                      name: c.object,
                      kind: c.kind
                    })
                  }
                >
                  <span>
                    {`${c.schema}.${c.object}.`}
                    {highlight(c.column, model.filterText)}
                  </span>
                  <span className="jp-VerticaExplorer-secondary">{c.type}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Content(props: { model: TreeModel }): JSX.Element {
  const { model } = props;
  if (model.rootStatus === 'loading') {
    return (
      <div
        className="jp-VerticaExplorer-status"
        role="status"
        aria-live="polite"
      >
        <span className="jp-VerticaExplorer-spinner" aria-hidden="true" />
        {labels.loading}
      </div>
    );
  }
  if (model.rootStatus === 'error' && model.rootError) {
    const auth = model.rootError.code === 'AUTH_FAILED';
    return (
      <ErrorBlock
        error={model.rootError}
        onRetry={() => void model.retry(null)}
        extra={
          auth && (
            <>
              <button
                type="button"
                className="jp-mod-styled jp-VerticaExplorer-btn"
                onClick={() => void model.reconnect(null)}
              >
                {labels.reconnect}
              </button>
              {model.canAuthenticate && (
                <button
                  type="button"
                  className="jp-mod-styled jp-VerticaExplorer-btn"
                  onClick={() => void model.authenticate(null)}
                >
                  {labels.authButton}
                </button>
              )}
            </>
          )
        }
      />
    );
  }
  if (model.rootStatus === 'loaded' && model.rootChildren.length === 0) {
    return (
      <div className="jp-VerticaExplorer-empty">{labels.emptySchemas}</div>
    );
  }
  return <TreeView model={model} />;
}

/** Panneau lateral gauche. */
export class VerticaPanel extends ReactWidget {
  constructor(readonly model: TreeModel) {
    super();
    this.id = PANEL_ID;
    this.title.icon = verticaIcon;
    this.title.caption = labels.panelCaption;
    this.title.label = '';
    this.addClass('jp-VerticaExplorer-panel');
  }

  protected render(): JSX.Element {
    return <Explorer model={this.model} />;
  }

  dispose(): void {
    this.model.dispose();
    super.dispose();
  }
}

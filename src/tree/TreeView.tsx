import {
  LabIcon,
  caretDownIcon,
  caretRightIcon
} from '@jupyterlab/ui-components';
import * as React from 'react';

import { labels } from '../labels';
import { columnIcon, schemaIcon, tableIcon, viewIcon } from '../icon';
import { ITreeNode, TreeModel } from './model';

const ICONS: Record<string, LabIcon> = {
  schema: schemaIcon,
  group: tableIcon,
  table: tableIcon,
  view: viewIcon,
  column: columnIcon
};

const DRAGGABLE = new Set(['schema', 'table', 'view', 'column']);

function NodeStatus(props: {
  model: TreeModel;
  node: ITreeNode;
}): JSX.Element | null {
  const { model, node } = props;
  if (node.status === 'loading' && node.type !== 'more') {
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
  if (node.status === 'error' && node.error) {
    const auth = node.error.code === 'AUTH_FAILED';
    return (
      <div className="jp-VerticaExplorer-error" role="alert">
        <span>
          {labels.errorPrefix} : {node.error.message}
        </span>
        <span className="jp-VerticaExplorer-actions">
          <button
            type="button"
            className="jp-mod-styled jp-VerticaExplorer-btn"
            onClick={() => void model.retry(node.id)}
          >
            {labels.retry}
          </button>
          {auth && (
            <button
              type="button"
              className="jp-mod-styled jp-VerticaExplorer-btn"
              onClick={() => void model.reconnect(node.id)}
            >
              {labels.reconnect}
            </button>
          )}
          {auth && model.canAuthenticate && (
            <button
              type="button"
              className="jp-mod-styled jp-VerticaExplorer-btn"
              onClick={() => void model.authenticate(node.id)}
            >
              {labels.authButton}
            </button>
          )}
        </span>
      </div>
    );
  }
  if (node.status === 'loaded' && node.empty) {
    const text =
      node.type === 'schema' ? labels.emptySchema : labels.emptyTable;
    return (
      <div className="jp-VerticaExplorer-empty" role="status">
        {text}
      </div>
    );
  }
  return null;
}

/** Arbre aplati accessible (roles ARIA tree/treeitem, navigation clavier). */
export function TreeView(props: { model: TreeModel }): JSX.Element {
  const { model } = props;
  React.useSyncExternalStore(model.subscribe, model.getVersion);
  const rootRef = React.useRef<HTMLUListElement>(null);
  const pointer = React.useRef(false);
  const visible = model.visibleNodes();
  const selected = model.selectedId;

  // Replace le focus sur le noeud selectionne apres une navigation au clavier.
  React.useEffect(() => {
    const root = rootRef.current;
    if (!root || !selected || !root.contains(document.activeElement)) {
      return;
    }
    const el = root.querySelector<HTMLElement>(
      `[data-node-id="${CSS.escape(selected)}"]`
    );
    if (el && el !== document.activeElement) {
      el.focus();
    }
  }, [selected, model.version]);

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.target instanceof HTMLButtonElement) {
      return;
    }
    void model.handleKey(event.key).then(handled => {
      if (handled) {
        event.preventDefault();
      }
    });
    if (
      [
        'ArrowDown',
        'ArrowUp',
        'ArrowLeft',
        'ArrowRight',
        'Home',
        'End',
        'Enter',
        ' '
      ].includes(event.key)
    ) {
      event.preventDefault();
    }
  };

  const tabStop = selected ?? visible[0]?.node.id;

  return (
    <ul
      ref={rootRef}
      className="jp-VerticaExplorer-tree"
      role="tree"
      aria-label={labels.treeLabel}
      onKeyDown={onKeyDown}
    >
      {visible.map(({ node, level, section }, index) => {
        const heading =
          section && section !== visible[index - 1]?.section
            ? section === 'pinned'
              ? labels.sectionPinned
              : labels.sectionOthers
            : null;
        const expandable = model.isExpandable(node);
        const icon = ICONS[node.type];
        return (
          <li key={node.id} role="none" className="jp-VerticaExplorer-item">
            {heading && (
              <div
                className="jp-VerticaExplorer-sectionHeading"
                role="presentation"
                data-section={section}
              >
                {heading}
              </div>
            )}
            <div
              role="treeitem"
              data-node-id={node.id}
              data-node-type={node.type}
              aria-level={level}
              aria-posinset={index + 1}
              aria-setsize={visible.length}
              aria-expanded={expandable ? node.expanded : undefined}
              aria-selected={model.selectedIds.includes(node.id)}
              tabIndex={node.id === tabStop ? 0 : -1}
              className={
                'jp-VerticaExplorer-row' +
                (model.selectedIds.includes(node.id) ? ' jp-mod-selected' : '')
              }
              style={{ paddingLeft: `${(level - 1) * 14 + 4}px` }}
              onMouseDown={() => {
                pointer.current = true;
              }}
              onFocus={() => {
                // Au clavier (Tab, focus programmatique) : la ligne focalisee devient la selection.
                // A la souris, le clic gere la selection (Ctrl/Maj pour la selection multiple).
                if (pointer.current) {
                  pointer.current = false;
                  return;
                }
                if (!model.selectedIds.includes(node.id)) {
                  model.select(node.id);
                }
              }}
              onClick={e => {
                if (e.shiftKey) {
                  model.selectRange(node.id);
                } else if (e.ctrlKey || e.metaKey) {
                  model.toggleSelect(node.id);
                } else {
                  model.select(node.id);
                }
                if (node.type === 'more') {
                  void model.toggle(node.id);
                }
              }}
              onContextMenu={() => {
                if (!model.selectedIds.includes(node.id)) {
                  model.select(node.id);
                }
              }}
              draggable={DRAGGABLE.has(node.type)}
              onDragStart={e => {
                const text = model.dragText?.(node.id) ?? null;
                if (text === null) {
                  e.preventDefault();
                  return;
                }
                if (!model.selectedIds.includes(node.id)) {
                  model.select(node.id);
                }
                e.dataTransfer.setData('text/plain', text);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onDoubleClick={e =>
                model.doubleClick(node.id, {
                  alt: e.altKey,
                  ctrl: e.ctrlKey || e.metaKey
                })
              }
            >
              <span
                className="jp-VerticaExplorer-caret"
                onClick={e => {
                  e.stopPropagation();
                  model.select(node.id);
                  void model.toggle(node.id);
                }}
              >
                {expandable ? (
                  node.expanded ? (
                    <caretDownIcon.react tag="span" />
                  ) : (
                    <caretRightIcon.react tag="span" />
                  )
                ) : null}
              </span>
              {node.type !== 'more' && icon && (
                <icon.react tag="span" className="jp-VerticaExplorer-icon" />
              )}
              <span
                className="jp-VerticaExplorer-label"
                title={node.type === 'more' ? undefined : node.label}
              >
                {node.type === 'more' && node.status === 'loading'
                  ? labels.loading
                  : node.label}
              </span>
              {node.type === 'schema' && node.access === 'write' && (
                <span
                  className="jp-VerticaExplorer-accessMark"
                  role="img"
                  title={labels.schemaWritable}
                  aria-label={labels.schemaWritable}
                >
                  ✎
                </span>
              )}
              {node.type === 'schema' && model.isPinned(node.label) && (
                <span
                  className="jp-VerticaExplorer-pinMark"
                  role="img"
                  title={labels.schemaPinned}
                  aria-label={labels.schemaPinned}
                >
                  📌
                </span>
              )}
              {node.type === 'schema' &&
                model.refreshingSchemas.has(node.label) && (
                  <span
                    className="jp-VerticaExplorer-spinner jp-VerticaExplorer-refreshSpinner"
                    role="img"
                    title={labels.schemaRefreshing}
                    aria-label={labels.schemaRefreshing}
                  />
                )}
              {node.type === 'schema' &&
                !model.refreshingSchemas.has(node.label) &&
                model.columnsCached(node.path.schema as string) && (
                  <span
                    className="jp-VerticaExplorer-cachedDot"
                    role="img"
                    title={labels.schemaColumnsCached}
                    aria-label={labels.schemaColumnsCached}
                  />
                )}
              {node.secondary && (
                <span className="jp-VerticaExplorer-secondary">
                  {node.secondary}
                </span>
              )}
            </div>
            <NodeStatus model={model} node={node} />
          </li>
        );
      })}
    </ul>
  );
}

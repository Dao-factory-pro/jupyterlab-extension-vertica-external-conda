import { Notification } from '@jupyterlab/apputils';
import * as React from 'react';

import { copyToClipboard } from '../actions/controller';
import { IPreviewColumn, IPreviewResult } from '../api';
import { labels } from '../labels';
import { formatCell, truncatedSet } from '../preview/format';
import { visibleRange } from '../preview/virtual';
import {
  cellTsv,
  columnAt,
  columnTsv,
  fitWidth,
  rectToTsv,
  rowTsv,
  selectionRect
} from './clipboard';
import { rowsModel } from './models';
import { ISelection, TableState } from './state';
import { ColumnFilter, FilterBar, SortButton } from './TableControls';

export const ROW_HEIGHT = 24;
/** En-tete : nom et type ; la ligne de filtres s'y ajoute quand elle est visible (E2). */
export const HEADER_BASE = 46;
export const FILTER_ROW = 26;

/** Types dont les valeurs s'alignent mieux en police a chasse fixe (E4). */
const CODE_TYPE = /^(date|time|timestamp|interval|uuid)/i;

interface IMenu {
  x: number;
  y: number;
  row: number;
  col: number;
}

/**
 * Tableau virtualise en lignes et en colonnes (EXG-L6-10) : tri et filtre par colonne sur
 * l'echantillon en memoire (lot 11), colonnes redimensionnables, selection et copie au clavier
 * ou par menu contextuel (E1, E3).
 */
export function VirtualGrid(props: {
  columns: IPreviewColumn[];
  result: IPreviewResult;
  table: TableState;
}): JSX.Element {
  const { columns, result, table } = props;
  React.useSyncExternalStore(table.subscribe, table.getVersion);
  const ref = React.useRef<HTMLDivElement>(null);
  const [view, setView] = React.useState({ top: 0, left: 0, w: 900, h: 500 });
  const [menu, setMenu] = React.useState<IMenu | null>(null);
  const cut = React.useMemo(
    () => truncatedSet(result.truncatedCells),
    [result.truncatedCells]
  );

  const update = React.useCallback(() => {
    const el = ref.current;
    if (el) {
      setView({
        top: el.scrollTop,
        left: el.scrollLeft,
        w: el.clientWidth || 900,
        h: el.clientHeight || 500
      });
    }
  }, []);
  React.useEffect(() => {
    update();
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [update]);

  const rows = result.rows;
  const model = React.useMemo(
    () => rowsModel(columns, rows),
    [columns, rows, rows.length]
  );
  const shown = table.indices(model);
  const headerH = HEADER_BASE + (table.filtersVisible ? FILTER_ROW : 0);
  const offsets = [0];
  columns.forEach((_, c) => offsets.push(offsets[c] + table.width(c)));
  const totalWidth = offsets[columns.length];

  const [r0, r1] = visibleRange(
    view.top,
    view.h - headerH,
    ROW_HEIGHT,
    shown.length
  );
  const c0 = Math.max(0, columnAt(offsets, view.left) - 1);
  let c1 = c0;
  while (c1 < columns.length && offsets[c1] < view.left + view.w) {
    c1++;
  }
  c1 = Math.min(columns.length, c1 + 1);

  const selection = table.selection;
  const rect = selection ? selectionRect(selection) : null;

  const copy = (text: string): void => {
    void copyToClipboard(text).then(() =>
      Notification.info(labels.copied, { autoClose: 1500 })
    );
  };
  const copySelection = (): void => {
    if (rect) {
      copy(rectToTsv(model, shown, rect));
    }
  };

  const moveTo = (row: number, col: number, extend: boolean): void => {
    const r = Math.max(0, Math.min(shown.length - 1, row));
    const c = Math.max(0, Math.min(columns.length - 1, col));
    const base: ISelection =
      extend && selection
        ? selection
        : { anchorRow: r, anchorCol: c, row: r, col: c };
    table.setSelection({ ...base, row: r, col: c });
    const el = ref.current;
    if (el) {
      const top = r * ROW_HEIGHT;
      if (top < el.scrollTop) {
        el.scrollTop = top;
      } else if (top + ROW_HEIGHT > el.scrollTop + el.clientHeight - headerH) {
        el.scrollTop = top + ROW_HEIGHT - (el.clientHeight - headerH);
      }
      if (offsets[c] < el.scrollLeft) {
        el.scrollLeft = offsets[c];
      } else if (offsets[c + 1] > el.scrollLeft + el.clientWidth) {
        el.scrollLeft = offsets[c + 1] - el.clientWidth;
      }
    }
  };

  const onKeyDown = (event: React.KeyboardEvent): void => {
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === 'c') {
      event.preventDefault();
      copySelection();
      return;
    }
    if (mod && event.key.toLowerCase() === 'a' && shown.length > 0) {
      event.preventDefault();
      table.setSelection({
        anchorRow: 0,
        anchorCol: 0,
        row: shown.length - 1,
        col: columns.length - 1
      });
      return;
    }
    if (event.key === 'Escape') {
      setMenu(null);
      if (selection) {
        table.setSelection(null);
      }
      return;
    }
    if (shown.length === 0) {
      return;
    }
    const row = selection?.row ?? 0;
    const col = selection?.col ?? 0;
    const page = Math.max(1, Math.floor((view.h - headerH) / ROW_HEIGHT) - 1);
    const moves: Record<string, [number, number]> = {
      ArrowUp: [row - 1, col],
      ArrowDown: [row + 1, col],
      ArrowLeft: [row, col - 1],
      ArrowRight: [row, col + 1],
      PageUp: [row - page, col],
      PageDown: [row + page, col],
      Home: [row, 0],
      End: [row, columns.length - 1]
    };
    const target = moves[event.key];
    if (target) {
      event.preventDefault();
      moveTo(
        selection ? target[0] : 0,
        selection ? target[1] : 0,
        event.shiftKey
      );
    }
  };

  const startResize = (event: React.MouseEvent, column: number): void => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startWidth = table.width(column);
    const move = (e: MouseEvent): void =>
      table.setWidth(column, startWidth + e.clientX - startX);
    const up = (): void => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  };

  const cells: JSX.Element[] = [];
  for (let r = r0; r < r1; r++) {
    const original = shown[r];
    for (let c = c0; c < c1; c++) {
      const fc = formatCell(
        rows[original][c],
        columns[c].type,
        cut.has(`${original}:${c}`)
      );
      const selected =
        rect !== null &&
        r >= rect.r0 &&
        r <= rect.r1 &&
        c >= rect.c0 &&
        c <= rect.c1;
      const focus =
        selection !== null && selection.row === r && selection.col === c;
      cells.push(
        <div
          key={`${original}:${c}`}
          role="cell"
          data-row={r}
          data-col={c}
          aria-selected={selected || undefined}
          className={`jp-VerticaExplorer-cell jp-mod-${fc.kind}${r % 2 === 1 ? ' jp-mod-odd' : ''}${CODE_TYPE.test(columns[c].type) ? ' jp-mod-code' : ''}${selected ? ' jp-mod-selected' : ''}${focus ? ' jp-mod-focus' : ''}`}
          style={{
            top: headerH + r * ROW_HEIGHT,
            left: offsets[c],
            width: table.width(c),
            height: ROW_HEIGHT
          }}
          title={fc.kind === 'null' ? undefined : fc.title}
          onMouseDown={e => {
            if (e.button !== 0) {
              return;
            }
            setMenu(null);
            ref.current?.focus();
            if (e.shiftKey && selection) {
              table.setSelection({ ...selection, row: r, col: c });
            } else {
              table.setSelection({
                anchorRow: r,
                anchorCol: c,
                row: r,
                col: c
              });
            }
          }}
          onMouseEnter={e => {
            if (e.buttons === 1 && selection) {
              table.setSelection({ ...selection, row: r, col: c });
            }
          }}
        >
          {fc.kind === 'null' ? (
            <span className="jp-VerticaExplorer-null">
              {labels.previewNull}
            </span>
          ) : (
            fc.text
          )}
        </div>
      );
    }
  }

  const multi = rect !== null && (rect.r0 !== rect.r1 || rect.c0 !== rect.c1);
  return (
    <div className="jp-VerticaExplorer-gridWrap">
      <FilterBar state={table} shown={shown.length} total={rows.length} />
      <div className="jp-VerticaExplorer-gridHost">
        <div
          ref={ref}
          className="jp-VerticaExplorer-grid"
          role="table"
          tabIndex={0}
          aria-rowcount={shown.length + 1}
          aria-colcount={columns.length}
          aria-label={labels.gridLabel}
          onScroll={update}
          onKeyDown={onKeyDown}
          onContextMenu={e => {
            const cell = (e.target as HTMLElement).closest<HTMLElement>(
              '[role="cell"]'
            );
            if (!cell) {
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            const row = Number(cell.dataset.row);
            const col = Number(cell.dataset.col);
            const inside =
              rect !== null &&
              row >= rect.r0 &&
              row <= rect.r1 &&
              col >= rect.c0 &&
              col <= rect.c1;
            if (!inside) {
              table.setSelection({
                anchorRow: row,
                anchorCol: col,
                row,
                col
              });
            }
            const bounds = e.currentTarget.getBoundingClientRect();
            setMenu({
              x: e.clientX - bounds.left,
              y: e.clientY - bounds.top,
              row,
              col
            });
          }}
        >
          <div
            className="jp-VerticaExplorer-gridInner"
            style={{
              width: totalWidth,
              height: headerH + shown.length * ROW_HEIGHT
            }}
          >
            <div
              className="jp-VerticaExplorer-gridHeader"
              role="row"
              style={{ height: headerH, width: totalWidth }}
            >
              {columns.slice(c0, c1).map((col, i) => {
                const index = c0 + i;
                return (
                  <div
                    key={index}
                    role="columnheader"
                    className="jp-VerticaExplorer-headCell"
                    style={{
                      left: offsets[index],
                      width: table.width(index)
                    }}
                    aria-sort={
                      table.sort?.column === index
                        ? table.sort.direction === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : undefined
                    }
                    title={`${col.name} (${col.type})`}
                  >
                    <SortButton state={table} column={index} name={col.name} />
                    <span className="jp-VerticaExplorer-secondary">
                      {col.type}
                    </span>
                    {table.filtersVisible && (
                      <ColumnFilter
                        state={table}
                        model={model}
                        column={index}
                        name={col.name}
                      />
                    )}
                    <div
                      className="jp-VerticaExplorer-resizeHandle"
                      role="separator"
                      aria-orientation="vertical"
                      title={labels.resizeHint}
                      onMouseDown={e => startResize(e, index)}
                      onDoubleClick={() =>
                        table.setWidth(
                          index,
                          fitWidth(model, shown, index, col.name)
                        )
                      }
                    />
                  </div>
                );
              })}
            </div>
            {cells}
          </div>
          {menu && (
            <ContextMenu
              menu={menu}
              multi={multi}
              onClose={() => setMenu(null)}
              onCell={() => copy(cellTsv(model, shown, menu.row, menu.col))}
              onRow={() => copy(rowTsv(model, shown, menu.row))}
              onColumn={() => copy(columnTsv(model, shown, menu.col))}
              onSelection={copySelection}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function ContextMenu(props: {
  menu: IMenu;
  multi: boolean;
  onClose(): void;
  onCell(): void;
  onRow(): void;
  onColumn(): void;
  onSelection(): void;
}): JSX.Element {
  const { menu, multi, onClose } = props;
  React.useEffect(() => {
    const close = (): void => onClose();
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [onClose]);
  const item = (label: string, action: () => void): JSX.Element => (
    <button
      type="button"
      role="menuitem"
      className="jp-VerticaExplorer-menuItem"
      onMouseDown={e => e.stopPropagation()}
      onClick={() => {
        action();
        onClose();
      }}
    >
      {label}
    </button>
  );
  return (
    <div
      className="jp-VerticaExplorer-menu jp-VerticaExplorer-gridMenu"
      role="menu"
      style={{ left: menu.x, top: menu.y }}
    >
      {multi && item(labels.copySelection, props.onSelection)}
      {item(labels.copyCell, props.onCell)}
      {item(labels.copyRow, props.onRow)}
      {item(labels.copyColumn, props.onColumn)}
    </div>
  );
}

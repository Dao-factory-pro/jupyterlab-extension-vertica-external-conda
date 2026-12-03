import * as React from 'react';

import { labels } from '../labels';
import { ITableModel, TableState, suggestions } from './state';

/** Nom de colonne cliquable : trie croissant, decroissant, puis annule (EXG-L11-04). */
export function SortButton(props: {
  state: TableState;
  column: number;
  name: string;
}): JSX.Element {
  const { state, column, name } = props;
  const sort = state.sort;
  const direction =
    sort !== null && sort.column === column ? sort.direction : null;
  const arrow = direction === 'asc' ? '▲' : direction === 'desc' ? '▼' : '';
  const hint =
    direction === 'asc'
      ? labels.sortAscending
      : direction === 'desc'
        ? labels.sortDescending
        : '';
  return (
    <button
      type="button"
      className="jp-VerticaExplorer-sortBtn"
      aria-label={`${labels.sortColumn} ${name}${hint ? ` (${hint})` : ''}`}
      title={`${labels.sortColumn} ${name}${hint ? ` (${hint})` : ''}`}
      onClick={() => state.toggleSort(column)}
    >
      <span className="jp-VerticaExplorer-headName">{name}</span>
      <span className="jp-VerticaExplorer-sortMark" aria-hidden="true">
        {arrow}
      </span>
    </button>
  );
}

/** Zone de filtre libre d'une colonne, avec auto-completion par les valeurs de l'echantillon (EXG-L11-03). */
export function ColumnFilter(props: {
  state: TableState;
  model: ITableModel;
  column: number;
  name: string;
}): JSX.Element {
  const { state, model, column, name } = props;
  const [focused, setFocused] = React.useState(false);
  const listId = React.useId();
  const value = state.filter(column);
  const options = React.useMemo(
    () => (focused ? suggestions(model, column, value) : []),
    [focused, model, column, value]
  );
  return (
    <>
      <input
        type="text"
        className="jp-VerticaExplorer-colFilter"
        value={value}
        placeholder={labels.filterPlaceholder}
        aria-label={`${labels.filterColumn} ${name}`}
        title={labels.filterHint}
        list={focused ? listId : undefined}
        autoComplete="off"
        spellCheck={false}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={e => state.setFilter(column, e.target.value)}
      />
      {focused && (
        <datalist id={listId}>
          {options.map(option => (
            <option key={option} value={option} />
          ))}
        </datalist>
      )}
    </>
  );
}

/** Bouton « Filtres » : affiche ou masque la ligne de filtres des colonnes (E2). */
export function FilterToggle(props: { state: TableState }): JSX.Element {
  const { state } = props;
  React.useSyncExternalStore(state.subscribe, state.getVersion);
  return (
    <button
      type="button"
      className="jp-mod-styled jp-VerticaExplorer-btn"
      aria-pressed={state.filtersVisible}
      aria-disabled={state.filtered}
      title={labels.filtersToggleHint}
      onClick={() => state.toggleFilters()}
    >
      {`▽ ${labels.filtersToggle}`}
    </button>
  );
}

/** Ligne d'etat : « n sur N lignes », rappel de l'echantillon, effacement (EXG-L11-01, EXG-L11-05). */
export function FilterBar(props: {
  state: TableState;
  shown: number;
  total: number;
}): JSX.Element | null {
  const { state, shown, total } = props;
  if (!state.active) {
    return null;
  }
  return (
    <div className="jp-VerticaExplorer-filterBar" role="status">
      <span>
        {state.filtered
          ? labels.filterCount
              .replace('{n}', String(shown))
              .replace('{total}', String(total))
          : `${total} ${labels.previewRowCount}`}
      </span>
      <span className="jp-VerticaExplorer-secondary">
        {labels.filterSampleNote}
      </span>
      {shown === 0 && total > 0 && (
        <span className="jp-VerticaExplorer-fieldError">
          {labels.filterNoMatch}
        </span>
      )}
      <button
        type="button"
        className="jp-mod-styled jp-VerticaExplorer-btn"
        onClick={() => state.reset()}
      >
        {labels.filterClear}
      </button>
    </div>
  );
}

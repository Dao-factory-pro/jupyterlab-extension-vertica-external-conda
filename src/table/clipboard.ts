import { ITableModel, ISelection } from './state';

/** Texte d'une cellule pour la copie : valeur affichee, NULL = vide, tabulations et retours remplaces. */
export function copyText(text: string | null): string {
  return text === null ? '' : text.replace(/[\t\r\n]+/g, ' ');
}

export interface IRect {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}

/** Rectangle (inclusif) d'une selection. */
export function selectionRect(selection: ISelection): IRect {
  return {
    r0: Math.min(selection.anchorRow, selection.row),
    r1: Math.max(selection.anchorRow, selection.row),
    c0: Math.min(selection.anchorCol, selection.col),
    c1: Math.max(selection.anchorCol, selection.col)
  };
}

/** Une ligne par ligne visible, colonnes separees par des tabulations (collable dans un tableur). */
export function rectToTsv(
  model: ITableModel,
  shown: readonly number[],
  rect: IRect
): string {
  const lines: string[] = [];
  for (let r = rect.r0; r <= rect.r1 && r < shown.length; r++) {
    const cells: string[] = [];
    for (let c = rect.c0; c <= rect.c1; c++) {
      cells.push(copyText(model.text(shown[r], c)));
    }
    lines.push(cells.join('\t'));
  }
  return lines.join('\n');
}

export function cellTsv(
  model: ITableModel,
  shown: readonly number[],
  row: number,
  col: number
): string {
  return rectToTsv(model, shown, { r0: row, r1: row, c0: col, c1: col });
}

export function rowTsv(
  model: ITableModel,
  shown: readonly number[],
  row: number
): string {
  return rectToTsv(model, shown, {
    r0: row,
    r1: row,
    c0: 0,
    c1: model.columnCount - 1
  });
}

export function columnTsv(
  model: ITableModel,
  shown: readonly number[],
  col: number
): string {
  return rectToTsv(model, shown, {
    r0: 0,
    r1: shown.length - 1,
    c0: col,
    c1: col
  });
}

/** Largeur (px) qui contient le texte de l'en-tete et des premieres lignes : « ajuster au contenu » (E3). */
export function fitWidth(
  model: ITableModel,
  shown: readonly number[],
  col: number,
  header: string,
  sample = 200
): number {
  let longest = header.length + 4; // marge pour la fleche de tri
  for (let r = 0; r < Math.min(shown.length, sample); r++) {
    longest = Math.max(longest, (model.text(shown[r], col) ?? 'NULL').length);
  }
  return Math.round(longest * 7.4 + 24);
}

/** Index de colonne visible pour un decalage horizontal, par dichotomie sur les bords gauches. */
export function columnAt(offsets: readonly number[], x: number): number {
  let low = 0;
  let high = offsets.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (offsets[mid] <= x) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return low;
}

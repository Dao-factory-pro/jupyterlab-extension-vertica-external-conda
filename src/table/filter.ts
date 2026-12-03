/**
 * Filtre libre d'une colonne (EXG-L11-02) : un texte = « contient », `=` egal, `!` ne contient pas,
 * `>` `>=` `<` `<=` comparaison, `NULL` / `!NULL`, `a|b` = l'une ou l'autre des conditions.
 * Tout se calcule en memoire sur l'echantillon : aucune requete.
 */

/** Valeur d'une cellule pour les comparaisons ; `null` = valeur absente. */
export type CellValue = string | number | boolean | null | undefined;

export interface ICellInfo {
  /** Texte affiche (`null` = valeur absente). */
  text: string | null;
  /** Valeur brute servant aux comparaisons et au tri. */
  value: CellValue;
  /** Colonne numerique : comparaisons et tri sur les nombres. */
  numeric: boolean;
}

export type CellPredicate = (cell: ICellInfo) => boolean;

const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;

/** Nombre contenu dans `value` (nombre, ou texte decimal), sinon `null`. */
export function toNumber(value: CellValue): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const text = value.trim().replace(',', '.');
    return NUMBER.test(text) ? Number(text) : null;
  }
  return null;
}

function compare(cell: ICellInfo, operator: string, operand: string): boolean {
  if (cell.text === null) {
    return false;
  }
  const wanted = toNumber(operand);
  const have = toNumber(cell.value ?? cell.text);
  let order: number;
  if (wanted !== null && have !== null) {
    order = have - wanted;
  } else {
    const a = cell.text.toLowerCase();
    const b = operand.toLowerCase();
    order = a < b ? -1 : a > b ? 1 : 0;
  }
  switch (operator) {
    case '>':
      return order > 0;
    case '>=':
      return order >= 0;
    case '<':
      return order < 0;
    default:
      return order <= 0;
  }
}

/** Condition d'une alternative (sans `|`), ou `null` si elle est vide (rien a filtrer). */
function parseAlternative(raw: string): CellPredicate | null {
  const part = raw.trim();
  if (part === '') {
    return null;
  }
  if (/^null$/i.test(part)) {
    return cell => cell.text === null;
  }
  if (/^!\s*null$/i.test(part)) {
    return cell => cell.text !== null;
  }
  const comparison = /^(>=|<=|>|<)\s*(.*)$/.exec(part);
  if (comparison) {
    const operand = comparison[2].trim();
    return operand === ''
      ? null
      : cell => compare(cell, comparison[1], operand);
  }
  if (part.startsWith('=')) {
    const wanted = part.slice(1).trim().toLowerCase();
    return wanted === ''
      ? null
      : cell => cell.text !== null && cell.text.toLowerCase() === wanted;
  }
  if (part.startsWith('!')) {
    const unwanted = part.slice(1).trim().toLowerCase();
    return unwanted === ''
      ? null
      : cell =>
          cell.text !== null && !cell.text.toLowerCase().includes(unwanted);
  }
  const needle = part.toLowerCase();
  return cell => cell.text !== null && cell.text.toLowerCase().includes(needle);
}

/** Predicat d'un filtre saisi ; `null` si le filtre est vide (aucune ligne retiree). */
export function parseFilter(input: string): CellPredicate | null {
  const alternatives = input
    .split('|')
    .map(parseAlternative)
    .filter((p): p is CellPredicate => p !== null);
  if (alternatives.length === 0) {
    return null;
  }
  return cell => alternatives.some(p => p(cell));
}

const OPERATOR_PREFIX = /^(>=|<=|>|<|=|!)\s*/;

/**
 * Decoupe la saisie pour l'auto-completion : `prefix` (ce qui precede la partie en cours : alternatives
 * precedentes et operateur) et `needle` (le texte en cours de saisie).
 */
export function splitInput(input: string): { prefix: string; needle: string } {
  const bar = input.lastIndexOf('|');
  const head = bar < 0 ? '' : input.slice(0, bar + 1);
  const tail = bar < 0 ? input : input.slice(bar + 1);
  const lead = /^\s*/.exec(tail)?.[0] ?? '';
  const rest = tail.slice(lead.length);
  const operator = OPERATOR_PREFIX.exec(rest)?.[0] ?? '';
  return {
    prefix: head + lead + operator,
    needle: rest.slice(operator.length)
  };
}

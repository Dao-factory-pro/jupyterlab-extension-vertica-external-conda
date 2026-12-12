/**
 * Propositions de jointure (lot 13) : familles de types, proximite des noms, alias.
 * Logique pure, independante de CodeMirror et du serveur, donc testable.
 */

export type TypeFamily = 'integer' | 'decimal' | 'text' | 'datetime' | 'uuid';

export interface IColumnInfo {
  name: string;
  type: string;
}

/** Famille d'un type Vertica ; `null` = jamais une cle (flottant, booleen, binaire, complexe). */
export function typeFamily(type: string): TypeFamily | null {
  const t = type
    .toLowerCase()
    .replace(/\(.*\)/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (/^(int|integer|bigint|smallint|tinyint|int8)$/.test(t)) {
    return 'integer';
  }
  if (/^(numeric|decimal|number|money)$/.test(t)) {
    return 'decimal';
  }
  if (
    /^(varchar|char|character|character varying|long varchar|text|bpchar|nvarchar)$/.test(
      t
    )
  ) {
    return 'text';
  }
  if (
    /^(date|datetime|smalldatetime|time|timetz|timestamp|timestamptz|timestamp with time zone|timestamp without time zone)$/.test(
      t
    )
  ) {
    return 'datetime';
  }
  if (t === 'uuid') {
    return 'uuid';
  }
  return null;
}

/** Deux colonnes sont comparables : meme famille, entier et decimal exact entre eux. */
export function compatible(a: string, b: string): boolean {
  const fa = typeFamily(a);
  const fb = typeFamily(b);
  if (fa === null || fb === null) {
    return false;
  }
  return (
    fa === fb ||
    (fa === 'integer' && fb === 'decimal') ||
    (fa === 'decimal' && fb === 'integer')
  );
}

/** Singulier approximatif d'un nom (`clients` -> `client`) ; invariant s'il ne finit pas par « s ». */
export function singular(name: string): string {
  const n = name.toLowerCase();
  return n.length > 2 && n.endsWith('s') && !n.endsWith('ss')
    ? n.slice(0, -1)
    : n;
}

/** Colonnes generiques qui ne sont jamais des cles de jointure (EXG-L13-07). */
const GENERIC = new Set(
  (
    'created_at updated_at modified_at created_by updated_by load_date name nom label libelle description comment ' +
    'commentaire status statut'
  ).split(' ')
);

export function isGeneric(name: string): boolean {
  const n = name.toLowerCase();
  return GENERIC.has(n) || n.startsWith('etl_');
}

type JoinReason = 'key' | 'same' | 'plural' | 'check';

export interface IJoinPair {
  left: IColumnInfo;
  right: IColumnInfo;
  score: number;
  reason: JoinReason;
}

/** Noms que prend la cle etrangere vers `table` (`client_id`, `clients_id`). */
function foreignKeyNames(table: string): Set<string> {
  const t = table.toLowerCase();
  return new Set([`${t}_id`, `${singular(t)}_id`]);
}

function score(
  left: string,
  leftTable: string,
  right: string,
  rightTable: string
): { score: number; reason: JoinReason } | null {
  const l = left.toLowerCase();
  const r = right.toLowerCase();
  if (
    (l === 'id' && foreignKeyNames(leftTable).has(r)) ||
    (r === 'id' && foreignKeyNames(rightTable).has(l))
  ) {
    return { score: 95, reason: 'key' };
  }
  if (isGeneric(l) || isGeneric(r)) {
    return null;
  }
  if (l === r) {
    return l === 'id'
      ? { score: 40, reason: 'check' }
      : { score: 90, reason: 'same' };
  }
  if (singular(l) === singular(r)) {
    return { score: 80, reason: 'plural' };
  }
  return null;
}

/** Couples de colonnes candidats entre deux tables, du plus au moins fiable (EXG-L13-06 a 08). */
export function joinPairs(
  leftTable: string,
  leftColumns: IColumnInfo[],
  rightTable: string,
  rightColumns: IColumnInfo[]
): IJoinPair[] {
  if (leftTable.toLowerCase() === rightTable.toLowerCase()) {
    return []; // une table n'est pas jointe a elle-meme (v1)
  }
  const out: IJoinPair[] = [];
  for (const l of leftColumns) {
    for (const r of rightColumns) {
      if (!compatible(l.type, r.type)) {
        continue;
      }
      const found = score(l.name, leftTable, r.name, rightTable);
      if (found) {
        out.push({ left: l, right: r, ...found });
      }
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

/**
 * Alias propose pour `table` : initiales d'un nom compose, sinon premiere lettre, puis une lettre de plus
 * a chaque conflit (EXG-L13-13). Un alias est refuse s'il est deja pris, s'il est un mot reserve, ou
 * s'il commence le nom d'une table de la requete qui n'a pas d'alias.
 */
export function makeAlias(
  table: string,
  taken: ReadonlySet<string>,
  unaliased: readonly string[],
  reserved: ReadonlySet<string>
): string {
  // Mots separes par `_`, espaces ou ponctuation ; accents retires (`Mes Données` -> `md`).
  const plain = table
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const words = plain.split(/[^a-z0-9]+/).filter(Boolean);
  const name = words.join('_');
  const initials = words.length > 1 ? words.map(w => w[0]).join('') : '';
  const ok = (alias: string): boolean =>
    alias !== '' &&
    /^[a-z_]/.test(alias) &&
    !taken.has(alias) &&
    !reserved.has(alias.toUpperCase()) &&
    !unaliased.some(t => t.toLowerCase().startsWith(alias));
  const candidates: string[] = [];
  if (initials) {
    candidates.push(initials);
  }
  for (let n = 1; n <= name.length; n++) {
    candidates.push(name.slice(0, n));
  }
  for (const candidate of candidates) {
    if (ok(candidate)) {
      return candidate;
    }
  }
  let i = 2;
  while (!ok(`${name}${i}`)) {
    i++;
  }
  return `${name}${i}`;
}

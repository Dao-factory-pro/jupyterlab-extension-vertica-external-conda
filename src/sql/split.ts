/**
 * Decoupage d'un texte SQL en instructions (EXG-L9-07).
 *
 * Meme analyse lexicale que le backend (`sqlscan.py`) : un `;` dans une chaine `'...'`, un identifiant
 * `"..."`, un `$$...$$` ou un commentaire (`--`, `/* *\/`) ne separe pas deux instructions.
 */

/** Taille maximale d'un fichier SQL charge (EXG-L9-07). */
export const MAX_LOAD_LENGTH = 1_000_000;

const DOLLAR_TAG = /\$([A-Za-z_][A-Za-z0-9_]*)?\$/y;

/** Meme longueur que `sql` ; chaines, identifiants et commentaires y sont blanchis. */
export function maskCode(sql: string): string {
  const out = sql.split('');
  const n = sql.length;
  const blank = (start: number, end: number): void => {
    for (let k = start; k < Math.min(end, n); k++) {
      if (out[k] !== '\n' && out[k] !== '\r') {
        out[k] = ' ';
      }
    }
  };
  let i = 0;
  while (i < n) {
    const c = sql[i];
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < n) {
        if (sql[j] === c) {
          if (sql[j + 1] === c) {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      blank(i, j + 1);
      i = j + 1;
    } else if (c === '-' && sql[i + 1] === '-') {
      let j = sql.indexOf('\n', i);
      j = j < 0 ? n : j;
      blank(i, j);
      i = j;
    } else if (c === '/' && sql[i + 1] === '*') {
      let j = sql.indexOf('*/', i + 2);
      j = j < 0 ? n : j + 2;
      blank(i, j);
      i = j;
    } else if (c === '$') {
      DOLLAR_TAG.lastIndex = i;
      const m = DOLLAR_TAG.exec(sql);
      if (m) {
        const tag = m[0];
        let j = sql.indexOf(tag, i + tag.length);
        j = j < 0 ? n : j + tag.length;
        blank(i, j);
        i = j;
      } else {
        i++;
      }
    } else {
      i++;
    }
  }
  return out.join('');
}

/**
 * Instructions d'un texte, dans l'ordre, sans `;` final ; les instructions vides ou reduites a
 * des commentaires sont ignorees.
 */
export function splitStatements(text: string): string[] {
  const masked = maskCode(text);
  const statements: string[] = [];
  let start = 0;
  const push = (end: number): void => {
    const code = masked.slice(start, end);
    if (code.trim() !== '') {
      statements.push(text.slice(start, end).trim());
    }
  };
  for (let i = 0; i < masked.length; i++) {
    if (masked[i] === ';') {
      push(i);
      start = i + 1;
    }
  }
  push(masked.length);
  return statements;
}

/** Requete d'un texte : texte rogne et bornes `[from, to)` dans le texte d'origine. */
export interface IStatementRange {
  from: number;
  to: number;
  text: string;
}

/**
 * Requete a lancer quand rien n'est selectionne (EXG-L11-08) : celle ou se trouve le curseur, sinon
 * la premiere ; `null` si le texte ne contient aucune requete.
 *
 * Une requete s'etend de la fin du `;` precedent jusqu'a son propre `;` inclus : les espaces et
 * commentaires qui la precedent lui appartiennent, un curseur juste apres son `;` aussi. Le curseur
 * dans les espaces qui suivent la derniere requete, ou entre deux `;` consecutifs, n'est dans aucune
 * requete : on lance alors la premiere.
 */
export function statementRangeAt(
  text: string,
  cursor: number
): IStatementRange | null {
  const masked = maskCode(text);
  const segments: { start: number; end: number; cover: number }[] = [];
  let start = 0;
  const push = (end: number, cover: number): void => {
    if (masked.slice(start, end).trim() !== '') {
      segments.push({ start, end, cover });
    }
  };
  for (let i = 0; i < masked.length; i++) {
    if (masked[i] === ';') {
      push(i, i + 1);
      start = i + 1;
    }
  }
  push(masked.length, masked.length);
  const chosen =
    segments.find(s => cursor >= s.start && cursor <= s.cover) ?? segments[0];
  if (!chosen) {
    return null;
  }
  const raw = text.slice(chosen.start, chosen.end);
  const lead = raw.length - raw.replace(/^\s+/, '').length;
  const trimmed = raw.trim();
  return {
    from: chosen.start + lead,
    to: chosen.start + lead + trimmed.length,
    text: trimmed
  };
}

export function statementAt(text: string, cursor: number): string | null {
  return statementRangeAt(text, cursor)?.text ?? null;
}

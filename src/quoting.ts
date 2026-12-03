/**
 * Quoting des identifiants SQL a l'affichage (RT-10, RT-11, EXG-L4-08).
 * Implementee une seule fois ici ; le backend (`sqlgen.quote_ident`) quote toujours,
 * avec la meme regle d'echappement, et les tests partagent les memes cas.
 */

/**
 * Mots reserves de Vertica (liste statique, a confirmer sur le serveur reel : Q-13,
 * v_catalog.keywords). Comparaison insensible a la casse.
 */
export const RESERVED_WORDS: ReadonlySet<string> = new Set(
  (
    'ALL ANALYSE ANALYZE AND ANY ARRAY AS ASC BINARY BOTH CASE CAST CHECK COLUMN CONSTRAINT ' +
    'CORRELATION CREATE CURRENT_DATABASE CURRENT_DATE CURRENT_SCHEMA CURRENT_TIME ' +
    'CURRENT_TIMESTAMP CURRENT_USER DEFAULT DEFERRABLE DESC DISTINCT DO ELSE ENCODED END ' +
    'EXCEPT FALSE FOR FOREIGN FROM GRANT GROUP GROUPED HAVING IN INITIALLY INTERSECT INTERVAL ' +
    'INTERVALYM INTO JOIN KSAFE LEADING LIMIT LOCALTIME LOCALTIMESTAMP MATCH MINUS MOVEOUT NEW ' +
    'NOT NULL NULLSEQUAL OFFSET OLD ON ONLY OR ORDER PINNED PLACING PRIMARY PROJECTION ' +
    'REFERENCES SCHEMA SEGMENTED SELECT SESSION_USER SOME SYSDATE TABLE THEN TIMESERIES TO ' +
    'TRAILING TRUE UNBOUNDED UNION UNIQUE UNSEGMENTED USER USING WHEN WHERE WINDOW WITH WITHIN'
  ).split(' ')
);

const SIMPLE_IDENT = /^[a-z_][a-z0-9_$]*$/;

/** Entoure de guillemets doubles en doublant les guillemets internes ; refuse vide et NUL. */
export function quoteIdent(name: string): string {
  if (name === '') {
    throw new Error('Identifiant SQL vide.');
  }
  if (name.includes('\u0000')) {
    throw new Error('Identifiant SQL invalide (caractère nul).');
  }
  return '"' + name.replace(/"/g, '""') + '"';
}

/** Quote seulement si necessaire : caracteres hors [a-z0-9_$], majuscules, chiffre initial, mot reserve. */
export function quoteIfNeeded(name: string): string {
  if (SIMPLE_IDENT.test(name) && !RESERVED_WORDS.has(name.toUpperCase())) {
    return name;
  }
  return quoteIdent(name);
}

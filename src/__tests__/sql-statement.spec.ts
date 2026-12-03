import { splitStatements, statementAt } from '../sql/split';

const TEXT = 'SELECT 1;\nSELECT 2;\n\nSELECT 3';

describe('CA-L11-07 requête à lancer sans sélection', () => {
  it('le curseur dans une requête la désigne', () => {
    expect(statementAt(TEXT, 3)).toBe('SELECT 1');
    expect(statementAt(TEXT, TEXT.indexOf('SELECT 2') + 4)).toBe('SELECT 2');
    expect(statementAt(TEXT, TEXT.length)).toBe('SELECT 3');
    expect(statementAt(TEXT, TEXT.indexOf('SELECT 3'))).toBe('SELECT 3');
  });

  it('juste après le « ; » : la requête qui précède ; les espaces avant une requête lui appartiennent', () => {
    expect(statementAt(TEXT, TEXT.indexOf(';') + 1)).toBe('SELECT 1');
    expect(statementAt(TEXT, TEXT.indexOf(';') + 2)).toBe('SELECT 2');
    // ligne vide entre « SELECT 2; » et « SELECT 3 »
    expect(statementAt(TEXT, TEXT.indexOf('SELECT 3') - 1)).toBe('SELECT 3');
  });

  it('hors de toute requête : la première', () => {
    expect(statementAt('SELECT 1;\nSELECT 2;\n  ', 22)).toBe('SELECT 1');
    // espace entre deux « ; » : aucune requête, donc la première
    expect(statementAt('SELECT 1;SELECT 2; ;SELECT 3', 19)).toBe('SELECT 1');
    expect(statementAt('  \n SELECT 7', 0)).toBe('SELECT 7');
  });

  it('un « ; » dans une chaîne, un identifiant, $$ ou un commentaire ne coupe pas', () => {
    const text =
      'SELECT \'a;b\' AS t; -- x ; y\nSELECT "c;d", $$e;f$$ /* g;h */ FROM t';
    expect(splitStatements(text)).toHaveLength(2);
    expect(statementAt(text, 8)).toBe("SELECT 'a;b' AS t");
    expect(statementAt(text, text.length - 3)).toBe(
      '-- x ; y\nSELECT "c;d", $$e;f$$ /* g;h */ FROM t'
    );
  });

  it('une seule requête sans « ; », ou aucune requête', () => {
    expect(statementAt('SELECT 1 FROM t', 4)).toBe('SELECT 1 FROM t');
    expect(statementAt('', 0)).toBeNull();
    expect(statementAt(' ; ;  -- rien ;\n', 3)).toBeNull();
  });
});

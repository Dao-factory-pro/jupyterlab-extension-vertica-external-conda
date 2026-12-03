import { quoteIdent, quoteIfNeeded } from '../quoting';

describe('CA-L4-11 quoting identique au backend', () => {
  // Memes cas que CA-L2-11 (jupyterlab_vertica_explorer/tests/test_catalog.py).
  it.each([
    ['a"b', '"a""b"'],
    ['Mon Schéma', '"Mon Schéma"'],
    ['select', '"select"'],
    ['MAJ', '"MAJ"'],
    ['é', '"é"'],
    ['"', '""""']
  ])('quoteIdent(%j) = %s', (brut, attendu) => {
    expect(quoteIdent(brut)).toBe(attendu);
  });

  it('refuse le nom vide et le caractère nul', () => {
    expect(() => quoteIdent('')).toThrow();
    expect(() => quoteIdent('a\u0000b')).toThrow();
  });

  it('pour les noms à quoter, quoteIfNeeded = quoteIdent', () => {
    for (const nom of ['a"b', 'Mon Schéma', 'MAJ', 'é', 'select']) {
      expect(quoteIfNeeded(nom)).toBe(quoteIdent(nom));
    }
  });
});

describe('CA-L4-03 quoting seulement si nécessaire', () => {
  it('mot réservé quoté, nom simple non quoté', () => {
    expect(quoteIfNeeded('order')).toBe('"order"');
    expect(quoteIfNeeded('ORDER')).toBe('"ORDER"');
    expect(quoteIfNeeded('clients')).toBe('clients');
    expect(quoteIfNeeded('_tmp1$')).toBe('_tmp1$');
  });

  it('chiffre initial, espace, majuscule, accent, tiret : quotés', () => {
    for (const nom of ['1abc', 'a b', 'Abc', 'accentué', 'a-b']) {
      expect(quoteIfNeeded(nom)).toBe(`"${nom}"`);
    }
  });
});

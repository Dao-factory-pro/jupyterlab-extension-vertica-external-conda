import { toCsv } from '../files/csv';
import {
  analyzeCsv,
  buildCsv,
  cleanSpecial,
  CsvSpecial,
  DEFAULT_CSV_OPTIONS,
  parseCsv,
  roundTrips
} from '../files/csv-export';

const HEADER = ['id', 'note'];
const ROWS = [
  [1, 'a,b'],
  [2, 'ligne1\nligne2'],
  [3, 'x"y'],
  [4, null]
];

describe('CA-L9-13 export CSV contrôlé', () => {
  it('détecte retours à la ligne, contrôle et séparateur', () => {
    const r = analyzeCsv(HEADER, ROWS, ',');
    expect(r.special).toBe(1);
    expect(r.separator).toBe(1);
    expect(r.risky).toBe(true);
    expect(r.suggested).toBe(';');
  });

  it("ne signale pas un guillemet seul ni l'absence de risque", () => {
    expect(analyzeCsv(HEADER, [[1, 'x"y']], ',').risky).toBe(false);
    expect(analyzeCsv(HEADER, [[1, 'a b']], ',').special).toBe(1);
    expect(analyzeCsv(HEADER, [[1, 'a\tb']], '\t').separator).toBe(1);
  });

  it('propose un séparateur absent des données ou aucun', () => {
    expect(analyzeCsv(HEADER, [[1, 'a;b']], ',').suggested).toBe('\t');
    expect(analyzeCsv(HEADER, [[1, ',;\t|']], ',').suggested).toBeNull();
  });

  it('par défaut, identique à toCsv', () => {
    expect(buildCsv(HEADER, ROWS)).toBe(toCsv(HEADER, ROWS));
    expect(buildCsv(HEADER, ROWS, DEFAULT_CSV_OPTIONS)).toBe(
      'id,note\n1,"a,b"\n2,"ligne1\nligne2"\n3,"x""y"\n4,\n'
    );
  });

  it('applique séparateur, tout entre guillemets et BOM', () => {
    const out = buildCsv(HEADER, [[1, 'a,b']], {
      ...DEFAULT_CSV_OPTIONS,
      delimiter: ';',
      quoteAll: true,
      bom: true
    });
    expect(out).toBe('﻿"id";"note"\n"1";"a,b"\n');
  });

  it('traite les caractères spéciaux', () => {
    const t = (m: CsvSpecial): string => cleanSpecial('a\nb\r c', m);
    expect(t('keep')).toBe('a\nb\r c');
    expect(t('remove')).toBe('abc');
    expect(t('space')).toBe('a b  c');
    expect(t('escape')).toBe('a\\nb\\r\\u2028c');
    expect(t('html')).toBe('a&#10;b&#13;&#8232;c');
    expect(t('url')).toBe('a%0Ab%0D%E2%80%A8c');
  });

  it('relit le texte produit pour toutes les options', () => {
    const modes: CsvSpecial[] = [
      'keep',
      'remove',
      'space',
      'escape',
      'html',
      'url'
    ];
    for (const special of modes) {
      for (const delimiter of [',', ';', '\t', '|']) {
        for (const quoteAll of [false, true]) {
          expect(
            roundTrips(HEADER, ROWS, {
              delimiter,
              quoteAll,
              special,
              bom: true
            })
          ).toBe(true);
        }
      }
    }
  });

  it('parseCsv gère guillemets doublés, CRLF et champs multi-lignes', () => {
    expect(parseCsv('a,"b ""c""\nd"\r\ne,\n', ',')).toEqual([
      ['a', 'b "c"\nd'],
      ['e', '']
    ]);
  });
});

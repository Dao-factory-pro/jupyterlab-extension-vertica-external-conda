import { windowRange, WINDOW_THRESHOLD } from '../tree/window';

declare const require: (name: string) => {
  readFileSync: (path: string, encoding: string) => string;
};
declare const process: { cwd: () => string };

const read = (...parts: string[]): string =>
  require('fs').readFileSync([process.cwd(), ...parts].join('/'), 'utf-8');

describe('lot 32 : grands schémas (fenêtrage de l’arbre)', () => {
  const heights = Array.from({ length: 5000 }, () => 24);

  it('CA-L32-01 : seules les lignes à l’écran (et un peu autour) sont dessinées', () => {
    const top = windowRange(heights, 0, 600);
    expect(top.start).toBe(0);
    expect(top.end).toBeLessThan(60);
    expect(top.before).toBe(0);
    expect(top.after).toBe((5000 - top.end) * 24);
    const middle = windowRange(heights, 24 * 2500, 600);
    expect(middle.start).toBeGreaterThan(2400);
    expect(middle.end - middle.start).toBeLessThan(60);
    expect(
      middle.before + (middle.end - middle.start) * 24 + middle.after
    ).toBe(5000 * 24);
    const bottom = windowRange(heights, 24 * 5000 - 600, 600);
    expect(bottom.end).toBe(5000);
    expect(bottom.after).toBe(0);
  });

  it('CA-L32-02 : les hauteurs variables (titres, messages) sont comptées', () => {
    const mixed = [60, 24, 24, 24, 24];
    const r = windowRange(mixed, 70, 24);
    expect(r.before + r.after).toBeLessThanOrEqual(84 + 60);
    expect(r.start).toBe(0);
  });

  it('CA-L32-03 : le fenêtrage ne s’applique qu’aux longues listes, avec espaceurs et ARIA', () => {
    expect(WINDOW_THRESHOLD).toBeGreaterThan(50);
    const src = read('src', 'tree', 'TreeView.tsx');
    expect(src).toContain('windowRange(');
    expect(src).toContain('aria-setsize={visible.length}');
    expect(src).toContain('aria-hidden="true"');
  });
});

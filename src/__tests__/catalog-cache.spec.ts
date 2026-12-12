import { bumpCatalogGeneration } from '../catalog-generation';
import { ApiCompletionData } from '../sql/completion';

describe('P-12 : le cache de l’auto-complétion suit le catalogue', () => {
  it('après ⟳, les schémas sont relus au lieu d’être gardés', async () => {
    let appels = 0;
    const api = {
      listSchemas: async () => {
        appels += 1;
        return [{ name: 'public' }];
      }
    } as any;
    const data = new ApiCompletionData(api, () => 'prod');
    await data.schemas();
    await data.schemas();
    expect(appels).toBe(1);
    bumpCatalogGeneration();
    await data.schemas();
    expect(appels).toBe(2);
  });
});

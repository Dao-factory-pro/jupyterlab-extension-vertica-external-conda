import { englishLabels, frenchLabels } from '../labels';

describe('Lot 24 : boîte de connexion simple', () => {
  it('CA-L24-01 : la boîte garde ses libellés, en français et en anglais', () => {
    for (const cle of [
      'authLogin',
      'authCredential',
      'authSubmit',
      'authCancel',
      'authUnencrypted',
      'authTitle'
    ] as const) {
      expect(frenchLabels[cle]).toBeTruthy();
      expect(englishLabels[cle]).toBeTruthy();
    }
    expect(englishLabels.authSubmit).toBe('Sign in');
  });

  it('CA-L24-01 : les libellés retirés de la boîte ne sont plus dans les deux langues', () => {
    for (const cle of [
      'authBusy',
      'authMethodKerberos',
      'authMethodLdap',
      'authMethodUnknown',
      'authNoSecretKept'
    ]) {
      expect(cle in frenchLabels).toBe(false);
      expect(cle in englishLabels).toBe(false);
    }
  });
});

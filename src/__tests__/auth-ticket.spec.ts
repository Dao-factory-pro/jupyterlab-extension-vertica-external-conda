import { IAuthInfo } from '../api';
import { sansTicketKerberos } from '../auth/ticket';

function info(partial: Partial<IAuthInfo>, ticket: boolean | null): IAuthInfo {
  return {
    login: 'alice',
    method: 'kerberos',
    kerberos: { available: true, reason: null, realm: 'EXEMPLE', ticket },
    encrypted: true,
    ...partial
  };
}

describe('mise en avant de « Se connecter » (EXG-L14-11)', () => {
  it('EXG-L14-11 : Kerberos sans ticket → mise en avant', () => {
    expect(sansTicketKerberos(info({}, false))).toBe(true);
  });

  it('EXG-L14-11 : Kerberos avec ticket → pas de mise en avant', () => {
    expect(sansTicketKerberos(info({}, true))).toBe(false);
  });

  it('EXG-L14-11 : ticket inconnu ou pas de Kerberos → pas de mise en avant', () => {
    expect(sansTicketKerberos(info({}, null))).toBe(false);
    expect(sansTicketKerberos(info({ method: 'password' }, false))).toBe(false);
    expect(sansTicketKerberos(null)).toBe(false);
  });
});

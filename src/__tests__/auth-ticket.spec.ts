import { IAuthInfo } from '../api';
import {
  sansTicketKerberos,
  ticketNeedsSignIn,
  ticketText,
  ticketTone,
  ticketViewOfInfo,
  ticketViewOfStatus
} from '../auth/ticket';
import { labels, setLanguage } from '../labels';

function info(partial: Partial<IAuthInfo>, ticket: boolean | null): IAuthInfo {
  return {
    login: 'alice',
    method: 'kerberos',
    kerberos: {
      available: true,
      reason: null,
      realm: 'EXEMPLE',
      ticket,
      state: ticket === null ? null : ticket ? 'ok' : 'absent',
      expiresInS: null,
      renewalFailed: false
    },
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

describe('CA-L22-08 : libellés de l’état du ticket', () => {
  afterEach(() => setLanguage('fr'));

  it('CA-L22-08 : un libellé par état, avec la durée restante arrondie', () => {
    expect(
      ticketText({ state: 'ok', expiresInS: 36000, renewalFailed: false })
    ).toBe('Ticket Kerberos valide');
    expect(
      ticketText({ state: 'expiring', expiresInS: 1081, renewalFailed: false })
    ).toBe('Ticket Kerberos : expire dans 19 min');
    expect(
      ticketText({ state: 'expiring', expiresInS: 5, renewalFailed: false })
    ).toBe('Ticket Kerberos : expire dans 1 min');
    expect(
      ticketText({ state: 'absent', expiresInS: null, renewalFailed: false })
    ).toBe('Aucun ticket Kerberos valide');
  });

  it('CA-L22-08 : renouvellement impossible, même avec un ticket encore valide', () => {
    const view = {
      state: 'ok' as const,
      expiresInS: 7200,
      renewalFailed: true
    };
    expect(ticketText(view)).toBe(
      'Ticket Kerberos non renouvelable : connectez-vous à nouveau'
    );
    expect(ticketTone(view)).toBe('warn');
    expect(ticketNeedsSignIn(view)).toBe(true);
  });

  it('CA-L22-08 : ton et bouton « Se connecter » selon l’état', () => {
    const ok = { state: 'ok' as const, expiresInS: 3600, renewalFailed: false };
    expect(ticketTone(ok)).toBe('ok');
    expect(ticketNeedsSignIn(ok)).toBe(false);
    const bientot = { ...ok, state: 'expiring' as const };
    expect(ticketTone(bientot)).toBe('warn');
    expect(ticketNeedsSignIn(bientot)).toBe(true);
    const absent = { ...ok, state: 'absent' as const };
    expect(ticketTone(absent)).toBe('error');
    expect(ticketNeedsSignIn(absent)).toBe(true);
  });

  it('CA-L22-08 : rien à afficher sans Kerberos ni login connu', () => {
    expect(ticketViewOfStatus(null)).toBeNull();
    expect(
      ticketViewOfStatus({
        available: false,
        reason: 'no_library',
        state: null,
        principal: null,
        expiresInS: null,
        renewalFailed: false
      })
    ).toBeNull();
    expect(
      ticketViewOfStatus({
        available: true,
        reason: null,
        state: null,
        principal: null,
        expiresInS: null,
        renewalFailed: false
      })
    ).toBeNull();
    expect(ticketViewOfInfo(null)).toBeNull();
    expect(ticketViewOfInfo(info({}, null))).toBeNull();
    expect(ticketViewOfInfo(info({}, false))?.state).toBe('absent');
  });

  it('CA-L22-08 : libellés en français et en anglais, identiques à ceux des autres extensions', () => {
    setLanguage('en');
    expect(labels.ticketOk).toBe('Kerberos ticket valid');
    expect(
      ticketText({ state: 'expiring', expiresInS: 600, renewalFailed: false })
    ).toBe('Kerberos ticket: expires in 10 min');
    expect(labels.ticketAbsent).toBe('No valid Kerberos ticket');
    expect(labels.ticketRenewalFailed).toBe(
      'Kerberos ticket cannot be renewed: sign in again'
    );
    expect(labels.ticketSignIn).toBe('Sign in');
  });
});

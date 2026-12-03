import { IAuthInfo } from '../api';

/**
 * Vrai si la connexion utilise Kerberos et qu'aucun ticket n'est présent :
 * « Se connecter » est alors mis en avant dans la boîte (EXG-L14-11).
 */
export function sansTicketKerberos(info: IAuthInfo | null): boolean {
  return info?.method === 'kerberos' && info.kerberos.ticket === false;
}

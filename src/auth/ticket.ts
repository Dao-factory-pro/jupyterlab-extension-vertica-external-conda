import { IAuthInfo, IKerberosTicket, TicketState } from '../api';
import { labels } from '../labels';

/** Ce qu'il faut savoir du ticket pour l'afficher (réponse de la route ou de `auth-info`). */
export interface ITicketView {
  state: TicketState | null;
  expiresInS: number | null;
  renewalFailed: boolean;
}

/** Vue du ticket de la boîte d'authentification ; `null` sans Kerberos ni login connu. */
export function ticketViewOfInfo(info: IAuthInfo | null): ITicketView | null {
  const k = info?.kerberos;
  if (!k || !k.available || k.state === null) {
    return null;
  }
  return {
    state: k.state,
    expiresInS: k.expiresInS,
    renewalFailed: k.renewalFailed
  };
}

/** Vue du ticket de la ligne d'état du panneau ; `null` quand il n'y a rien à dire. */
export function ticketViewOfStatus(
  ticket: IKerberosTicket | null
): ITicketView | null {
  if (!ticket || !ticket.available || ticket.state === null) {
    return null;
  }
  return {
    state: ticket.state,
    expiresInS: ticket.expiresInS,
    renewalFailed: ticket.renewalFailed
  };
}

/** Libellé de l'état (libellés communs, docs/kerberos-commun.md § 5). */
export function ticketText(view: ITicketView): string {
  if (view.renewalFailed) {
    return labels.ticketRenewalFailed;
  }
  switch (view.state) {
    case 'ok':
      return labels.ticketOk;
    case 'expiring': {
      const minutes = Math.max(1, Math.ceil((view.expiresInS ?? 0) / 60));
      return labels.ticketExpiring.replace('{n}', String(minutes));
    }
    default:
      return labels.ticketAbsent;
  }
}

/** Ton d'affichage : `ok`, `warn` (expire bientôt ou non renouvelable) ou `error` (aucun ticket). */
export function ticketTone(view: ITicketView): 'ok' | 'warn' | 'error' {
  if (view.state === 'absent') {
    return 'error';
  }
  return view.state === 'expiring' || view.renewalFailed ? 'warn' : 'ok';
}

/** Un bouton « Se connecter » accompagne l'état dès qu'il n'est pas tout à fait sain. */
export function ticketNeedsSignIn(view: ITicketView): boolean {
  return ticketTone(view) !== 'ok';
}

/** Texte au survol du point d'état : la durée de validité restante quand elle est connue (D-120). */
export function ticketHover(view: ITicketView): string {
  if (
    ticketTone(view) !== 'ok' ||
    view.expiresInS === null ||
    view.expiresInS === undefined
  ) {
    return ticketText(view);
  }
  const minutes = Math.max(1, Math.floor(view.expiresInS / 60));
  const d =
    minutes >= 60
      ? `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`
      : `${minutes} min`;
  return labels.ticketValidFor.replace('{d}', d);
}

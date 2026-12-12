import { Dialog, ReactWidget } from '@jupyterlab/apputils';
import { Message } from '@lumino/messaging';
import * as React from 'react';

import { IAuthInfo, IExplorerApi, toApiError } from '../api';
import { labels } from '../labels';
import {
  sansTicketKerberos,
  ticketText,
  ticketTone,
  ticketViewOfInfo
} from './ticket';

/** Memoire du login seulement (jamais le mot de passe). */
interface ILoginStore {
  get(): Promise<string | null>;
  set(value: string): Promise<void>;
}

export interface IAuthDialogOptions {
  api: Pick<IExplorerApi, 'getAuthInfo' | 'authenticate'>;
  connection: string;
  /** Authentifie la session d'ecriture plutot que celle de lecture. */
  write?: boolean;
  loginStore?: ILoginStore;
}

function methodLabel(info: IAuthInfo | null): string {
  switch (info?.method) {
    case 'kerberos':
      return labels.authMethodKerberos;
    case 'password':
      return labels.authMethodLdap;
    default:
      return info ? labels.authMethodUnknown : '';
  }
}

function AuthForm(props: {
  options: IAuthDialogOptions;
  done: (ok: boolean) => void;
}): JSX.Element {
  const { options, done } = props;
  const [login, setLogin] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [info, setInfo] = React.useState<IAuthInfo | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const passwordRef = React.useRef<HTMLInputElement>(null);
  const loginRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    let alive = true;
    void (async () => {
      let known = '';
      try {
        const i = await options.api.getAuthInfo(options.connection);
        if (!alive) {
          return;
        }
        setInfo(i);
        known = i.login ?? '';
      } catch {
        // l'etat est informatif : on continue sans
      }
      if (!known && options.loginStore) {
        known = (await options.loginStore.get().catch(() => null)) ?? '';
      }
      if (alive) {
        setLogin(known);
        (known ? passwordRef : loginRef).current?.focus();
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const ok = login.trim() !== '' && password !== '' && !busy;
  /** Pas de ticket Kerberos : « Se connecter » est mis en avant (EXG-L14-11). */
  const noTicket = sansTicketKerberos(info);
  /** Etat du ticket, avec le message de renouvellement impossible (lot 22). */
  const ticket = ticketViewOfInfo(info);
  const submit = async (): Promise<void> => {
    if (!ok) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await options.api.authenticate(
        options.connection,
        login.trim(),
        password,
        options.write === true
      );
      void options.loginStore?.set(login.trim()).catch(() => undefined);
      setPassword('');
      done(true);
    } catch (reason) {
      setPassword('');
      setError(toApiError(reason).message);
      setBusy(false);
      passwordRef.current?.focus();
    }
  };

  return (
    <form
      className={
        noTicket
          ? 'jp-VerticaExplorer-authForm jp-VerticaExplorer-authEmphasis'
          : 'jp-VerticaExplorer-authForm'
      }
      onSubmit={e => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="jp-VerticaExplorer-authConn">{options.connection}</div>
      {info && <div role="status">{methodLabel(info)}</div>}
      {ticket && (
        <div
          className={`jp-VerticaExplorer-ticket jp-VerticaExplorer-ticket-${ticketTone(ticket)}`}
          role="status"
        >
          {ticketText(ticket)}
        </div>
      )}
      {info && !info.encrypted && (
        <div className="jp-VerticaExplorer-error" role="alert">
          {labels.authUnencrypted}
        </div>
      )}
      <label>
        {labels.authLogin}
        <input
          ref={loginRef}
          type="text"
          autoComplete="username"
          value={login}
          onChange={e => setLogin(e.target.value)}
        />
      </label>
      <label>
        {labels.authCredential}
        <input
          ref={passwordRef}
          type="password"
          autoComplete="off"
          value={password}
          onChange={e => setPassword(e.target.value)}
        />
      </label>
      <div className="jp-VerticaExplorer-hint">{labels.authNoSecretKept}</div>
      {error && (
        <div className="jp-VerticaExplorer-error" role="alert">
          {error}
        </div>
      )}
      {busy && (
        <div role="status" aria-live="polite">
          {labels.authBusy}
        </div>
      )}
      <span className="jp-VerticaExplorer-actions">
        <button
          type="button"
          className={
            noTicket
              ? 'jp-mod-styled jp-VerticaExplorer-btn jp-VerticaExplorer-ghostBtn'
              : 'jp-mod-styled jp-VerticaExplorer-btn'
          }
          onClick={() => done(false)}
        >
          {labels.authCancel}
        </button>
        <button
          type="submit"
          className="jp-mod-styled jp-mod-accept jp-VerticaExplorer-btn jp-VerticaExplorer-primaryBtn"
          aria-disabled={!ok}
          disabled={!ok}
        >
          {labels.authSubmit}
        </button>
      </span>
    </form>
  );
}

class AuthBody extends ReactWidget {
  constructor(
    private readonly _options: IAuthDialogOptions,
    private readonly _done: (ok: boolean) => void
  ) {
    super();
  }

  protected render(): JSX.Element {
    return <AuthForm options={this._options} done={this._done} />;
  }

  /** Le focus doit etre dans la boite pour qu'Echap la ferme. */
  protected onAfterAttach(msg: Message): void {
    super.onAfterAttach(msg);
    this.node.tabIndex = -1;
    this.node.focus();
  }
}

/** Ouvre la boite d'authentification ; vrai si la connexion est authentifiee (EXG-L14-10). */
export function openAuthDialog(options: IAuthDialogOptions): Promise<boolean> {
  return new Promise(resolve => {
    let succeeded = false;
    // eslint-disable-next-line prefer-const
    let dialog: Dialog<unknown>;
    const body = new AuthBody(options, ok => {
      succeeded = ok;
      dialog.dispose();
    });
    dialog = new Dialog({
      title: `${labels.authTitle} — ${options.connection}`,
      body,
      // Pas de boutons de pied : Entree doit valider le formulaire, pas annuler (EXG-L14-11).
      buttons: [],
      hasClose: true
    });
    dialog.addClass('jp-VerticaExplorer-selectDialog');
    dialog.addClass('jp-VerticaExplorer-authDialog');
    dialog
      .launch()
      .then(() => resolve(succeeded))
      .catch(() => resolve(succeeded)); // dispose() rejette la promesse du dialogue
  });
}

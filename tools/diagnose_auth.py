#!/usr/bin/env python3
"""Diagnostic de l'authentification (lot 14, Q-22) : a lancer sur le pod, sans mot de passe.

Usage : python tools/diagnose_auth.py CONNEXION [LOGIN]
Lecture seule : ne demande ni ne lit aucun mot de passe, n'ouvre pas de session.
Affiche (a coller dans docs/decisions.md) :
- la reponse du serveur a la sonde (premiere demande d'authentification) ;
- la presence de krb5.conf, du module kerberos, du domaine et d'un ticket valide.
"""

from __future__ import annotations

import sys
import time

from jupyterlab_vertica_explorer import auth, causes
from jupyterlab_vertica_explorer.connection_file import read_dsn


def main(argv: list[str]) -> int:
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 0 if argv else 2
    name = argv[0]
    login = argv[1] if len(argv) > 1 else auth.env_login()
    if not login:
        print("Aucun login : passer LOGIN en argument ou definir la variable kerberos_user_name.")
        return 2
    if not auth.login_valid(login):
        print(causes.message("invalid_login"))
        return 2
    info = read_dsn(name)
    print(f"Connexion : {name} (hote {info.get('host')}, port {info.get('port')})")
    print(f"Login : {login} (utilisateur base : {auth.db_user(login)})")
    result = auth.probe(info, auth.db_user(login))
    print(f"Sonde : {result.value} -> methodes {[m.value for m in auth.methods_for(result)]}")
    reason = auth.kerberos_unavailable_reason()
    print(f"Kerberos : {'disponible' if reason is None else 'indisponible (' + reason + ')'}")
    print(f"krb5.conf : {auth.krb5_config_path()}")
    realm = auth.default_realm()
    print(f"Domaine : {realm}")
    if reason is None:
        principal = auth.build_principal(login, realm)
        print(f"Principal : {principal} ; ticket valide : {auth.has_valid_ticket(principal)}")
        ticket = auth.current_ticket()
        if ticket is not None:
            lifetime = ticket["end"] - ticket["start"]
            remaining = ticket["end"] - time.time()
            print(
                f"Ticket lu : {ticket['principal']}, reste {max(remaining, 0) / 60:.0f} min sur "
                f"{lifetime / 60:.0f} min (renouvellement sous {auth.RENEWAL_THRESHOLD:.0%}, "
                f"signalé « expire bientôt » sous {auth.EXPIRING_THRESHOLD_SECONDS // 60} min)"
            )
    tls = str(info.get("tlsmode", "")).lower()
    print(f"Connexion chiffree : {tls not in ('', 'disable')}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

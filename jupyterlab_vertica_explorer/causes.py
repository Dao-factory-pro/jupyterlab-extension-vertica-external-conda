"""Causes d'echec Kerberos : vocabulaire commun aux extensions (lot 22, D-113).

Voir docs/kerberos-commun.md. Les cles (anglais) sont celles des reponses JSON ; les messages
francais sont la reference, l'anglais sert a ``i18n.py``. Ce module ne contient que des donnees :
le meme jeu de cles et de messages est utilise par l'extension SMB (``kinit.py``, lot 15).
"""

from __future__ import annotations

#: Cle de cause -> message francais (affiche tel quel dans la boite d'authentification).
MESSAGES_FR: dict[str, str] = {
    "invalid_login": (
        "Login invalide : il ne doit pas commencer par « - » ni contenir de caractère de contrôle."
    ),
    "password_refused": "Mot de passe refusé. Saisissez-le à nouveau.",
    "account_locked": "Compte verrouillé ou expiré : adressez-vous à votre administrateur.",
    "kdc_unreachable": "Serveur d\u2019authentification (KDC) injoignable : vérifiez le réseau.",
    "clock_skew": "Horloge décalée par rapport au serveur d\u2019authentification.",
    "unknown_principal": "Ce login est inconnu du domaine.",
    "no_config": "Aucune configuration Kerberos (krb5.conf) : voir KRB5_CONFIG.",
    "kinit_missing": "La commande « kinit » est introuvable sur ce serveur.",
    "timeout": "Délai dépassé lors de la connexion.",
    "other": "Connexion Kerberos impossible.",
}

MESSAGES_EN: dict[str, str] = {
    "invalid_login": "Invalid login: it must not start with “-” nor contain control characters.",
    "password_refused": "Password refused. Enter it again.",
    "account_locked": "Account locked or expired: contact your administrator.",
    "kdc_unreachable": "Authentication server (KDC) unreachable: check the network.",
    "clock_skew": "Clock out of sync with the authentication server.",
    "unknown_principal": "This login is unknown in the domain.",
    "no_config": "No Kerberos configuration (krb5.conf): see KRB5_CONFIG.",
    "kinit_missing": "The “kinit” command was not found on this server.",
    "timeout": "Timed out while signing in.",
    "other": "Kerberos sign-in failed.",
}

#: Causes propres a Vertica (echec de la connexion elle-meme, apres l'obtention du ticket).
VERTICA_FR: dict[str, str] = {
    "kerberos:no_library": "Bibliothèque Kerberos Python absente sur ce serveur.",
    "kerberos:refused": "Vertica a refusé le ticket Kerberos.",
    "kerberos:unreachable": "Serveur Vertica injoignable.",
    "password:unreachable": "Serveur Vertica injoignable.",
    "password:other": "Connexion par mot de passe impossible.",
}

VERTICA_EN: dict[str, str] = {
    "kerberos:no_library": "Kerberos Python library missing on this server.",
    "kerberos:refused": "Vertica refused the Kerberos ticket.",
    "kerberos:unreachable": "Vertica server unreachable.",
    "password:unreachable": "Vertica server unreachable.",
    "password:other": "Password sign-in failed.",
}

_LABELS = (("kerberos", "Kerberos", "Kerberos"), ("password", "Mot de passe", "Password"))


def message(cause: str) -> str:
    """Message francais d'une cle commune ; ``other`` si la cle est inconnue."""
    return MESSAGES_FR.get(cause, MESSAGES_FR["other"])


def describe_reason(reason: str) -> str:
    """Phrase francaise d'une raison ``methode:cause`` (``kerberos:kdc_unreachable``)."""
    method, _, cause = reason.partition(":")
    text = VERTICA_FR.get(reason) or MESSAGES_FR.get(cause) or MESSAGES_FR["other"]
    label = next((fr for key, fr, _ in _LABELS if key == method), method)
    return f"{label} : {text}"


def translate_reasons(text: str) -> str:
    """Traduit en anglais un texte compose de phrases ``describe_reason`` (voir ``i18n.py``)."""
    pairs = [(fr, en) for fr, en in zip(MESSAGES_FR.values(), MESSAGES_EN.values(), strict=True)]
    pairs += [(VERTICA_FR[key], VERTICA_EN[key]) for key in VERTICA_FR]
    pairs += [(f"{fr} : ", f"{en}: ") for _, fr, en in _LABELS]
    for fr, en in sorted(pairs, key=lambda pair: -len(pair[0])):
        text = text.replace(fr, en)
    return text

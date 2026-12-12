# Lot 22 — Alignement de l'authentification Kerberos avec l'extension SMB

- **Statut** : livré ; à valider (B50)
- **MVP** : non
- **Dépend de** : lot 14 (authentification Kerberos et LDAP)
- **Règles transverses applicables** : RT-03, RT-12, RT-13, RT-15 ; **aucun secret** dans le dépôt, les journaux, les sorties ni l'état de l'espace de travail

## Objectif

L'authentification Kerberos de cette extension et celle de l'extension `jupyterlab-smb-explorer` partagent le même socle (variables,
`kinit` par l'entrée standard, `klist`). Ce lot reprend ce que l'extension SMB a de mieux (login contrôlé, causes d'échec détaillées,
renouvellement du ticket, état visible) et fixe un vocabulaire commun, décrit dans [`docs/kerberos-commun.md`](../docs/kerberos-commun.md).

## Périmètre

### Inclus
- Contrôle du login avant la sonde et avant tout `kinit` (le défaut corrigé : un login `-X` était lu par `kinit` comme une option).
- Causes d'échec communes (clés, messages français et anglais) et message de chaque cause dans la boîte d'authentification.
- État du ticket (`ok`, `expiring`, `absent`), renouvellement par `kinit -R`, route légère `kerberos-ticket`.
- Ligne d'état du ticket sous la connexion et dans la boîte, avec « Se connecter ».
- Variable de délai commune `KERBEROS_KINIT_TIMEOUT_SECONDS` (l'ancien nom reste lu).
- Document commun `docs/kerberos-commun.md`, identique dans les deux dépôts.

### Exclus
- Le module Python partagé entre les deux dépôts : la copie synchronisée d'un cœur Kerberos reste à faire (notée en Q-53).
- L'ouverture automatique de la boîte d'authentification quand le ticket n'est plus renouvelable (voulue côté SMB, jugée trop intrusive
  ici : on affiche l'état et le bouton, D-113).
- Tout changement de l'ordre des méthodes (Kerberos puis LDAP, D-102) et de la sonde.

## Exigences

- **EXG-L22-01** — Un login est **valide** s'il n'est pas vide, ne commence pas par `-`, ne contient aucun caractère de contrôle, fait au
  plus 256 caractères et garde un nom non vide avant `@`. Un login invalide est refusé (`INVALID_REQUEST`, cause `invalid_login`) **avant**
  la sonde, `klist` et `kinit` ; `run_kinit` le refuse aussi, sans rien lancer.
- **EXG-L22-02** — Les échecs de `kinit` portent les **clés communes** `invalid_login`, `password_refused`, `account_locked`,
  `kdc_unreachable`, `clock_skew`, `unknown_principal`, `kinit_missing`, `timeout`, `other` (et `no_config` quand `krb5.conf` manque), avec les
  messages français et anglais de `docs/kerberos-commun.md`. Un mot de passe refusé **ou un compte verrouillé** arrête tout (un seul essai, pas
  de LDAP avec le même mot de passe) ; les autres causes laissent passer à LDAP.
- **EXG-L22-03** — Quand aucune méthode n'aboutit, le message de l'erreur `AUTH_UNAVAILABLE` dit **en clair** la raison de chaque méthode (au lieu des
  clés techniques, gardées dans `detail`), en français et en anglais.
- **EXG-L22-04** — `GET /connections/{name}/kerberos-ticket?login=` renvoie l'état du ticket du login (paramètre, sinon login retenu après une
  authentification Kerberos, sinon `kerberos_user_name`) : `available`, `reason`, `state`, `principal`, `expiresInS`, `renewalFailed`. Elle ne
  contacte ni Vertica ni le KDC, ne renvoie aucun secret, et `auth-info` porte les mêmes champs.
- **EXG-L22-05** — **Renouvellement** : dès qu'il reste moins de 20 % de la durée de vie du ticket **du login demandé**, `kinit -R` (sans mot de
  passe, jamais sur le ticket d'un autre principal). Un échec, ou un ticket expiré, donne `renewalFailed`, effacé par un ticket sain ou une
  authentification réussie.
- **EXG-L22-06** — **Délai de `kinit`** : `KERBEROS_KINIT_TIMEOUT_SECONDS` ; à défaut, ou si sa valeur est illisible, l'ancien nom
  `VEXP_KINIT_TIMEOUT_SECONDS` ; sinon 15 s.
- **EXG-L22-07** — Sous la connexion, une **ligne d'état** dit si le ticket est valide, expire bientôt (moins de 30 min), est absent ou n'est pas renouvelable,
  avec un bouton « Se connecter » dès que l'état n'est pas sain. Elle est relue toutes les minutes tant que Kerberos est utilisable et n'est pas
  affichée sans Kerberos ni login connu. La boîte d'authentification affiche le même état.
- **EXG-L22-08** — Le document `docs/kerberos-commun.md` liste les clés de cause et leurs messages exactement comme `causes.py`, les variables
  d'environnement et les libellés d'état ; il est identique à celui de l'extension SMB.

## Contrat

- Route nouvelle `GET /vertica-explorer/api/connections/<nom>/kerberos-ticket[?login=]` → `{available, reason, state, principal, expiresInS, renewalFailed}`.
- `auth-info` : `kerberos` gagne `state`, `expiresInS`, `renewalFailed` ; `reason` vaut `no_config` ou `no_library` (ancien `no_module`).
- Erreurs : `INVALID_REQUEST` (login invalide), `AUTH_REFUSED` (mot de passe refusé, compte verrouillé), `AUTH_UNAVAILABLE` (avec les raisons dites en clair).
- Module `causes.py` : clés et messages, sans logique.

## Critères d'acceptation

- **CA-L22-01** — Un login invalide (`-X`, caractère de contrôle, `@DOMAINE`, trop long, vide) est refusé sans sonde, sans `klist`, sans `kinit` ; `run_kinit` ne lance rien (pytest).
- **CA-L22-02** — La sortie de `kinit` est classée dans les clés communes ; un compte verrouillé arrête sans LDAP, comme un mot de passe refusé (pytest).
- **CA-L22-03** — Chaque clé a un message français et anglais (sans accent en anglais) ; `AUTH_UNAVAILABLE` dit chaque raison en clair dans les deux langues, sans secret (pytest).
- **CA-L22-04** — L'état du ticket vaut `ok`, `expiring`, `absent` ou `null` selon le ticket, le principal, le domaine et la disponibilité de Kerberos (pytest).
- **CA-L22-05** — Renouvellement sous 20 % sans mot de passe, jamais sur le ticket d'un autre, échec signalé puis effacé (pytest).
- **CA-L22-06** — La route `kerberos-ticket` et `auth-info` renvoient l'état sans secret, avec le login de l'environnement ou retenu (pytest).
- **CA-L22-07** — Délai de `kinit` : nom commun, ancien nom en repli (pytest).
- **CA-L22-08** — Libellés d'état en français et en anglais ; lecture à la minute, arrêt sans Kerberos ou à la fermeture ; « Se connecter » rouvre la boîte puis relit l'état (jest) ; ligne d'état et bouton à l'écran (Galata, API simulée).
- **CA-L22-09** — `docs/kerberos-commun.md` cite les clés, messages et variables de `causes.py` (pytest).

## Tests attendus

| CA | Niveau | Vertica réel |
|---|---|---|
| CA-L22-01 à 07, 09 | pytest (processus et serveur simulés) | non |
| CA-L22-08 | jest et e2e Galata (API simulée) | non |
| Ticket et renouvellement sur votre Vertica Kerberos | manuel (`docs/A-TESTER.md`, B50) | **oui** |

## Questions ouvertes liées

- **Q-53** — Cœur Kerberos partagé par copie synchronisée (`docs/questions-ouvertes.md`).

## Définition de terminé

Voir `AGENTS.md`, section « Livrable d'un lot ».

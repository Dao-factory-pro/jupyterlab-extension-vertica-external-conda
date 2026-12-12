# Kerberos : règles et vocabulaire communs

Ce document est **identique dans les deux dépôts** (`jupyterlab-extension-vertica` et `jupyterlab-smb-explorer`). Il fixe ce que les
deux extensions font de la même façon pour l'authentification Kerberos. C'est une **copie synchronisée à la main** (D-113 côté Vertica,
D-58 côté SMB) : quand on le modifie dans un dépôt, on reporte le changement dans l'autre dans la foulée. Aucun paquet partagé.

- Vertica : lot 14 (authentification Kerberos et LDAP), aligné par le lot 22.
- SMB : lot 10 (connexion Kerberos depuis l'extension), aligné par le lot 15.

## 1. Variables d'environnement

| Variable | Rôle | Défaut |
|---|---|---|
| `kerberos_user_name` | Login proposé (casse respectée, nom en minuscules) | aucun |
| `KERBEROS_DEFAULT_REALM` | Domaine ajouté à un login sans `@` ; sinon `default_realm` de `[libdefaults]` dans `krb5.conf` | aucun |
| `KRB5_CONFIG` | Fichier de configuration Kerberos | `/etc/krb5.conf` |
| `KERBEROS_KINIT_TIMEOUT_SECONDS` | Délai de `kinit`, en secondes | 15 |

Vertica lit encore l'ancien nom `VEXP_KINIT_TIMEOUT_SECONDS` quand le nom commun est absent ou illisible.

## 2. Règles communes

1. **Aucun secret conservé.** Le mot de passe n'existe que dans les arguments d'une fonction, le temps d'un appel ; il est transmis à
   `kinit` par l'**entrée standard**, jamais en argument ni dans l'environnement ; il n'est ni journalisé, ni renvoyé, ni conservé.
2. **Login valide** avant tout `kinit` : non vide, pas de `-` en tête (`kinit` le lirait comme une option), pas de caractère de
   contrôle, 256 caractères au plus, et un nom non vide avant `@`. Sinon : cause `invalid_login`, aucun processus lancé.
3. **Principal** : `login@DOMAINE` ; un login qui contient déjà `@` est utilisé tel quel.
4. **Un seul essai** par saisie. Un mot de passe refusé (`password_refused`) ou un compte verrouillé (`account_locked`) arrête tout :
   on ne tente pas le même mot de passe ailleurs.
5. **Renouvellement sans mot de passe** : dès qu'il reste moins de **20 %** de la durée de vie du ticket, `kinit -R`. Si le
   renouvellement échoue ou si le ticket est expiré, l'état passe à « non renouvelable » (`renewalFailed`) et l'utilisateur doit se
   reconnecter avec son mot de passe. Un ticket sain (obtenu depuis un terminal, par exemple) remet l'indicateur à zéro.
6. **Aucune destruction de ticket** (`kdestroy`) et aucun keytab.
7. **État du ticket lu sans contacter le KDC** (`klist`, ou GSSAPI pour SMB).

## 3. Clés de cause d'un échec

Les clés sont les mêmes dans les réponses JSON des deux extensions ; les messages sont affichés tels quels.

| Clé | Message français | Message anglais |
|---|---|---|
| `invalid_login` | Login invalide : il ne doit pas commencer par « - » ni contenir de caractère de contrôle. | Invalid login: it must not start with “-” nor contain control characters. |
| `password_refused` | Mot de passe refusé. Saisissez-le à nouveau. | Password refused. Enter it again. |
| `account_locked` | Compte verrouillé ou expiré : adressez-vous à votre administrateur. | Account locked or expired: contact your administrator. |
| `kdc_unreachable` | Serveur d’authentification (KDC) injoignable : vérifiez le réseau. | Authentication server (KDC) unreachable: check the network. |
| `clock_skew` | Horloge décalée par rapport au serveur d’authentification. | Clock out of sync with the authentication server. |
| `unknown_principal` | Ce login est inconnu du domaine. | This login is unknown in the domain. |
| `no_config` | Aucune configuration Kerberos (krb5.conf) : voir KRB5_CONFIG. | No Kerberos configuration (krb5.conf): see KRB5_CONFIG. |
| `kinit_missing` | La commande « kinit » est introuvable sur ce serveur. | The “kinit” command was not found on this server. |
| `timeout` | Délai dépassé lors de la connexion. | Timed out while signing in. |
| `other` | Connexion Kerberos impossible. | Kerberos sign-in failed. |

Classement de la sortie de `kinit` (insensible à la casse), dans cet ordre : « preauthentication failed » ou « password incorrect » →
`password_refused` ; « locked », « expired », « revoked » ou « disabled » → `account_locked` ; « clock skew » → `clock_skew` ;
« cannot contact any kdc », « cannot find kdc » ou « network » → `kdc_unreachable` ; « not found in kerberos database » ou
« client not found » → `unknown_principal` ; le reste → `other`. `kinit_missing` et `timeout` viennent de l'exécution du processus,
`no_config` de l'absence de `krb5.conf`.

Une raison supplémentaire décrit l'état de Kerberos (champ `reason`, jamais une cause de connexion) : `no_library` quand les
bibliothèques Python Kerberos sont absentes du serveur Jupyter (`gssapi` + `krb5` pour SMB, `kerberos` pour Vertica).

## 4. État du ticket (réponses JSON)

Les **valeurs** et les **noms de champs** sont communs : les clés JSON des API sont en camelCase dans les deux extensions
(le code Python reste en snake_case ; la conversion se fait à la frontière JSON). Exemple : `expiresInS`.

| Champ | Valeurs |
|---|---|
| `state` | `ok`, `expiring` (moins de 30 minutes), `absent` (aucun ticket, ticket expiré ou ticket d'un autre principal), `null` (rien à dire : Kerberos indisponible ou login inconnu) |
| `principal` | principal du ticket (ou attendu) ; jamais un secret |
| `expiresInS` | secondes restantes, ou `null` |
| `renewalFailed` | `true` tant que le dernier renouvellement a échoué |
| `reason` | pourquoi Kerberos est inutilisable sur ce serveur : `no_config` ou `no_library` ; `null` sinon |
| `available` | Vertica seulement : Kerberos utilisable sur ce serveur ? (SMB : `state` vaut `absent` et `reason` dit pourquoi) |

Réponse de connexion (`POST`) : `{ ok, cause, principal }` pour SMB, erreur `{ code, message, detail }` pour Vertica ; dans les deux cas
`cause` ou `detail` porte une clé de la section 3.

## 5. Libellés de l'état du ticket

| Clé de libellé | Français | Anglais |
|---|---|---|
| `ticketOk` | Ticket Kerberos valide | Kerberos ticket valid |
| `ticketExpiring` | Ticket Kerberos : expire dans {n} min | Kerberos ticket: expires in {n} min |
| `ticketAbsent` | Aucun ticket Kerberos valide | No valid Kerberos ticket |
| `ticketRenewalFailed` | Ticket Kerberos non renouvelable : connectez-vous à nouveau | Kerberos ticket cannot be renewed: sign in again |

Un bouton de connexion accompagne l'état dès qu'il n'est pas `ok` (« Se connecter » / « Sign in », dans les deux extensions).

Dans les deux extensions, « Aucun ticket Kerberos valide » est suivi du seul bouton « Se connecter » : aucune consigne ne renvoie au terminal (lot 17 côté SMB, lot 24 côté Vertica).

## 6. Différences voulues

| Sujet | SMB | Vertica |
|---|---|---|
| Méthodes | Kerberos seul | Kerberos, puis mot de passe (LDAP) en secours, après une **sonde** (voir ci-dessous) |
| Bibliothèques | `pyspnego`, `python-gssapi`, `pykrb5`, `krb5` | `pykerberos` (module `kerberos`) |
| Route de l'état | `GET /etat` (état général du panneau, champ `kerberos`) | `GET /connections/{nom}/kerberos-ticket`, et `auth-info` |
| Où s'affiche l'état | bandeau au pied du panneau, interrogé par le panneau | ligne sous la connexion, interrogée à intervalle régulier, et boîte d'authentification |
| Ouverture de la boîte | seule, au premier affichage et quand le ticket n'est plus renouvelable | à la demande, ou quand une connexion échoue pour authentification |
| Mémoire du login | processus serveur | état de l'espace de travail JupyterLab (le login n'est pas un secret) |
| Noms dans le code | français (`kinit.py`, `connecter`) | anglais (`auth.py`, `run_kinit`) |

**La sonde de Vertica** envoie à Vertica le message de démarrage avec le nom d'utilisateur, **sans mot de passe**, lit uniquement la
première demande d'authentification du serveur (aucune, mot de passe, Kerberos, OAuth) puis ferme. Elle ne sert qu'à afficher la
méthode attendue et à refuser OAuth ; elle n'existe pas côté SMB, où il n'y a qu'une méthode.

## 7. Interface commune

- Le **nom court** du produit est affiché dans le titre du panneau, la catégorie de la palette et l'aide : « Vertica » et « NAS » (le nom
  technique du paquet SMB, `jupyterlab-smb-explorer`, ne change pas).
- L'**état du ticket** est une ligne sous la ligne de connexion (serveur), avec le bouton « Se connecter » à côté dès que l'état n'est pas `ok`.
- Un menu « ⋯ » à droite de l'en-tête regroupe les actions de connexion (Actualiser, Se reconnecter / Se déconnecter), loin des icônes d'usage
  courant ; la touche Échap et un clic à côté le ferment.
- Le titre et la description du schéma de préférences sont bilingues (« Français / English »).

# Lot 14 — Authentification Kerberos et LDAP

- **Statut** : réalisé et testé par simulation ; validation réelle à faire (B23 de `docs/A-TESTER.md`)
- **MVP** : non
- **Dépend de** : lot 1 (connexions)
- **Règles transverses applicables** : RT-03, RT-12, RT-13, RT-15 ; **aucun secret** dans le dépôt, les journaux, les sorties ni l'état de l'espace de travail ; tout accès réseau a un timeout

## Objectif (vue du product owner)

Quand la connexion directe échoue parce que l'authentification est refusée, l'extension ne s'arrête plus sur une erreur : elle
trouve le login, demande le mot de passe, essaie **Kerberos** (si la machine est configurée pour) puis **LDAP**, et ouvre la
connexion. Elle commence par demander à Vertica **quelle authentification il exige** pour ne pas essayer une méthode inutile.

## Parcours cible

1. **Tentative actuelle, inchangée** : fichier de connexions, ticket Kerberos déjà présent, confiance (`trust`)… Si elle réussit, rien de plus.
2. **Échec d'authentification** (et seulement lui : pas pour un réseau injoignable) → on cherche le **login** dans la variable d'environnement prévue ; sinon on le **demande**.
3. **Négociation** : une sonde envoie à Vertica le nom d'utilisateur et lit **la première réponse** (aucune authentification demandée / Kerberos / mot de passe / autre). Elle ne transmet aucun mot de passe.
4. **Kerberos** si Vertica le demande (ou si la négociation est inconnue) **et** que la machine est configurée (`/etc/krb5.conf`) : ticket déjà valide pour `login@DOMAINE` → on s'en sert ; sinon **`kinit`** avec le mot de passe saisi, puis connexion Kerberos.
5. **LDAP** (authentification par mot de passe côté Vertica) si Vertica le demande, ou si Kerberos a échoué **pour une autre raison qu'un mot de passe refusé**.
6. Mot de passe refusé → on **s'arrête** et on redemande (un seul essai par méthode, pas d'enchaînement avec le même mot de passe).

## Décisions déjà prises avec l'utilisateur (D-64)

| Sujet | Décision |
|---|---|
| Tests | **Simulation** de tous les cas + **script de diagnostic** à lancer chez l'utilisateur (la validation réelle vient de lui). |
| Mot de passe | **Jamais conservé** : utilisé une fois (kinit ou connexion), puis effacé. |
| Échecs | **Un seul essai** ; mot de passe refusé = arrêt et nouvelle saisie ; on passe à LDAP (secours) si Kerberos échoue pour une autre cause (pas de `krb5.conf`, KDC injoignable, service inconnu…). |
| Login | Variable d'environnement **`kerberos_user_name`** (nom exact donné par l'utilisateur, en minuscules), puis saisie. |
| Domaine par défaut | Variable d'environnement **`KERBEROS_DEFAULT_REALM`** ; à défaut, `default_realm` de `krb5.conf`. |

## Périmètre

### Inclus
- Détection de l'échec d'authentification, boîte de saisie du login et du mot de passe, ordre des méthodes, messages par cause.
- Sonde de négociation (première réponse de Vertica) et ordre des méthodes qui en découle.
- Kerberos : lecture de `krb5.conf`, ticket existant, `kinit`, connexion avec les options de service du fichier de connexions.
- LDAP : connexion par mot de passe (le serveur applique la méthode LDAP configurée).
- Script de diagnostic `tools/diagnose_auth.py` (sans mot de passe dans ses sorties).

### Exclus
- Conservation du mot de passe (même en mémoire), renouvellement automatique des tickets, SSO du navigateur, OAuth, double authentification, gestion du changement de mot de passe expiré (message seulement).
- Toute écriture de secret sur disque, dans l'espace de travail JupyterLab ou dans un carnet.

## Exigences

- **EXG-L14-01** — La tentative de connexion **actuelle** reste la première et n'est pas modifiée ; la suite ne démarre que sur un échec classé `AUTH_FAILED` (marqueurs existants). Un échec réseau (hôte injoignable, délai dépassé) ne déclenche **jamais** la boîte d'authentification.
- **EXG-L14-02** — **Login** : valeur de la variable d'environnement **`kerberos_user_name`** (nom respecté tel quel, y compris la casse) ; si elle est absente ou vide, saisie dans la boîte, pré-remplie avec le dernier login utilisé (le login n'est pas un secret ; le mot de passe n'est jamais mémorisé).
- **EXG-L14-03** — **Négociation** : une sonde ouvre une connexion, envoie le message de démarrage avec le nom d'utilisateur et lit **uniquement** la première demande d'authentification du serveur, puis ferme. Résultats reconnus : *aucune*, *mot de passe* (clair, MD5, SHA-512 : LDAP et mot de passe interne sont indiscernables côté client), *Kerberos (GSS)*, *OAuth*, *inconnu*. La sonde n'envoie aucun mot de passe, a un délai de 5 s, et son résultat n'est pas conservé au-delà de la demande en cours.
- **EXG-L14-04** — **Ordre des méthodes** (D-102) : **Kerberos en première intention, LDAP en secours**, quelle que soit la réponse de la sonde (*Kerberos*, *mot de passe*, *inconnu* ou sonde en échec → Kerberos puis LDAP) ; *aucune* → connexion normale ; *OAuth* → message (hors périmètre). Le mot de passe n'est demandé que si une méthode en a besoin (Kerberos avec ticket valide : pas de mot de passe).
- **EXG-L14-05** — **Kerberos disponible** : `/etc/krb5.conf` (ou le fichier désigné par `KRB5_CONFIG`) existe, est lisible, et le module Kerberos est importable. Sinon l'étape est sautée et la raison est affichée (« aucune configuration Kerberos sur cette machine »).
- **EXG-L14-06** — **Principal** : `login@DOMAINE` ; le domaine vient de la variable d'environnement **`KERBEROS_DEFAULT_REALM`**, sinon du `default_realm` de `krb5.conf` ; un login qui contient déjà `@` est utilisé tel quel.
- **EXG-L14-07** — **Ticket** : si le cache de tickets contient un TGT **non expiré** pour ce principal, on l'utilise sans mot de passe ; sinon `kinit` est lancé avec le mot de passe transmis **par l'entrée standard** (jamais en argument de ligne de commande ni dans l'environnement), avec un délai de 15 s ; le cache utilisé est le cache par défaut de l'utilisateur du serveur Jupyter (Q-25).
- **EXG-L14-08** — **Connexion Kerberos** : options `kerberos_service_name` / `kerberos_host_name` du fichier de connexions (sinon valeurs par défaut de `vertica-python`).
- **EXG-L14-09** — **Un seul essai par méthode** : *mot de passe refusé* (kinit : pré-authentification refusée ; Vertica : authentification refusée avec le mot de passe) → arrêt, message « mot de passe refusé », boîte rouverte pour une nouvelle saisie ; *autre cause d'échec Kerberos* (KDC injoignable, principal de service inconnu, horloge décalée, erreur GSS) → LDAP avec le mot de passe déjà saisi ; *LDAP refusé* → arrêt.
- **EXG-L14-10** — **LDAP** : connexion par `user` + `password` avec le mécanisme existant de `vertica-python` ; si la connexion n'est pas chiffrée, un avertissement visible est affiché avant l'envoi du mot de passe (Q-23).
- **EXG-L14-11** — **Boîte de dialogue** : titre « Authentification requise — <connexion> » ; champs login (pré-rempli) et mot de passe (masqué, jamais affiché ni copiable) ; méthode(s) détectée(s) en clair ; « Se connecter » (Entrée) et « Annuler » ; Entrée valide le formulaire, jamais « Annuler » ; sans ticket Kerberos, « Se connecter » est mis en avant (D-75) ; focus sur le premier champ vide ; l'annulation n'ouvre rien et ne laisse aucune trace.
- **EXG-L14-12** — **Sécurité du mot de passe** : transmis une fois, dans le corps JSON d'une requête `POST` vers une route nouvelle (jeton et protection XSRF de Jupyter) ; jamais journalisé, jamais renvoyé, jamais dans un message d'erreur, jamais dans l'état de l'espace de travail ni les carnets ; supprimé de la mémoire dès l'usage (au mieux) ; les filtres de journaux masquent la clé `password`. Le login n'est pas considéré comme un secret.
- **EXG-L14-13** — **Variables d'environnement** documentées et déclarées au catalogue (`docs/installation.md`) : login, domaine par défaut, chemin de `krb5.conf` (Q-22), délais (sonde, kinit).
- **EXG-L14-14** — **Messages par cause**, en français et en anglais : mot de passe refusé ; compte verrouillé ou expiré (si le serveur le dit) ; KDC injoignable ; aucune configuration Kerberos ; ticket expiré ; service Kerberos inconnu ; LDAP refusé ; connexion non chiffrée.
- **EXG-L14-15** — **Script de diagnostic** `tools/diagnose_auth.py <connexion> [login]` : indique la présence de `krb5.conf`, le domaine par défaut, les tickets (`klist`), la réponse de la sonde de négociation et la méthode qui serait choisie ; lecture seule, aucun mot de passe demandé ni affiché, sorties sans secret.
- **EXG-L14-16** — **Dépendances** : le module Kerberos (`kerberos`/`pykerberos`) et les bibliothèques `krb5` du système, déclarés dans `environment.yml` (groupe « authentification ») et documentés dans `docs/compat-rhel.md`/`docs/installation.md` ; leur absence désactive Kerberos sans casser le reste (Q-24).

## Contrat

Route nouvelle `POST /vertica-explorer/api/connections/<nom>/authenticate` (corps `{login, password}`, réponse `{method, connected}` sans secret) ; route `GET …/connections/<nom>/auth-methods?login=…` pour la sonde ; erreurs `AUTH_REQUIRED` (déclenche la boîte), `AUTH_REFUSED` (mot de passe refusé), `AUTH_UNAVAILABLE` (méthode indisponible). Aucune donnée secrète dans les réponses ni les journaux.

## Critères d'acceptation

- **CA-L14-01** — Ordre des méthodes pour chaque réponse de la sonde (aucune, mot de passe, Kerberos, OAuth, inconnu, échec de la sonde) : Kerberos puis LDAP, y compris quand la sonde annonce un mot de passe (pytest).
- **CA-L14-02** — La sonde ne lit que la première demande d'authentification, n'envoie aucun mot de passe, respecte son délai et ferme la connexion (pytest, serveur simulé).
- **CA-L14-03** — Kerberos : `krb5.conf` absent ou illisible → étape sautée avec raison ; principal construit avec le domaine de la variable, de `krb5.conf`, ou déjà présent dans le login (pytest).
- **CA-L14-04** — Ticket valide → aucun `kinit` ; ticket absent ou expiré → `kinit` avec le mot de passe **par l'entrée standard** (jamais dans les arguments ni l'environnement) (pytest, processus simulé).
- **CA-L14-05** — Un seul essai : mot de passe refusé par kinit → arrêt sans LDAP ; KDC injoignable → LDAP avec le même mot de passe ; LDAP refusé → arrêt (pytest).
- **CA-L14-06** — Le mot de passe n'apparaît ni dans les journaux (niveau débogage compris), ni dans les réponses, ni dans les messages d'erreur, ni dans l'état de l'espace de travail ; le login seul est mémorisé (pytest + jest + Galata).
- **CA-L14-07** — Un échec réseau ne déclenche pas la boîte ; un échec d'authentification la déclenche avec le login pré-rempli (Galata, API simulée).
- **CA-L14-08** — Boîte : champ masqué, Entrée valide, Annuler n'ouvre rien, méthode détectée affichée, avertissement de connexion non chiffrée (Galata).
- **CA-L14-09** — Messages par cause et libellés en français et en anglais (jest).
- **CA-L14-10** — `tools/diagnose_auth.py` : sorties sans secret sur tous les cas simulés, code de sortie et message pour chaque état (pytest).
- **CA-L14-11** — Le module Kerberos absent désactive Kerberos sans erreur ; LDAP reste utilisable (pytest).

## Tests attendus

| CA | Niveau | Réel |
|---|---|---|
| CA-L14-01 à 06, 10, 11 | pytest (serveur et processus simulés) | non |
| CA-L14-06 à 09 | jest et e2e Galata (API simulée) | non |
| Validation sur votre Vertica Kerberos et LDAP | manuelle, avec `tools/diagnose_auth.py` (`docs/A-TESTER.md`) | **oui** |

## Découpage proposé (valeur d'abord)

1. **Tranche 1 — socle et LDAP** : détection de l'échec, boîte de dialogue, login, route d'authentification, LDAP, sécurité du mot de passe.
2. **Tranche 2 — sonde et script de diagnostic** : négociation, ordre des méthodes, `tools/diagnose_auth.py` (à lancer chez vous **avant** la tranche 3 pour voir ce que répond votre Vertica).
3. **Tranche 3 — Kerberos** : `krb5.conf`, principal, ticket, `kinit`, connexion Kerberos, règle d'échec « un seul essai ».

## Questions ouvertes liées

- **Q-22** — **Variables d'environnement** : login = `kerberos_user_name` et domaine par défaut = `KERBEROS_DEFAULT_REALM` (décidés). Reste à confirmer : le chemin de `krb5.conf` (`KRB5_CONFIG`, standard Kerberos, `/etc/krb5.conf` par défaut).
- **Q-23** — Connexion **non chiffrée** : avertir sans bloquer (proposé), ou refuser d'envoyer le mot de passe ?
- **Q-24** — Dépendances : le module Kerberos est compilé et dépend de bibliothèques système ; l'ajouter au **wheel « tout compris »** (Python 3.14, Linux) ou seulement à `environment.yml` ?
- **Q-25** — Cache de tickets : **cache par défaut** de l'utilisateur du serveur Jupyter (proposé, les autres outils en profitent) ou cache **dédié** à l'extension (plus isolé sur un serveur partagé) ?

## Définition de terminé

Voir `AGENTS.md`, section « Livrable d'un lot ».

# Installation et utilisation

Cette page explique comment installer **jupyterlab-vertica-explorer** à partir d'une *release*, sans compiler quoi que ce soit : le
paquet conda contient déjà le frontend compilé. Elle décrit aussi la connexion, l'authentification, les réglages et le dépannage.
Vue d'ensemble : [synthèse](synthese.md).

## Prérequis

| Élément | Version |
|---|---|
| Python | 3.11 ou plus |
| JupyterLab | 4.2 ou plus, **< 5** |
| `jupyter-server` | 2.13 ou plus, < 3 |
| `vertica-python` | installé dans le même environnement (déclaré comme dépendance). **VerticaPy n'est pas nécessaire** (D-48) |
| Fichier de connexions | au moins une connexion nommée dans le fichier au format VerticaPy (voir « Connexion Vertica ») |
| Kerberos (facultatif) | module Python `kerberos`, commandes `kinit` et `klist`, fichier `krb5.conf` : voir « Authentification » |

Node.js **n'est pas nécessaire** pour installer le paquet (seulement pour le développer). Le paquet est du Python pur (`py3-none-any`).

**Vertica visé : 26 et plus** (D-73). Les tests d'intégration automatiques tournent sur **25.4** (édition Community), **hors de cette
cible** : l'édition Community embarquée n'est plus acceptée à partir de la 26.1 (D-34) ; la 26.2 a seulement été observée (D-26). Validez
donc sur **votre** Vertica 26+ (scénarios B de [A-TESTER](A-TESTER.md)). RHEL 9 avec conda n'a pas encore été validé sur la machine
cible (B9).

## 1. Télécharger la release

Récupérer le paquet auprès de la personne qui vous a transmis cette copie, ou le construire avec `make package` (voir [RELEASE.md](../RELEASE.md)) :

- `jupyterlab_vertica_explorer-X.Y.Z-py_0.conda` — **le paquet à installer** ;
- `SHA256SUMS.txt` — les empreintes pour vérifier les fichiers.

Le dépôt étant privé, le téléchargement se fait dans le navigateur (connecté au dépôt).

Vérification (facultative, conseillée) :

```bash
sha256sum -c SHA256SUMS.txt --ignore-missing
```

## 2. Installer

Dans l'environnement conda qui lance JupyterLab :

```bash
conda install ./jupyterlab_vertica_explorer-X.Y.Z-py_0.conda
```

Les dépendances (`jupyter_server`, `vertica-python`, JupyterLab) viennent des canaux conda déjà configurés. Sur une machine sans accès
à Internet, voir [installation hors ligne](paquet-hors-ligne.md) (procédure à valider, B19).

## 3. Vérifier

```bash
jupyter labextension list        # jupyterlab-vertica-explorer vX.Y.Z  enabled  OK
jupyter server extension list    # jupyterlab_vertica_explorer  enabled  OK
```

Puis **redémarrer JupyterLab** et recharger la page : une icône « base de données » apparaît dans la barre latérale gauche (panneau
« Vertica »).

## Connexion Vertica

L'extension lit les connexions dans le **fichier de connexions au format VerticaPy**, en lecture seule (elle ne le crée ni ne le modifie,
et ne dépend pas du paquet `verticapy`). Un fichier créé avec VerticaPy (`new_connection`) fonctionne tel quel.

**Emplacement** : la variable d'environnement `VERTICAPY_CONNECTION` si elle désigne un fichier existant (hors dossiers système, sans lien
symbolique ni `..`), sinon `~/.vertica/connections.verticapy`.

**Format** : fichier INI, **une section = une connexion** (le nom de la section est celui affiché dans le panneau). Droits conseillés :
`chmod 600` (l'extension signale dans ses journaux un fichier lisible par d'autres).

```ini
[ma_connexion]
host = mon-serveur
port = 5433
database = ma_base
user = mon_utilisateur
password = …
```

Options reconnues (mêmes conversions que VerticaPy) :

| Option | Effet |
|---|---|
| `host` (ou `server`, `servername`), `port`, `database`, `user` (ou `uid`), `password` (ou `pwd`) | connexion de base ; défauts : port `5433`, utilisateur `dbadmin` |
| `ssl`, `autocommit`, `use_prepared_statements`, `connection_load_balance`, `disable_copy_local` | booléens (`true`, `t`, `yes`, `y`) |
| `connection_timeout` | entier (secondes) |
| `kerberosservicename`, `kerberoshostname` | authentification Kerberos (ticket déjà obtenu avec `kinit`, ou obtenu par la boîte « S'authentifier ») |
| `oauth_access_token`, `oauth_config` | OAuth : jeton d'accès valide (l'extension ne le renouvelle pas) |
| `backup_server_node` | liste de nœuds de secours (`['h1:5433', 'h2']`) ou valeurs séparées par des virgules |
| `env = true` | `user` et `password` contiennent alors le **nom de variables d'environnement** (aucun secret dans le fichier) |
| toute autre option | passée telle quelle à `vertica-python` (`tlsmode`…) |

Exemple sans mot de passe dans le fichier :

```ini
[prod]
host = mon-serveur
database = ma_base
env = true
user = VERTICA_USER
password = VERTICA_PASSWORD
```

Après modification du fichier, rouvrir le panneau (ou le bouton ⟳) : le nom apparaît dans le sélecteur.

## Authentification Kerberos et LDAP

Si Vertica **refuse** la connexion, le panneau affiche l'erreur avec un bouton **« S'authentifier… »** (une requête SQL qui échoue de la
même façon ouvre la boîte d'elle-même, puis reprend). La boîte demande le login (proposé depuis `kerberos_user_name`, sinon le dernier
saisi) et le mot de passe, qui **n'est jamais conservé**. Elle avertit, sans bloquer, si la connexion n'est pas chiffrée.

Ensuite, l'extension demande à Vertica ce qu'il exige (sans envoyer le mot de passe), puis essaie **Kerberos** et/ou **LDAP**, **un seul
essai par méthode** : schéma dans la [synthèse](synthese.md#3-se-connecter).

Prérequis Kerberos : fichier `krb5.conf` lisible (`/etc/krb5.conf`, ou `KRB5_CONFIG`), module Python `kerberos` (dans
`environment.yml` ; non déclaré par le paquet, à installer dans l'environnement), commandes `kinit` et `klist`. Sans eux, seul le mot de passe (LDAP) est essayé.
Le domaine vient de `KERBEROS_DEFAULT_REALM`, sinon du `default_realm` de `krb5.conf` ; un login contenant `@` est pris tel quel.

Diagnostic, sans mot de passe : `python tools/diagnose_auth.py CONNEXION [LOGIN]`. Les variables sont dans le tableau « Réglages ».

## Utilisation

Sélectionner une connexion dans le panneau (la ligne d'état dessous indique si le catalogue est chargé), puis :

- parcourir schémas → tables et vues → colonnes (chargement à la demande, pagination, recherche) ;
- **clic droit** sur un nœud : les actions sont groupées par thème : *Copier* (le nom, le nom avec schéma) ; *Insérer et générer*
  (insérer le nom, générer un `SELECT`) ; *Explorer* (prévisualiser, statistiques, requête SQL) ; *Filtrer* (limiter le filtre à un
  schéma) ; *Catalogue* (actualiser ce schéma, sur un schéma) ;
- le **double-clic** ouvre l'aperçu d'une table ou d'une vue, et insère le nom pour un schéma ou une colonne (réglage
  `doubleClickAction`) ;
- ces actions sont aussi dans la palette de commandes (catégorie « Vertica »).

**Où va l'insertion ?** Dans le **notebook ou la fenêtre SQL actifs**, et nulle part ailleurs (P-14). Les **noms** (schéma, table, colonnes)
sont insérés **au curseur** ; le **`SELECT` généré** va dans une **nouvelle cellule de code sous la cellule active** d'un notebook, ou au
curseur d'une fenêtre SQL. La notification dit où. Si la fenêtre active n'est ni un notebook ni une fenêtre SQL (aperçu, fichier texte,
lanceur), le texte est **copié** dans le presse-papiers (Ctrl+V pour coller) et un message l'explique.

**Catalogue et actualisation.** Le catalogue est gardé **24 heures** en mémoire du serveur. **⟳** le relit en entier ; **« Actualiser ce
schéma »** (clic droit sur un schéma) ne relit que ce schéma. Un objet créé dans Vertica n'apparaît qu'après une actualisation. Détail :
[le cache du catalogue](cache-catalogue.md).

## Réglages

*Paramètres → Paramètres avancés → Vertica Explorer* : connexion par défaut, masquage des schémas système, taille de page, action du
double-clic, limite et gabarit du `SELECT` généré (`raw` ou un gabarit contenant `{sql}`, par exemple `%%sql\n{sql}`), lignes et plafond
de l'aperçu, timeouts, taille d'échantillon des statistiques, langue. La liste complète, avec les valeurs par défaut :
[architecture](01-architecture.md#paramètres-utilisateur-schemapluginjson).

**Variables d'environnement du serveur Jupyter** (les plafonds sont **appliqués côté serveur** : le navigateur ne peut pas les
dépasser) :

| Variable | Défaut | Rôle |
|---|---|---|
| `VERTICAPY_CONNECTION` | `~/.vertica/connections.verticapy` | chemin du fichier de connexions |
| `VEXP_PREVIEW_MAX_ROWS` | 1000 | lignes maximum d'un aperçu |
| `VEXP_PREVIEW_DEFAULT_ROWS` | 100 | lignes d'un aperçu par défaut |
| `VEXP_QUERY_TIMEOUT_SECONDS` | 1800 (30 min) | timeout par défaut d'une requête de l'utilisateur (aperçu, éditeur SQL) |
| `VEXP_MAX_QUERY_TIMEOUT_SECONDS` | 1800 (30 min) | timeout maximum qu'un client peut demander |
| `VEXP_STATS_SAMPLE_ROWS` | 10000 | échantillon des statistiques |
| `VEXP_STATS_MAX_SAMPLE_ROWS` | 10000000 | plafond de l'échantillon |
| `VEXP_STATS_TIMEOUT_SECONDS` | 120 | timeout par défaut des statistiques |
| `VEXP_SQL_DEFAULT_ROWS` | 1000 | lignes d'un résultat de l'éditeur SQL par défaut |
| `VEXP_SQL_MAX_ROWS` | 10000 | plafond de lignes de l'éditeur SQL |
| `VEXP_SQL_ALLOW_WRITE` | 1 | `0` interdit les requêtes de modification de l'éditeur SQL (lecture seule stricte) |
| `kerberos_user_name` | — | login proposé dans la boîte d'authentification (nom exact, en minuscules) |
| `KERBEROS_DEFAULT_REALM` | `default_realm` de `krb5.conf` | domaine ajouté au login |
| `KRB5_CONFIG` | `/etc/krb5.conf` | chemin de `krb5.conf` |
| `VEXP_AUTH_PROBE_TIMEOUT_SECONDS` | 5 | délai de la sonde d'authentification |
| `VEXP_KINIT_TIMEOUT_SECONDS` | 15 | délai de `kinit` |

## Langue

Réglage `language` : `auto` (défaut, suit la langue de JupyterLab : français si elle commence par `fr`, anglais sinon), `fr` ou `en`.
L'interface, les menus, les aides et les messages d'erreur du serveur suivent ce choix, sans rechargement.

## Fichiers, CSV et historique

Les boutons « Enregistrer » (requête), « CSV » (aperçu, statistiques, résultat SQL) et « Ouvrir » (fichier SQL) lisent et écrivent sur le
**disque du serveur Jupyter**, dans le **répertoire courant de l'explorateur de fichiers** de JupyterLab : rien n'est téléchargé par le
navigateur et un fichier existant n'est jamais écrasé. Les CSV contiennent les **lignes affichées** (UTF-8, virgule, sans BOM).
L'**historique** des 100 dernières requêtes (texte seulement, jamais les résultats) est conservé dans l'espace de travail JupyterLab,
donc dans un fichier du serveur : « Effacer l'historique » le supprime (voir [Q-18](questions-ouvertes.md)).

## Sécurité

- Les sessions sont ouvertes **en lecture seule** ; l'extension n'exécute que des `SELECT` construits côté serveur. **Exception :
  l'éditeur SQL** exécute le SQL saisi ; ses lectures restent en lecture seule, ses modifications exigent une confirmation à chaque
  exécution et passent par une session d'écriture distincte. Pour les interdire complètement : `VEXP_SQL_ALLOW_WRITE=0`. **Ne jamais
  exposer un JupyterLab sans authentification** (jeton ou mot de passe) : toute personne qui l'atteint peut lancer une modification
  après la seule confirmation de l'éditeur ; en environnement de test sans authentification, laisser le port privé ou fixer
  `VEXP_SQL_ALLOW_WRITE=0`.
- Aucun secret n'est renvoyé au navigateur ni écrit dans les journaux.
- Toute requête de données est bornée en lignes et en temps, et annulable.
- **Aucune connexion vers Internet** : le serveur refuse les adresses publiques. Limites : [sécurité réseau](securite-reseau.md).

## Mettre à jour

```bash
conda install ./jupyterlab_vertica_explorer-X.Y.Z-py_0.conda
```

puis redémarrer JupyterLab (le cache du catalogue repart alors à vide).

## Désinstaller

```bash
conda remove jupyterlab_vertica_explorer
```

puis redémarrer JupyterLab.

## En cas de problème

| Symptôme | Piste |
|---|---|
| Pas d'icône Vertica | `jupyter labextension list` ne montre pas l'extension : redémarrer JupyterLab, vérifier qu'on a installé dans **le même environnement** que JupyterLab |
| Message « extension serveur absente » dans la console du navigateur | `jupyter server extension list` : l'extension serveur doit être `enabled` |
| Liste de connexions vide | le fichier de connexions est absent ou vide : voir « Connexion Vertica » (emplacement, section `[nom]`) |
| `AUTH_FAILED` | connexion refusée : cliquer sur « S'authentifier… » ; pour Kerberos, un ticket expiré se renouvelle avec `kinit` ou par la boîte |
| « Connexion vers Internet bloquée » | l'hôte de la connexion a une adresse publique : voir [sécurité réseau](securite-reseau.md) |
| « Connexion occupée : délai d'attente dépassé » | une autre de **vos** requêtes occupe la connexion (le chargement du catalogue a sa propre voie, D-73) : attendre sa fin ou l'annuler |
| Un objet créé dans Vertica n'apparaît pas | le catalogue est en cache : ⟳, ou « Actualiser ce schéma » |
| Aucune suggestion dans l'éditeur SQL | une ligne en explique la cause ; sinon regarder la ligne d'état du catalogue sous la connexion |
| Erreur de compatibilité | JupyterLab doit être en 4.x (≥ 4.2, < 5) |

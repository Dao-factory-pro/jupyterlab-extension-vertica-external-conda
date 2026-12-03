# Vision

## Contexte

Les utilisateurs travaillent dans JupyterLab 4 (mono-utilisateur, RHEL 9, conda) sur **Vertica 26 ou plus**. Leurs connexions Vertica sont déjà définies dans un
fichier au format VerticaPy, avec une authentification d'entreprise (Kerberos, LDAP, OAuth selon les cas). Pour savoir quelles tables
et colonnes existent, ils écrivaient des requêtes sur le catalogue ou sortaient du notebook.

## Objectif

Un panneau latéral JupyterLab qui permet, sans écrire de SQL :

- de parcourir schémas, tables, vues et colonnes, sur un catalogue qui peut compter des dizaines de milliers de colonnes ;
- de récupérer un nom (schéma, table, colonne) et de le placer dans un notebook ;
- de générer un `SELECT` sur une table ;
- de prévisualiser les données et d'obtenir des statistiques de base ;

et, pour qui le souhaite, d'écrire des requêtes SQL dans un éditeur avec auto-complétion, de filtrer et trier le résultat, et de
l'exporter en CSV.

## Utilisateur cible

Analyste ou data scientist, seul sur son JupyterLab, qui connaît Vertica et Python mais ne veut pas mémoriser les noms exacts des
objets.

## Périmètre

| Étape | Lots | Contenu |
|---|---|---|
| MVP | 0 à 6 | arbre des objets, copie et insertion des noms, génération de `SELECT`, prévisualisation |
| Juste après | 7 | statistiques de base |
| Éditeur SQL et confort | 8 à 13 | éditeur, fichiers et historique, filtres et tris, audit UX, auto-complétion |
| Accès | 14 | authentification Kerberos et LDAP |

Le détail de chaque lot est dans [la synthèse](synthese.md) (§ 7) et dans les fiches de `specs/`.

## Non-objectifs

- Éditer des données ou le schéma **dans un tableau** : les modifications passent uniquement par l'éditeur SQL, confirmées une à une
  (et interdites si `VEXP_SQL_ALLOW_WRITE=0`).
- Remplacer un client SQL complet : une exécution lance **une seule requête**, il n'y a pas de transactions manuelles.
- **Conserver** les identifiants : le fichier de connexions existe déjà ; le mot de passe saisi dans la boîte d'authentification n'est
  jamais gardé.
- Glisser-déposer vers une cellule (insertion par clic uniquement).
- Multi-utilisateur, rôles, audit.
- Tout accès à Internet.

## Critères de succès

- Un utilisateur trouve une table par son nom et obtient un `SELECT` dans son notebook en moins de 10 secondes.
- Aucune action de l'extension ne modifie des données **sans confirmation explicite** (garantie testée).
- Aucune action de l'extension ne peut laisser une requête tourner sans limite de temps ni de lignes.
- L'arbre reste utilisable avec un schéma de plusieurs milliers de tables, et le catalogue d'environ 100 000 colonnes est servi depuis un
  cache ([cache du catalogue](cache-catalogue.md)).
- Aucune connexion de l'extension vers Internet ([sécurité réseau](securite-reseau.md)).

Voir aussi : [synthèse](synthese.md) · [architecture](01-architecture.md).

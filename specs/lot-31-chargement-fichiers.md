# Lot 31 — Charger un fichier local dans Vertica

- **Statut** : livré (rétabli par D-137) ; à valider (B67)
- **MVP** : non
- **Dépend de** : lot 1 (exécution bornée et annulable), lot 8 (écriture confirmée), lot 9 (sélecteur de fichiers), lot 25 (schémas en écriture)
- **Règles transverses applicables** : RT-02 (exception documentée D-126), RT-03, RT-05, RT-07
- **Origine** : demande de l'utilisateur (« charger des fichiers locaux au Jupyter dans Vertica », import de masse sans tout faire exploser). Décision D-126.

## Objectif

Charger un fichier CSV (compressé ou non), situé sur le disque du serveur Jupyter, dans une table Vertica nouvelle ou existante, par **un seul COPY
en flux** (pas d'insertions ligne à ligne), avec un aperçu, des types proposés et corrigeables, des limites de taille et de rejets, et la confirmation
exigée de toute écriture. VerticaPy n'est ni appelé ni requis ; l'extension s'en inspire (options de `COPY`).

## Exigences

- **EXG-L31-01** — Entrée **uniquement** par le menu « ⋯ » du panneau : « Charger un fichier CSV… » (plus de commande dans le menu contextuel ni la palette). Le sélecteur de fichiers de JupyterLab ne propose que les CSV (`csv`, `tsv`, `txt`, `psv`, compressés `gz`, `bz2`, `zst` ou non), puis la boîte propose la **liste des schémas où l'on peut écrire** — les schémas **épinglés d'abord**, puis les autres — et le **nom de la table** (suggéré d'après le fichier ; table nouvelle ou existante). Entrée grisée sans connexion ou sans schéma en écriture (D-137). Le serveur lit le fichier sur son disque ; le chemin est relatif à la racine de Jupyter : un chemin hors de la racine (y compris par lien symbolique) ou masqué est refusé. Le Parquet n'est pas pris en charge (E-08).
- **EXG-L31-02** — Formats : CSV, CSV compressé `gz`, `bz2` ou `zst`. **Pas de Parquet** : sans bibliothèque (pyarrow, DuckDB…) ni aperçu ni types possibles ; un `.parquet` est refusé.
- **EXG-L31-03** — Taille : un fichier de plus de `VEXP_LOAD_MAX_BYTES` (100 Mo par défaut, annoncé par `/health`) est refusé, avant toute lecture
  ou requête.
- **EXG-L31-04** — Analyse (`POST /load/analyze`) : séparateur (`,` `;` tabulation `|` `:`, deviné ou imposé), guillemet, présence d'un en-tête (devinée ou imposée),
  UTF-8 exigé, BOM signalé, fin de ligne CRLF reconnue, 20 premières lignes, avertissements (lignes de largeur inégale, échantillon partiel, colonne vide).
  **Types proposés** sur l'échantillon (20 000 lignes, 8 Mo au plus) : BOOLEAN, INTEGER, NUMERIC(p,s) avec marge, DATE, TIMESTAMP, TIMESTAMPTZ, sinon
  VARCHAR(n) (n = le double de la plus longue valeur, 80 au moins, 65 000 au plus) ; au moindre doute, VARCHAR (rien n'est perdu). Les noms de colonnes sont
  nettoyés (vides, doublons).
- **EXG-L31-05** — Chargement (`POST /load`) : un **seul** `COPY schéma.table (colonnes) FROM STDIN [GZIP|BZIP] DELIMITER … [RECORD TERMINATOR …] ENCLOSED BY …
  NO ESCAPE NULL … SKIP 1 REJECTMAX n`, le fichier étant lu par blocs (jamais entièrement en mémoire). `NO ESCAPE` : l'antislash n'est pas un échappement (CSV).
  `REJECTMAX` vaut 100 par défaut (0 = `ABORT ON ERROR`, au plus 100 000) : au-delà, le chargement échoue et tout est annulé. En création, `CREATE TABLE`
  précède le COPY ; si le COPY échoue, la transaction est annulée et la table qui vient d'être créée est supprimée. Le résultat donne lignes chargées et rejetées.
- **EXG-L31-06** — Sécurité : le SQL est construit **par le serveur** (jamais reçu du navigateur) ; identifiants cités, types et options sur liste blanche, littéraux
  échappés ; `confirmWrite` obligatoire (`CONFIRMATION_REQUIRED` sinon) ; refusé si `VEXP_SQL_ALLOW_WRITE=0` ; session d'écriture distincte ; une exécution à la fois par
  connexion ; annulable et soumis au délai. Un `dryRun` rend le SQL (création et COPY) sans rien exécuter ni demander de confirmation.
- **EXG-L31-07** — Boîte de dialogue : fichier choisi, options (séparateur, en-tête, valeur NULL, rejets maximum), aperçu, types modifiables, table nouvelle
  (nom) ou existante (colonnes appariées par position), SQL affiché avant exécution, confirmation explicite, résumé (chargées, rejetées), arbre actualisé.

## Critères d'acceptation

- **CA-L31-01** — Les extensions reconnues, la taille maximale et le refus d'un chemin hors racine, masqué ou inconnu (EXG-L31-01, 02, 03).
- **CA-L31-02** — L'analyse devine séparateur, en-tête, BOM, CRLF, lit gz, bz2 et zst, refuse le non UTF-8 et signale les lignes inégales (EXG-L31-04).
- **CA-L31-03** — L'inférence de types, y compris les replis sur VARCHAR (zéros de tête, dates ambiguës, colonnes mélangées, nombres trop larges) (EXG-L31-04).
- **CA-L31-04** — Le SQL construit : `CREATE TABLE`, COPY avec compression, tabulation, CRLF, `NO ESCAPE`, `REJECTMAX`/`ABORT ON ERROR` (EXG-L31-05).
- **CA-L31-05** — Refus : type hors liste blanche (injection), confirmation absente, écriture désactivée, fichier Parquet, options invalides (EXG-L31-06).
- **CA-L31-06** — L'exécuteur lit le fichier en flux, valide, rend chargées et rejetées ; un échec annule et supprime la table créée (EXG-L31-05).
- **CA-L31-07** — Les routes `POST /load/analyze` et `POST /load` : `dryRun`, confirmation requise, chemin hors racine refusé (EXG-L31-01, 06).
- **CA-L31-08** — Côté interface : formulaire (validation du nom de table, appariement des colonnes), libellés FR/EN, entrée du menu réservée aux schémas en écriture (EXG-L31-07).

## Définition de terminé

`make check` vert ; B67 à valider à la main sur un vrai Vertica (COPY en flux, guillemets doublés, CRLF).

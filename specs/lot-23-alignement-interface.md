# Lot 23 — Alignement de l'interface avec l'extension SMB

- **Statut** : livré ; à valider (B51)
- **MVP** : non
- **Dépend de** : lot 22 (alignement Kerberos)
- **Règles transverses applicables** : RT-12 ; **aucun secret**
- **Origine** : comparaison du visuel et de la navigation des deux extensions, points validés par l'utilisateur. Voir [`docs/kerberos-commun.md`](../docs/kerberos-commun.md) § 7, identique dans `jupyterlab-smb-explorer` (lot 16).

## Objectif

Les deux panneaux se ressemblent. Côté Vertica, l'état du ticket sous la connexion, le bouton « Se connecter » et le menu « ⋯ » existent déjà ;
il reste à rendre les préférences bilingues, comme celles de l'extension SMB (qui s'appelle maintenant « NAS »).

## Périmètre

### Inclus
- Description des préférences en français et en anglais (le titre « Vertica Explorer » est déjà neutre).
- Interface commune décrite dans le document commun (§ 7).

### Exclus
- L'arbre, la recherche, les onglets SQL, aperçu et statistiques : propres à Vertica.

## Exigences

- **EXG-L23-01** — Le schéma de préférences a un titre et une description bilingues (« français / English »).

## Critères d'acceptation

- **CA-L23-01** — La description du schéma de préférences contient les deux langues et le titre est « Vertica Explorer » (pytest).
- **CA-L23-02** — Le document commun décrit l'interface commune (§ 7) (pytest).

## Tests attendus

| CA | Niveau | Réel |
|---|---|---|
| CA-L23-01, 02 | pytest | non |
| Préférences dans JupyterLab | manuel (`docs/A-TESTER.md`, B51) | **oui** |

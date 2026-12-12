# Lot 24 — Boîte de connexion simple, sans consigne de terminal

- **Statut** : livré ; à valider (B52)
- **MVP** : non
- **Dépend de** : lot 14 (authentification Kerberos et LDAP), lot 22 (état du ticket), lot 23 (préférences bilingues)
- **Règles transverses applicables** : RT-03, RT-12 ; **aucun secret** conservé, journalisé ni renvoyé
- **Origine** : retour de l'utilisateur après la v0.7.9 : la boîte de connexion était trop complexe pour ce qu'elle fait (ligne de ticket,
  mode d'authentification, consigne sur le secret, emphase), alors que la boîte de l'extension NAS suffit. Décision D-117.

## Objectif

La boîte ne demande que ce qui est nécessaire : un identifiant, un mot de passe, « Se connecter » et « Annuler ». Sans ticket Kerberos,
le bandeau dit « Aucun ticket Kerberos valide. » à côté du bouton « Se connecter » : l'utilisateur n'a jamais à passer par un terminal.

## Périmètre

### Inclus
- Boîte réduite à l'identifiant (pré-rempli si connu), au mot de passe, à « Se connecter » et « Annuler ».
- Avertissement de connexion non chiffrée conservé (sécurité).
- Retrait de la ligne d'état du ticket dans la boîte, du mode d'authentification (Kerberos ou LDAP) et de la consigne « Le mot de passe n'est jamais conservé ».
- Retrait de la mise en avant de « Se connecter » quand il n'y a pas de ticket (EXG-L14-11 est remplacée par la présente fiche).

### Exclus
- Le contrôle du login, la sonde, l'ordre des méthodes (Kerberos puis LDAP, D-102) : inchangés.
- La boîte de connexion de l'extension NAS (lot 17 côté NAS).

## Exigences

- **EXG-L24-01** — La boîte d'authentification contient un identifiant, un mot de passe, « Se connecter » et « Annuler », et rien d'autre
  sauf l'avertissement de connexion non chiffrée.
- **EXG-L24-02** — Le bouton « Se connecter » n'est pas mis en avant selon le ticket : la règle d'EXG-L14-11 est remplacée par la présente.
- **EXG-L24-03** — Sans ticket valide, le bandeau affiche « Aucun ticket Kerberos valide. » et le bouton « Se connecter » ; aucune consigne ne
  renvoie au terminal (docs/kerberos-commun.md, § 5).

## Critères d'acceptation

- **CA-L24-01** — Les libellés de la boîte sont ceux de la version simple, en français et en anglais, sans les libellés retirés (jest).
- **CA-L24-02** — La boîte ne montre ni ligne de ticket ni méthode ; elle contient les deux champs et les deux boutons (Galata, API simulée).
- **CA-L24-03** — Le document commun ne contient aucune consigne de terminal pour l'absence de ticket (pytest).

## Tests attendus

| CA | Niveau | Réel |
|---|---|---|
| CA-L24-01 | jest | non |
| CA-L24-02 | e2e Galata (API simulée) | non |
| CA-L24-03 | pytest | non |
| Boîte de connexion sur votre Vertica | manuel (`docs/A-TESTER.md`, B52) | **oui** |

## Définition de terminé

Voir `AGENTS.md`, section « Livrable d'un lot ».

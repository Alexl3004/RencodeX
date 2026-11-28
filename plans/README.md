# Plans d'animation

Plans issus de l'audit `improve-animations` (étape 3 de l'audit design, 2026-11-23, commit e4bc768 + diff non commité des
étapes 0 à 2). Chaque plan est autonome : il contient les fichiers, les extraits actuels, les valeurs cibles et les
vérifications. Il peut être exécuté par n'importe quel agent, puis relu.

| # | Titre | Gravité | Statut |
| --- | --- | --- | --- |
| [001](001-progress-fill-commun.md) | Unifier les remplissages de progression (scaleX, token `--dur-progress`, réglage « saut direct ») | MEDIUM | DONE |
| [002](002-css-barre-laterale-morte.md) | Supprimer le CSS mort des barres latérales internes (`aside.sidebar`) | LOW | DONE |

## Ordre recommandé

1. **001** d'abord : c'est le plus utile (performance pendant l'encodage et l'analyse, réglage utilisateur enfin respecté).
2. **002** ensuite : pur nettoyage, sans effet visible.

## Dépendances

- Aucune entre les deux plans : ils touchent `src/app.css` à des endroits différents (001 : tokens `:root` et règle
  `data-m-progress` ; 002 : bloc `aside.sidebar` et règle `data-m-sidebar`). Exécutés l'un après l'autre, les numéros de
  ligne de `src/app.css` cités dans le second peuvent avoir bougé : retrouver les passages par leur texte.

## Hors plans (décisions produit à trancher par le propriétaire)

Réglages de Paramètres › Apparence qui ne pilotent plus rien, car aucun élément ne lit plus leur attribut ou leur variable :
« Onglets » (`data-m-tab`), « Indicateurs pulsants » (`data-m-pulse`), « Animation de la barre latérale »
(`data-m-sidebar`), largeur de barre latérale (`--sidebar-w`) et descriptions de navigation (`hide-nav-desc`). Les retirer
touche aux stores d'apparence : hors périmètre d'un changement visuel.

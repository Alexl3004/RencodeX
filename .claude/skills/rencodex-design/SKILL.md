---
name: rencodex-design
description: Règles de design de RenCodeX (app Tauri + Svelte 5 + Tailwind 4, Windows 11, modes sombre et clair, Mica). À utiliser pour toute modification d'interface : composants Svelte, styles, thèmes, mise en page, espacements, typographie, refonte ou amélioration visuelle d'un écran.
---

# RenCodeX : direction artistique et contraintes

## Intention
Un outil de pro, dense, sobre et natif Windows 11. On veut qu'il ressemble à une app
conçue par un designer produit (Linear, DaVinci Resolve, Paramètres Windows, VS Code),
pas à un template généré. La qualité vient de la hiérarchie, de l'alignement,
du rythme d'espacement et de la retenue, pas des effets.

## Ce qui rend une interface « générée par IA » (à éviter)
- Cartes dans des cartes, tout dans des boîtes arrondies avec bordure.
- Dégradés décoratifs, halos, glassmorphism, ombres sur des éléments non flottants.
- Une icône devant chaque libellé, des badges colorés partout.
- Même espacement et même poids de texte partout (aucune hiérarchie).
- Accent de couleur sur trop d'éléments à la fois.
- Titres + sous-titres explicatifs redondants, textes d'aide qui répètent le libellé.
- Coins très arrondis, gros paddings, beaucoup de vide dans un outil censé être dense.
- Animations gratuites.

## Ce qu'on veut à la place
- Hiérarchie par la typographie (taille, poids, couleur subtext) avant la couleur ou la boîte.
- Séparation par filets fins (1px) et changement de couche, pas par des cartes.
- Alignement strict : colonnes, baselines, marges sur la grille de 4px.
- L'accent est rare : une action principale, une sélection, un focus. Le reste est neutre.
- Densité : un utilisateur qui gère des dizaines de fichiers doit voir beaucoup d'information sans défiler.
- États complets et soignés : survol, focus clavier, sélection, désactivé, vide, erreur, chargement.

## Le design system existant (à respecter et étendre, pas à contourner)
Tout est défini dans `src/app.css` (`@theme static` + `:root`). Lis-le avant de modifier.

**Couleurs (tokens)** : 4 couches de surface qui se superposent
`--color-layer-0` contenu (liste, inspecteur) · `layer-1` barres, en-têtes ·
`layer-2` groupes, cartes · `layer-3` menus, popovers, modales.
Texte : `--color-text`, `--color-subtext`, `--color-subtext2`. Bordures : `--color-border`, `--color-border2`,
`--color-control-stroke`. Sémantique : `--color-accent`, `--color-danger`, `--color-success`, `--color-warning`.
Accent, deux rôles :
- `--color-accent` : accent LISIBLE (texte, focus, liens, traits fins), ≥ 4,5:1 sur les couches.
- `--color-accent-fill` : accent de SURFACE (bouton principal, barres de progression, interrupteurs, cases cochées,
  graphiques, teintes de ligne). `--color-on-accent` est calculé pour se lire dessus.
- `--color-track` : remplissage neutre des pistes et cellules vides (barres, heatmap). Ne pas utiliser `layer-3`
  pour ça : en clair, c'est presque blanc.
Identiques en sombre ; en clair, l'accent lisible est assombri et la surface garde la couleur d'origine du thème.
Les anciens noms (`content`, `panel`, `panel2`) sont des alias : ne pas les utiliser dans du code neuf.
⚠️ `theme.svelte.ts` recalcule les couches depuis le fond choisi : ne jamais figer une couleur, toujours passer par les tokens.

**Modes et thèmes** : mode Sombre (défaut), Clair ou Système (`theme.mode`, `theme.lightActive`).
`<html>` porte `data-mode="light|dark"` ; `app.css` y règle les couleurs d'état et l'ombre du mode clair.
10 thèmes intégrés (Minimal Neutral par défaut, Portfolio, Vermillion, Light Green, designbyte, Polaris, VTRON, Chalk, Whim, Cute Spring) + thèmes
personnalisés. Un thème est identifié par son couple SOMBRE (fond + accent) ; sa version claire en est dérivée
(`lightPairFor`). Un changement doit rester correct sur tous les thèmes, dans les deux modes.
Pièges du mode clair : voile ou liseré blanc codé en dur (invisible), libellé posé sur une barre d'accent
(prévoir un liseré `paint-order: stroke` couleur du fond ou une opacité basse), aperçu qui suppose un fond sombre.

**Typographie** : polices système uniquement (`--font-ui`, `--font-display`, `--font-mono`), car la CSP interdit les polices externes.
Échelle : `text-2xs` 11 · `text-caption` 12 · `text-body` 13 · `text-body-lg` 14 · `text-subtitle` 16 (semibold) · `text-display` 20.
Poids : 400 courant, 600 pour les titres seulement (500 sur les boutons).

**Espacements** : `--sp-1..7` (2, 4, 6, 8, 12, 16, 24). Grille de 4.
**Hauteurs de contrôle** : `--ctl-h-sm/md/lg` = 24 / 32 / 40.
**Rayons** : `--r-ctl` 4px (contrôles), `--r-card` 8px (groupes).
**Ombres** : uniquement sur les surfaces flottantes (menus, popovers, modales, tooltips). Jamais sur du contenu posé.
**Focus** : `--sh-focus` (champs, liseré bas) et `--sh-focus-ring` (autres contrôles). Toujours visible au clavier.
**Survol** : voile alpha (`--hover-veil`) ; la bordure ne bouge jamais.
**Tableau / inspecteur** : grammaire commune (`--head-h`, `--head-bg`, `--row-hover`, `--row-selected`, `--sh-row-bar`).
**Mouvement** : multiplier les durées par `var(--motion-scale, 1)` (réglage utilisateur de réduction des animations).
**Fenêtre** : sans cadre, effet Mica (suit le mode : `setTheme` côté Tauri), `--chrome-bg` translucide pour barre de titre/navigation, contenu opaque.
**Accessibilité** : contraste texte ≥ 4,5:1 sur toutes les couches, dans les deux modes ; contrôles ≥ 3:1. Vérifier avec `src/lib/stores/appearance/colorContrast.ts`
(tests : `colorContrast.test.ts`, `lightMode.test.ts`).

## Règles techniques (le garde de style les impose)
- Pas de couleur hex en dur, pas de `style=""` statique de couleur : tokens `var(--color-*)`.
- Pas de valeur arbitraire Tailwind (`w-[14px]`).
- `<Button>` et composants de `src/ui/base/` (Badge, Card, Field, Modal, Segmented, Switch, Tabs, Menu…), jamais de `<button>` brut ni `<select>` natif.
- Pas de `cursor: pointer` (convention Windows : flèche partout, main sur les liens seulement).
- Pas de `svelte-ignore`, pas de `color-mix()` dans les badges.
- Svelte 5 : runes (`$state`, `$derived`, `$props`), snippets, pas de syntaxe Svelte 4.
- Aucune ressource externe (polices, images, CDN) : CSP stricte. Les icônes viennent de `@lucide/svelte`.
- Un changement visuel ne doit pas modifier la logique : seulement markup, classes, CSS, tokens.

## Méthode
1. Lire le(s) composant(s) concerné(s) ET `src/app.css` avant de proposer quoi que ce soit.
2. Proposer un plan court (5 changements max, chacun avec le « pourquoi »). Attendre l'accord.
3. Modifier en priorité les tokens et composants de base (effet global) avant les cas particuliers.
4. Vérifier : `npm run check:style` puis `npm run check:types`, et regarder l'écran en sombre ET en clair
   (Paramètres › Apparence › Mode).
5. Résumer : fichiers touchés, ce qui a changé visuellement, ce qui reste à décider.
Si un changement demande de nouveaux tokens, les ajouter dans `app.css` avec un commentaire, pas en dur dans le composant.

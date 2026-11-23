# 001 — Unifier les remplissages de progression (scaleX, token, réglage « saut direct »)

- **Status**: DONE (2026-11-23, exécuté dans la session d'audit ; ressenti pendant un vrai encodage à confirmer)
- **Commit**: e4bc768 (+ diff non commité des étapes 0 à 2 : `EncodingProgress.svelte` et `SampleTest.svelte` sont déjà en `scaleX` dans l'arbre de travail)
- **Severity**: MEDIUM
- **Category**: Performance (+ Accessibilité / réglage, + Courbes et durées)
- **Estimated scope**: 10 fichiers, petites retouches CSS et une expression par balise

## Problem

Trois défauts sur les mêmes éléments : les remplissages des jauges de progression de l'accueil.

1. **Performance.** Les remplissages animent `width`. Chaque mise à jour de progression déclenche mise en page + peinture,
   plusieurs fois par seconde pendant un encodage, et sur de nombreuses lignes à la fois pendant l'analyse d'un lot.
2. **Réglage ignoré.** Paramètres › Apparence › Animations › « Barres de progression : saut direct » pose
   `html[data-m-progress="instant"]`, mais la règle ne vise que trois classes :

   ```css
   /* src/app.css:883 — actuel */
   html[data-m-progress="instant"] :is(.bar-fill, .prog-bar-fill, .progress-bar) { transition: none !important; }
   ```

   Les remplissages des tuiles, de l'analyse, de la barre du lot, de l'inspecteur, de l'essai, des tâches et l'anneau du
   rail continuent d'animer quand l'utilisateur a demandé le saut direct.
3. **Incohérence de courbes et de durées.** Six réglages pour la même chose, dont trois au-delà du budget de 300 ms :

| Fichier | Classe | Transition actuelle |
| --- | --- | --- |
| `src/ui/fileTable/FileListRow.svelte:681` | `.prog-bar-fill` | `width calc(0.35s * var(--motion-scale, 1)) ease-out` + `min-width: 4px` + `border-radius: inherit` |
| `src/ui/fileTable/FileTile.svelte:306` | `.tile-prog-fill` | `width calc(0.3s * var(--motion-scale, 1)) ease-out` + `border-radius: 2px` |
| `src/ui/fileTable/AnalysisState.svelte:116` | `.analysis-bar-fill` | `width calc(0.2s * var(--motion-scale, 1)) ease-out` + `border-radius: inherit` |
| `src/ui/BatchSegments.svelte:86` | `.fill` | `width calc(0.3s * var(--motion-scale, 1)) ease` (position absolue `inset: 0 auto 0 0`) |
| `src/ui/inspector/EncodingProgress.svelte:54` | `.fill` | déjà `transform` (scaleX), `0.3s ease-out` |
| `src/ui/inspector/SampleTest.svelte:155` | `.st-fill` | déjà `transform` (scaleX), `0.3s ease-out` |
| `src/ui/TasksPopover.svelte:83` | `.task-fill` | `width calc(0.15s * var(--motion-scale, 1))` (courbe `ease` implicite) + `border-radius: 999px` |
| `src/ui/extraction/ExtractionDrawer.svelte:189` | `.bar-fill` | `width calc(0.12s * var(--motion-scale, 1)) linear` |
| `src/ui/AppRail.svelte:193` | `.rail-ring-fill` (SVG) | `stroke-dasharray calc(400ms * var(--motion-scale, 1)) ease-out` |

Code actuel des balises (valeur liée) :

```svelte
<!-- src/ui/fileTable/FileListRow.svelte:433 -->
<div class="prog-bar-fill" style:width="{pg.percent}%"></div>
<!-- src/ui/fileTable/FileTile.svelte:200 -->
<span class="tile-prog-fill" style:width="{percent}%"></span>
<!-- src/ui/fileTable/AnalysisState.svelte:41 et :58 (deux occurrences identiques) -->
<div class="analysis-bar-fill" style:width="{percent}%"></div>
<!-- src/ui/BatchSegments.svelte:46 -->
<span class="seg seg--track"><span class="fill" style:width="{percent}%"></span></span>
<!-- src/ui/BatchSegments.svelte:50 -->
<span class="seg seg--track" style:flex-grow={s.weight}><span class="fill" style:width="{Math.max(0, Math.min(100, runPercent))}%"></span></span>
<!-- src/ui/TasksPopover.svelte:56 -->
{#if t.percent !== null}<div class="task-fill" class:task-fill--paused={t.paused} style:width="{t.percent}%"></div>{/if}
<!-- src/ui/extraction/ExtractionDrawer.svelte:108 -->
<div class="bar-fill" style:width="{prog.percent}%"></div>
```

## Target

Un utilitaire unique dans `src/app.css`, que chaque remplissage adopte en plus de sa classe propre (qui garde
seulement sa couleur et ses états pause) :

```css
/* target — src/app.css, dans :root, juste après --dur-move */
  --dur-progress: calc(300ms * var(--motion-scale, 1));  /* jauges : avancement continu, courbe linéaire */

/* target — src/app.css, à côté des autres utilitaires de mouvement (après la règle data-m-progress) */
/* Remplissage de jauge : scaleX depuis la gauche (composité, aucune mise en page), durée commune, linéaire (avancement
   continu). La piste (parent) porte le fond, l'arrondi et `overflow: hidden` : c'est elle qui découpe les bouts. */
.progress-fill {
  display: block;
  height: 100%;
  transform-origin: left center;
  transition: transform var(--dur-progress) linear;
}

/* target — remplace la règle actuelle de src/app.css:883 */
html[data-m-progress="instant"] :is(.bar-fill, .prog-bar-fill, .progress-bar, .progress-fill, .rail-ring-fill) { transition: none !important; }
```

Valeur liée en balise : `style:transform="scaleX({p / 100})"` où `p` est la valeur en pourcentage déjà utilisée.

## Repo conventions to follow

- Durées : tokens `--dur-*` dans `:root` de `src/app.css` (vers la ligne 741), toujours multipliés par
  `var(--motion-scale, 1)`. Exemple : `--dur-move: calc(200ms * var(--motion-scale, 1));`.
- Exemplaire déjà converti à imiter : `src/ui/inspector/EncodingProgress.svelte:32` (balise) et `:54` (CSS) — remplissage en
  `scaleX`, `transform-origin: left center`, sans `border-radius` sur le remplissage, piste en `overflow: hidden`.
- Couleurs : uniquement des tokens `var(--color-*)` (garde de style `npm run check:style`).
- Svelte 5 (runes). Ne pas toucher aux stores : seule l'expression de style dans la balise change.

## Steps

1. **`src/app.css`** : ajouter `--dur-progress` dans le bloc `:root` qui définit `--dur-fast/--dur-base/--dur-move`, ajouter
   la classe `.progress-fill`, et remplacer la règle `html[data-m-progress="instant"] …` (ligne 883) par la version du Target.
2. **`src/ui/fileTable/FileListRow.svelte`**
   - Balise (l. 433) : `<div class="prog-bar-fill progress-fill" style:transform="scaleX({Math.max(pg.percent, 4) / 100})"></div>`
     (le plancher de 4 % remplace l'ancien `min-width: 4px` : 4 % de 96 px ≈ 4 px).
   - CSS (l. 678-683) : `.prog-bar-fill { background: var(--color-accent-fill); }` — supprimer `height`, `border-radius`,
     `transition`, `min-width`.
3. **`src/ui/fileTable/FileTile.svelte`**
   - Balise (l. 200) : `<span class="tile-prog-fill progress-fill" style:transform="scaleX({percent / 100})"></span>`
   - CSS (l. 306) : `.tile-prog-fill { background: var(--color-accent-fill); }` (garder la règle pause de la l. 307).
4. **`src/ui/fileTable/AnalysisState.svelte`**
   - Les deux balises (l. 41 et 58) : `<div class="analysis-bar-fill progress-fill" style:transform="scaleX({percent / 100})"></div>`
   - CSS (l. 112-117) : `.analysis-bar-fill { background: var(--color-accent-fill); }`
5. **`src/ui/BatchSegments.svelte`**
   - Balise l. 46 : `<span class="fill progress-fill" style:transform="scaleX({percent / 100})"></span>`
   - Balise l. 50 : `<span class="fill progress-fill" style:transform="scaleX({Math.max(0, Math.min(100, runPercent)) / 100})"></span>`
   - CSS (l. 82-87) : `.fill { position: absolute; inset: 0; background: var(--color-accent-fill); }` — `inset: 0` (pleine
     largeur, c'est le `scaleX` qui réduit), supprimer `transition`. Garder `.segbar--paused .fill` (l. 88).
6. **`src/ui/inspector/EncodingProgress.svelte`**
   - Balise (l. 32) : ajouter la classe → `<span class="fill progress-fill" style:transform=…>` (expression inchangée).
   - CSS (l. 54) : `.fill { background: var(--color-accent-fill); }` (supprimer `display`, `height`, `transform-origin`,
     `transition` et le commentaire devenu inutile, désormais portés par `.progress-fill`).
7. **`src/ui/inspector/SampleTest.svelte`** : même chose qu'à l'étape 6 pour `.st-fill` (balise l. 99, CSS l. 155).
8. **`src/ui/TasksPopover.svelte`**
   - Balise (l. 56) : `<div class="task-fill progress-fill" class:task-fill--paused={t.paused} style:transform="scaleX({t.percent / 100})"></div>`
   - CSS (l. 83) : `:global(.tasks-popover .task-fill) { background: var(--color-accent-fill); }` (la piste `.task-bar` l. 82 a
     déjà `overflow: hidden` et l'arrondi).
9. **`src/ui/extraction/ExtractionDrawer.svelte`**
   - Balise (l. 108) : `<div class="bar-fill progress-fill" style:transform="scaleX({prog.percent / 100})"></div>`
   - CSS (l. 189) : `.bar-fill { background: var(--color-accent-fill); }`
10. **`src/ui/AppRail.svelte`** (anneau SVG, pas de scaleX possible) : l. 193, remplacer
    `transition: stroke-dasharray calc(400ms * var(--motion-scale, 1)) ease-out;` par
    `transition: stroke-dasharray var(--dur-progress) linear;`. La coupure « saut direct » vient de l'étape 1.

## Boundaries

- Ne PAS toucher : `src/ui/modals/FfmpegSetupModal.svelte`, `src/ui/modals/OnboardingModal.svelte`,
  `src/ui/setting/AboutTab.svelte`, `src/ui/setting/bot/BotControlPanel.svelte`, `src/ui/setting/AppearanceMotionGroup.svelte`
  (écrans rares, hors périmètre de l'accueil), ni `src/ui/dashboard/charts/*` (graphiques, pas des jauges),
  ni `BatchTimeline.svelte` / `RenderView.svelte` (leurs remplissages n'ont pas de transition).
- Ne PAS modifier les stores, les valeurs calculées ni les attributs `aria-*` / `role="progressbar"`.
- Ne PAS ajouter de dépendance, ni de couleur en dur, ni de valeur Tailwind arbitraire.
- Si un numéro de ligne ou un extrait ne correspond pas au code trouvé (dérive depuis le commit), S'ARRÊTER et le signaler
  au lieu d'improviser.

## Verification

- **Mécanique** : `npm run check:style` (OK), `npm run check:types` (0 erreur, 0 avertissement), `npm test` (tout passe).
  `grep -rn "transition: width" src/ui/fileTable src/ui/BatchSegments.svelte src/ui/TasksPopover.svelte src/ui/extraction`
  ne renvoie plus rien.
- **Ressenti** (`npm run tauri dev`, mode sombre ET clair) :
  - Lancer l'analyse d'un dossier de plusieurs fichiers : les jauges avancent sans à-coups ; la liste ne saccade pas au
    défilement pendant l'analyse.
  - Lancer un encodage : la jauge de la ligne, celle de la tuile (vue grille), la barre du lot en bas, la jauge de
    l'inspecteur et l'anneau du rail avancent au même rythme. Si l'avancement paraît « courir après » la valeur ou
    marquer des paliers, ajuster seulement `--dur-progress` (garder `linear`) et le noter.
  - Une ligne qui démarre à 0 % montre un petit trait (plancher 4 %), comme avant.
  - Bouts : la piste arrondie découpe le remplissage ; le bord d'avancement est désormais droit (comme l'inspecteur).
  - Paramètres › Apparence › Animations › Barres de progression = « Saut direct » : toutes les jauges ci-dessus sautent
    sans glisser, anneau du rail compris.
  - Pause : les remplissages passent à la couleur d'avertissement comme avant.
  - DevTools › Performance pendant un encodage : plus d'événements « Layout » déclenchés par les jauges.
- **Fini quand** : les 10 fichiers suivent l'étape correspondante, les trois commandes passent, et les vérifications au
  ressenti ci-dessus sont faites dans les deux modes.

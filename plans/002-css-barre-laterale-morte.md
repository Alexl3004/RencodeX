# 002 — Supprimer le CSS mort des barres latérales internes (`aside.sidebar`)

- **Status**: DONE (2026-11-23, exécuté dans la session d'audit)
- **Commit**: e4bc768 (+ diff non commité des étapes 0 à 2 ; les numéros de ligne de `src/app.css` tiennent compte de ce diff)
- **Severity**: LOW
- **Category**: Cohésion et tokens (nettoyage)
- **Estimated scope**: 1 fichier (`src/app.css`), suppression d'environ 60 lignes

## Problem

`src/app.css` stylise encore des « barres latérales internes » (`aside.sidebar`, mode réduit `sidebar--collapsed`) et leur
transition de largeur. Le commentaire dit que seule la console Logs en porte encore une. Ce n'est plus vrai : aucun
composant `.svelte` de `src/` n'utilise les classes `sidebar`, `sidebar--collapsed`, `nav-item`, `sidebar-header`,
`sidebar-footer`, `nav-badge`, `nav-sep`, `footer-actions`, `collapsible-label` ni `sidebar-preview` (vérifié par grep).

Conséquence côté mouvement : le réglage Paramètres › Apparence › Animations › « Animation de la barre latérale »
(`data-m-sidebar`) ne pilote plus rien.

```css
/* src/app.css:628-686 — actuel (extrait du début et de la fin du bloc) */
/* ── Barres latérales internes : mode réduit (icônes seules) ─────────────
   Seule la console Logs en porte encore une (les fenêtres de section n'ont plus de barre latérale).
   …
aside.sidebar { transition: width calc(0.15s * var(--motion-scale, 1)) ease; }
…
aside.sidebar.sidebar--collapsed .footer-actions { flex-direction: column; }

/* src/app.css:768-769 — actuel */
/* Barre latérale : bascule instantanée plutôt que transition de largeur. */
html[data-m-sidebar="instant"] aside.sidebar { transition: none !important; }
```

## Target

Les deux passages ci-dessus sont supprimés. Rien d'autre ne change : aucune règle active n'est retirée, le rendu de
l'application est identique au pixel près.

## Repo conventions to follow

- Même nettoyage que celui déjà fait pour les règles mortes `.tab-page` (supprimées de `src/app.css` à l'étape 2) : on retire
  la règle ET son commentaire, sans laisser de commentaire « supprimé ».

## Steps

1. Avant toute suppression, relancer la vérification :
   `grep -rnE "\b(sidebar|sidebar--collapsed|nav-item|sidebar-header|sidebar-footer|nav-badge|nav-sep|footer-actions|collapsible-label|sidebar-preview)\b" src --include=*.svelte`
   Elle ne doit renvoyer que des lignes de `src/ui/setting/AppearanceMotionGroup.svelte` (vers les l. 160-162) où `sidebar`
   est la propriété du réglage (`m.sidebar`, `setMotion({ sidebar: v })`), pas une classe CSS. Si une vraie classe
   (`class="…sidebar…"`) apparaît ailleurs, S'ARRÊTER et le signaler.
2. Dans `src/app.css`, supprimer tout le bloc qui commence à la ligne
   `/* ── Barres latérales internes : mode réduit (icônes seules) ─────────────` (l. 628) et s'arrête juste AVANT la ligne
   `/* ── Surlignage d'un résultat de recherche (Paramètres / Encodage / Renommage) ──` (l. 687). Garder cette dernière ligne.
3. Dans `src/app.css`, supprimer les deux lignes
   `/* Barre latérale : bascule instantanée plutôt que transition de largeur. */` et
   `html[data-m-sidebar="instant"] aside.sidebar { transition: none !important; }` (l. 768-769 avant l'étape 2 de ce plan ;
   elles remontent d'environ 59 lignes une fois cette étape faite : les retrouver par leur texte), ainsi que la ligne vide qui les suit.

## Boundaries

- Ne PAS toucher aux stores ni aux réglages : `src/lib/stores/appearance/appearance.svelte.ts` (classe `hide-nav-desc`),
  `src/lib/stores/appearance/appearanceModel.ts` (`--sidebar-w`, `--nav-item-h`), `src/lib/stores/appearance/motionModel.ts`
  (`sidebar`) et `src/ui/setting/AppearanceMotionGroup.svelte` restent tels quels. Les réglages devenus sans effet
  (« Animation de la barre latérale », largeur de barre latérale, descriptions de navigation) sont une décision produit
  à remonter au propriétaire, pas à trancher ici.
- Ne PAS supprimer d'autres règles, même voisines.
- Si les extraits ne correspondent pas au code trouvé (dérive), S'ARRÊTER et le signaler.

## Verification

- **Mécanique** : `npm run check:style` (OK), `npm run check:types` (0 erreur), `npm test` (tout passe).
  `grep -n "aside.sidebar\|data-m-sidebar" src/app.css` ne renvoie plus rien.
- **Ressenti** (`npm run tauri dev`) : ouvrir l'accueil, la console Logs, Paramètres et la fenêtre Encodage, en sombre et en
  clair : rien ne change visuellement (aucune mise en page cassée, aucune largeur qui saute).
- **Fini quand** : les deux passages sont supprimés, les commandes passent, et le contrôle visuel ne montre aucune différence.

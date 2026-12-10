# RenCodeX

Encodeur vidéo desktop (H.265 NVENC) pour Windows 10/11.
Stack : Tauri 2 (Rust) + SvelteKit (adapter-static) + Svelte 5 (runes) + Tailwind 4 + Skeleton UI.

## Périmètre
- Le travail de design se fait dans `src/` (surtout `src/app.css`, `src/ui/`, `src/lib/stores/appearance/`).
- Ne modifie PAS `src-tauri/` ni `shared/` sauf demande explicite.
- Ne change jamais la logique métier (stores, encodage, nommage) pour un changement visuel.

## Design : règles impératives
- Pour tout travail d'interface, charge le skill `rencodex-design` (et `frontend-design` en complément).
- Couleurs : uniquement des tokens `var(--color-*)`, jamais d'hexadécimal en dur.
- Pas de valeurs arbitraires Tailwind (`w-[14px]`) : utiliser l'échelle ou un token.
- Pas de `<button>` brut : utiliser `<Button>` (`#components/base`).
- Pas de `<select>` natif, pas de `cursor: pointer` (sauf `a[href]`), pas de `svelte-ignore`.
- Composants de base dans `src/ui/base/` : réutiliser avant de créer.
- L'app a deux modes, sombre (par défaut) et clair, plus « Système » qui suit Windows. Fenêtre sans cadre avec effet Mica.
  Tout changement visuel doit rester correct dans les deux modes et sur tous les thèmes : vérifie les deux.
- Accent : `--color-accent` pour le texte, le focus et les traits fins ; `--color-accent-fill` pour les surfaces
  (bouton principal, barres, interrupteurs, cases, graphiques) ; `--color-track` pour les pistes vides.
- Polices système uniquement (Segoe UI Variable) : la CSP interdit les polices et ressources externes.

## Commandes
- `npm ci` : installer les dépendances
- `npm run tauri dev` : lancer l'app (le vrai rendu ; `npm run dev` seul n'a pas le backend Rust)
- `npm run check:style` : garde de style (échoue si la dette visuelle augmente)
- `npm run check:types` : svelte-check
- `npm test` : Vitest
- `npm run check:rust` : Clippy (échoue sur tout avertissement Rust)
- `npm run test:all` : tout (style, types, Clippy, Vitest, cargo test)

## Avant de déclarer une tâche terminée
1. `npm run check:style` et `npm run check:types` passent.
2. Liste les fichiers modifiés et le pourquoi de chaque changement.
3. Ne fais PAS de commit : je le fais moi-même après validation visuelle.

## Façon de travailler
- Un écran / une zone à la fois. Pour toute demande de design, propose d'abord un plan court et attends mon accord.
- Si une règle ci-dessus empêche ce que je demande, dis-le plutôt que de la contourner.

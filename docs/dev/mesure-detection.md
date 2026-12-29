# Mesure de la détection distante — lot réel

Date : ____
Version : 1.5.1+phase2
Viewport / DPI : ____

> **Mode d'emploi** (à supprimer une fois le rapport rempli)
>
> 1. Paramètres › Détection : activer la détection, enregistrer la clé TMDB, puis **Recherches gardées › Tout vider** (mesure à froid).
> 2. Déposer le lot de test (~40 fichiers) et attendre la fin des analyses puis des recherches.
> 3. Paramètres › Détection › Requêtes › **Copier le rapport de détection** : coller le tableau ci-dessous, à la place de la ligne « (à remplir) ». Fichier, type obtenu, source et confiance sont déjà remplis ; aucun chemin n'est copié.
> 4. Renseigner **Type attendu** avec l'un des cinq libellés exacts : `Film`, `Série`, `Animé`, `Film d'animation`, `Série d'animation`. Un film d'animation japonais (Ghibli, One Piece Red…) s'attend à **Film d'animation** ; **Animé** est réservé aux épisodes d'animés japonais. La catégorie libre (anime VF, anime VO, Disney, Pixar, drama JP, film live, série live…) se note dans **Notes**.
> 5. Laisser **Correct ?** vide (déduit : attendu = obtenu) ou y écrire `oui` / `non` pour forcer le verdict.
> 6. `npm run measure:score -- docs/dev/mesure-detection.md` calcule le bloc « Score global » et la recommandation ; le recopier ci-dessous.
> 7. Relancer le même lot (cache chaud), puis **réseau coupé** : le type doit revenir à l'heuristique (marqueur `?`) ; noter les écarts dans Notes.
>
> Ne pas reprendre les lignes « Score global » du script comme verdict final sans relire Notes.

> **Résultat de référence** — Mesure du 25 octobre 2026 : 41/41 = 100 %, AniList non nécessaire.
> Jeu : 41 fichiers réels (films et séries d'animation japonais, film d'animation US, films live). Base exacte 15, base proche 4, ambiguë 3, aucun résultat 19 ; les 3 + 19 derniers sont tranchés par l'heuristique.

## Jeu de test (40 fichiers)

| Fichier | Type attendu | Type obtenu | Source | Confiance | Correct ? |
|---|---|---|---|---|---|
| (à remplir) | anime VF, anime VO, Disney, Pixar, drama JP, film live, série live, etc. | | | | |

Exemples types (à titre d'illustration ; en liste pour ne pas être comptés par le script de score). Format : fichier → attendu / obtenu (source, confiance) :

- `Le Voyage de Chihiro (2001).mkv` (Ghibli, VO jpn) → Film d'animation / Film d'animation (base, exacte) : correct
- `Toy Story (1995).mkv` (Pixar, US) → Film d'animation / Film d'animation (base, exacte) : correct
- `Bluey - 12.mkv` (série australienne) → Série d'animation / Série d'animation (base, exacte) : correct
- `Oppenheimer (2023).mkv` (film live) → Film / Film (base, exacte) : correct

Rappel : hors ligne, `Bluey - 12` retombe sur **Animé** (heuristique) — c'est attendu et marqué `?`.

## Score global

- Fichiers corrects : __ / __
- Taux de bonne détection : __ %
- Faux positifs « Animé » : __
- Faux négatifs « Animé » : __
- Faux positifs « Animation » : __
- Faux négatifs « Animation » : __
- Indécis (confidence ambiguous) : __
- Unreachable : __

## Décision AniList

Seuils : **≥ 90 %** → pas d'AniList ; **80-90 %** → évaluer ; **< 80 %** → AniList.
Réévaluation de la décision actuelle (NON) : plus de 5 faux négatifs sur un nouveau lot de 50 fichiers ou plus.

- [ ] Taux ≥ 90 % → pas de 2ᵉ base nécessaire
- [ ] Taux 80-90 % → évaluer AniList sur les cas mal résolus
- [ ] Taux < 80 % → AniList nécessaire

## Notes

(cas intéressants, patterns d'erreur, romaji, titres alternatifs, cas ambigus)

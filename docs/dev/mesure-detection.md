# Mesure de la détection distante — lot réel

Date : ____
Version : 1.5.1+phase2
Viewport / DPI : ____

> **Mode d'emploi** (à supprimer une fois le rapport rempli)
>
> 1. Paramètres › Détection : activer la détection, enregistrer la clé TMDB, **Vider le cache** (mesure à froid).
> 2. Déposer le lot de test (~40 fichiers) et attendre la fin des analyses puis des recherches.
> 3. Paramètres › Détection › Mesure › **Copier le rapport** : coller le tableau ci-dessous, à la place de la ligne « (à remplir) ». Fichier, type obtenu, source et confiance sont déjà remplis ; aucun chemin n'est copié.
> 4. Renseigner **Type attendu** avec l'un des cinq libellés exacts : `Film`, `Série`, `Animé`, `Film d'animation`, `Série d'animation`. Un film d'animation japonais (Ghibli, One Piece Red…) s'attend à **Film d'animation** ; **Animé** est réservé aux épisodes d'animés japonais. La catégorie libre (anime VF, anime VO, Disney, Pixar, drama JP, film live, série live…) se note dans **Notes**.
> 5. Laisser **Correct ?** vide (déduit : attendu = obtenu) ou y écrire `oui` / `non` pour forcer le verdict.
> 6. `npm run measure:score -- docs/dev/mesure-detection.md` calcule le bloc « Score global » et la recommandation ; le recopier ci-dessous.
> 7. Relancer le même lot (cache chaud), puis **réseau coupé** : le type doit revenir à l'heuristique (marqueur `?`) ; noter les écarts dans Notes.
>
> Ne pas reprendre les lignes « Score global » du script comme verdict final sans relire Notes.

## Jeu de test (40 fichiers)

| Fichier | Type attendu | Type obtenu | Source | Confiance | Correct ? |
|---|---|---|---|---|---|
| (à remplir) | anime VF, anime VO, Disney, Pixar, drama JP, film live, série live, etc. | | | | |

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

- [ ] Taux ≥ 90 % → pas de 2ᵉ base nécessaire
- [ ] Taux 80-90 % → évaluer AniList sur les cas mal résolus
- [ ] Taux < 80 % → AniList nécessaire

## Notes

(cas intéressants, patterns d'erreur, romaji, titres alternatifs, cas ambigus)

// ficheContext.ts — dit aux composants de l'inspecteur qu'ils sont montrés dans la fiche détaillée.
// La fiche ne défile pas : ses onglets sont sur deux colonnes (`Sides`), feuilletées au besoin (`PagedBox`), et les
// contenus longs (`DetailsFold`, commande FFmpeg) s'ouvrent dans une petite fenêtre. L'inspecteur, lui, ne change pas.

import { getContext, setContext } from "svelte";

const KEY = Symbol("fiche");

export const setInFiche = (): void => { setContext(KEY, true); };
export const inFiche = (): boolean => getContext<boolean | undefined>(KEY) ?? false;

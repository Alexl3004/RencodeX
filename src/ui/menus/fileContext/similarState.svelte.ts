// « Appliquer ces corrections aux fichiers de même structure » : recopie les corrections du fichier
// cliqué (pistes, langues UND, ordre / titres / drapeaux, type de contenu) sur les autres fichiers
// de la liste qui ont exactement les mêmes pistes audio / sous-titres — typiquement une saison.
//
// L'entrée du menu n'applique plus rien directement : elle ouvre l'aperçu (SimilarApplyModal) où l'on
// voit les fichiers concernés, ceux qui sont ignorés (et pourquoi), et où l'on confirme.
import { encoder } from "$lib/stores/encoder.svelte";
import { correctionLabels, hasCorrections } from "$lib/stores/files/sameStructure";
import type { BatchTargets } from "./batchTargets.svelte";
import type { CtxMenuState } from "./contextHelpers";

export function createSimilarState(getMenu: () => CtxMenuState | null, batch: BatchTargets) {
  /** Corrections propres au fichier cliqué. */
  const corrections = $derived.by(() => {
    const menu = getMenu();
    return menu ? encoder.correctionsOf(menu.file.path) : {};
  });
  const labels = $derived(correctionLabels(corrections));

  /**
   * Option visible : seulement si le fichier a été corrigé, et pas en sélection multiple (les
   * corrections de pistes y sont déjà appliquées à toute la sélection ; la source serait ambiguë).
   */
  const visible = $derived(!batch.isBatchMode && hasCorrections(corrections));

  /** Fichiers qui seraient modifiés. */
  const similar = $derived.by(() => {
    const menu = getMenu();
    return visible && menu ? encoder.similarFiles(menu.file.path) : [];
  });

  const canApply = $derived(!encoder.encoding && similar.length > 0);

  const title = $derived.by(() => {
    if (encoder.encoding) return "Indisponible pendant un encodage";
    if (similar.length === 0) {
      return "Aucun autre fichier prêt n'a exactement les mêmes pistes audio / sous-titres";
    }
    const n = similar.length;
    return [
      `Ouvre un aperçu des ${n} fichier${n > 1 ? "s" : ""} de même structure (mêmes pistes, codecs et langues) :`,
      ...labels.map((l) => `• ${l}`),
      "Rien n'est modifié avant votre confirmation.",
    ].join("\n");
  });

  /** Ferme le menu et ouvre l'aperçu pour le fichier cliqué. */
  function open(onclose: () => void, onsimilar: (file: CtxMenuState["file"], x: number, y: number) => void) {
    const menu = getMenu();
    if (!menu || !canApply) return;
    const { file, x, y } = menu;
    onclose();
    onsimilar(file, x, y);
  }

  return {
    get visible() { return visible; },
    get count() { return similar.length; },
    get canApply() { return canApply; },
    get title() { return title; },
    open,
  };
}
export type SimilarState = ReturnType<typeof createSimilarState>;

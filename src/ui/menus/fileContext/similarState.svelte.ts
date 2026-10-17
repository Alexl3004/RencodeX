// « Appliquer ces corrections aux fichiers de même structure » : recopie les corrections du fichier
// cliqué (pistes, langues UND, ordre / titres / drapeaux, type de contenu) sur les autres fichiers
// de la liste qui ont exactement les mêmes pistes audio / sous-titres — typiquement une saison.
import { encoder } from "$lib/stores/encoder.svelte";
import { toasts } from "$lib/stores/app/toasts.svelte";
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
      `Recopie sur ${n} fichier${n > 1 ? "s" : ""} de même structure (mêmes pistes, codecs et langues) :`,
      ...labels.map((l) => `• ${l}`),
      "Ces réglages remplacent ceux déjà définis sur ces fichiers.",
    ].join("\n");
  });

  function apply(onclose: () => void) {
    const menu = getMenu();
    if (!menu || !canApply) return;
    const { targets, labels: done, presetChanged } = encoder.applyCorrectionsToSimilar(menu.file.path);
    onclose();
    if (targets === 0) {
      toasts.warn("Aucun fichier de même structure à modifier");
      return;
    }
    const plural = targets > 1 ? "s" : "";
    encoder.log(
      `Corrections de « ${menu.file.filename} » appliquées à ${targets} fichier${plural} de même structure`,
      "success",
    );
    for (const l of done) encoder.log(`  ${l}`, "info");
    if (presetChanged > 0) {
      encoder.log(
        `  Règles automatiques rejouées : préréglage mis à jour sur ${presetChanged} fichier${presetChanged > 1 ? "s" : ""}`,
        "info",
      );
    }
    toasts.success(`Corrections appliquées à ${targets} fichier${plural}`);
  }

  return {
    get visible() { return visible; },
    get count() { return similar.length; },
    get canApply() { return canApply; },
    get title() { return title; },
    apply,
  };
}
export type SimilarState = ReturnType<typeof createSimilarState>;

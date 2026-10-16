// Type de contenu (film / série / animé) et animation : correction de la détection automatique.
import { encoder } from "$lib/stores/encoder.svelte";
import type { MediaKind } from "$lib/stores/types";
import { detectContentKind, detectContentKindAuto, detectAnimationAuto } from "$lib/stores/files/mediaKind";
import { MEDIA_KIND_LABELS } from "$lib/stores/encoding/defaultAudio";
import type { BatchTargets } from "./batchTargets.svelte";
import type { CtxMenuState } from "./contextHelpers";

export function createKindState(getMenu: () => CtxMenuState | null, batch: BatchTargets) {
  /** Fichiers dont le type peut être corrigé (analysés, ni en file ni encodés). */
  const kindEligible = $derived(batch.targets.filter((f) => encoder.canSetContentKind(f)));
  const canChooseKind = $derived(!encoder.encoding && kindEligible.length > 0);

  /** Type effectif commun aux fichiers visés, ou undefined (= mixte). */
  const sharedKind = $derived.by<MediaKind | undefined>(() => {
    const kinds = new Set(kindEligible.map((f) => detectContentKind(f)));
    return kinds.size === 1 ? [...kinds][0] : undefined;
  });
  /** Aucun fichier visé n'a de correction manuelle (= tout est en détection automatique). */
  const allAutoKind = $derived(kindEligible.every((f) => !f.content_kind_override));
  /** Type forcé commun à tous les fichiers visés, ou null. */
  const sharedForcedKind = $derived.by<MediaKind | null>(() => {
    if (kindEligible.length === 0) return null;
    const first = kindEligible[0].content_kind_override ?? null;
    return first && kindEligible.every((f) => f.content_kind_override === first) ? first : null;
  });
  const currentKindText = $derived(sharedKind ? MEDIA_KIND_LABELS[sharedKind] : "Mixte");
  /** Détection automatique du fichier cliqué (affichée sur la ligne « Détection automatique »). */
  const autoKindText = $derived(
    !batch.isBatchMode && getMenu() && kindEligible.length === 1
      ? MEDIA_KIND_LABELS[detectContentKindAuto(kindEligible[0])]
      : "",
  );

  /** Animation (hors animé japonais) : même logique que le type, sur les mêmes fichiers. */
  const allAutoAnim = $derived(kindEligible.every((f) => typeof f.animation_override !== "boolean"));
  const sharedForcedAnim = $derived.by<boolean | null>(() => {
    if (kindEligible.length === 0) return null;
    const first = kindEligible[0].animation_override;
    return typeof first === "boolean" && kindEligible.every((f) => f.animation_override === first) ? first : null;
  });
  const autoAnimText = $derived(
    !batch.isBatchMode && getMenu() && kindEligible.length === 1
      ? detectAnimationAuto(kindEligible[0]) ? "Animation" : "Prise de vue réelle"
      : "",
  );

  function chooseAnimation(value: boolean | null, onclose: () => void) {
    if (!getMenu() || !canChooseKind) return;
    const paths = kindEligible.map((f) => f.path);
    const { changed, presetChanged } = encoder.setAnimation(paths, value);
    const n = paths.length;
    const plural = n > 1 ? "s" : "";
    onclose();
    if (changed === 0) {
      encoder.log("Animation : déjà appliqué", "info");
      return;
    }
    encoder.log(
      value === null
        ? `Détection automatique de l'animation rétablie sur ${n} fichier${plural}`
        : `${value ? "Animation" : "Prise de vue réelle"} appliqué à ${n} fichier${plural}`,
      "success",
    );
    if (presetChanged > 0) {
      encoder.log(
        `  Règles automatiques rejouées : préréglage mis à jour sur ${presetChanged} fichier${presetChanged > 1 ? "s" : ""}`,
        "info",
      );
    }
  }

  function chooseKind(kind: MediaKind | null, onclose: () => void) {
    if (!getMenu() || !canChooseKind) return;
    const paths = kindEligible.map((f) => f.path);
    const { changed, presetChanged } = encoder.setContentKind(paths, kind);
    const n = paths.length;
    const plural = n > 1 ? "s" : "";
    onclose();
    if (changed === 0) {
      encoder.log(
        kind
          ? `Type « ${MEDIA_KIND_LABELS[kind]} » déjà appliqué`
          : "Déjà en détection automatique",
        "info",
      );
      return;
    }
    encoder.log(
      kind
        ? `Type de contenu « ${MEDIA_KIND_LABELS[kind]} » appliqué à ${n} fichier${plural}`
        : `Détection automatique du type rétablie sur ${n} fichier${plural}`,
      "success",
    );
    if (presetChanged > 0) {
      encoder.log(
        `  Règles automatiques rejouées : préréglage mis à jour sur ${presetChanged} fichier${presetChanged > 1 ? "s" : ""}`,
        "info",
      );
    }
  }

  return {
    get kindEligible() { return kindEligible; },
    get canChooseKind() { return canChooseKind; },
    get allAutoKind() { return allAutoKind; },
    get sharedForcedKind() { return sharedForcedKind; },
    get currentKindText() { return currentKindText; },
    get autoKindText() { return autoKindText; },
    get allAutoAnim() { return allAutoAnim; },
    get sharedForcedAnim() { return sharedForcedAnim; },
    get autoAnimText() { return autoAnimText; },
    chooseKind,
    chooseAnimation,
  };
}
export type KindState = ReturnType<typeof createKindState>;

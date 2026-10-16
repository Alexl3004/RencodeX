// Préréglage d'encodage par fichier (sous-menu « Préréglage »).
import { encoder } from "$lib/stores/encoder.svelte";
import { presetLabel } from "$lib/stores/encoding/progressView";
import type { BatchTargets } from "./batchTargets.svelte";
import type { CtxMenuState } from "./contextHelpers";

export function createPresetState(getMenu: () => CtxMenuState | null, batch: BatchTargets) {
  const presetEligible = $derived(batch.targets.filter((f) => encoder.canSetFilePreset(f)));
  /** Impossible pendant un encodage (les jobs sont déjà construits) ou si aucun fichier n'est éligible. */
  const canChoosePreset = $derived(!encoder.encoding && presetEligible.length > 0);
  const encodePresets = $derived(encoder.allEncodePresets());
  const globalPresetLabel = $derived(presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Custom");

  /** Préréglage commun aux fichiers visés : id, null (= global) ou undefined (= mixte). */
  const sharedPresetId = $derived.by<string | null | undefined>(() => {
    const ids = new Set(batch.targets.map((f) => f.preset_id ?? null));
    return ids.size === 1 ? [...ids][0] : undefined;
  });

  /** Libellé affiché à droite de l'entrée du menu. */
  const currentPresetText = $derived.by(() => {
    if (sharedPresetId === undefined) return "Mixte";
    if (sharedPresetId === null) return "Global";
    return encodePresets.find((p) => p.id === sharedPresetId)?.label ?? "Global";
  });

  function choose(presetId: string | null, onclose: () => void) {
    if (!getMenu() || !canChoosePreset) return;
    const paths = presetEligible.map((f) => f.path);
    const changed = encoder.setFilePreset(paths, presetId);
    const label = presetId ? (encodePresets.find((p) => p.id === presetId)?.label ?? presetId) : null;
    const n = paths.length;
    const plural = n > 1 ? "s" : "";
    onclose();
    if (changed === 0) {
      encoder.log(
        label ? `Préréglage « ${label} » déjà appliqué` : "Réglages globaux déjà appliqués",
        "info",
      );
      return;
    }
    encoder.log(
      label
        ? `Préréglage « ${label} » appliqué à ${n} fichier${plural}`
        : `Réglages globaux rétablis sur ${n} fichier${plural}`,
      "success",
    );
  }

  return {
    get presetEligible() { return presetEligible; },
    get canChoosePreset() { return canChoosePreset; },
    get encodePresets() { return encodePresets; },
    get globalPresetLabel() { return globalPresetLabel; },
    get sharedPresetId() { return sharedPresetId; },
    get currentPresetText() { return currentPresetText; },
    choose,
  };
}
export type PresetState = ReturnType<typeof createPresetState>;

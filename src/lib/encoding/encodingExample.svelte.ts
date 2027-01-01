// encodingExample.svelte.ts — ce que les pages d'Encodage disent du fichier pris en exemple (#lib/exampleFile) : préréglage reçu,
// pistes audio produites, dossier de rangement. Lecture seule, calculé comme pour le lot. Lire dans un `$derived`.

import { invoke } from "@tauri-apps/api/core";
import { exampleFile } from "#lib/exampleFile.svelte";
import { encoder } from "#lib/stores/encoder.svelte";
import { previewAssignments, type AssignOutcome } from "#lib/stores/encoding/autoPreview";
import { detectProfileKey } from "#lib/stores/encoding/contentProfiles";
import { libraryJobFor } from "#lib/stores/encoding/librarySort";
import type { AppFile, LibraryPreview } from "#lib/stores/types";

class EncodingExample {
  /** D'où vient le préréglage du fichier : à la main, une règle, ou aucune. */
  outcome = $derived.by<AssignOutcome | null>(() => {
    const f = exampleFile.file;
    if (!f) return null;
    return previewAssignments([f], encoder.autoPresetRules, encoder.allEncodePresets(), (x) => detectProfileKey(x as AppFile),
      encoder.assignMode === "rules", encoder.autoFallbackPresetId)[0].outcome;
  });

  /** Nom du préréglage reçu ; `usedId` : préréglage utilisé quand aucun n'est propre au fichier. */
  presetLabel(usedId: string | null = encoder.activePresetId): string {
    const o = this.outcome;
    const id = (o && "presetId" in o ? o.presetId : undefined) ?? usedId;
    return encoder.allEncodePresets().find((p) => p.id === id)?.label ?? "Réglages personnalisés";
  }

  /** « Le fichier choisi reçoit « Qualité », par la règle 2 » ; `null` sans fichier. */
  receivesText(usedId: string | null = encoder.activePresetId): string | null {
    const o = this.outcome;
    if (!o) return null;
    if (exampleFile.file?.encode_settings) return "Le fichier choisi a ses propres réglages";
    const why = o.kind === "rule" ? `par la règle ${o.ruleIndex + 1} d'attribution` : o.kind === "manual" ? "choisi à la main" : encoder.assignMode === "rules" ? "aucune règle ne le prend" : "comme tous les autres";
    return `Le fichier choisi reçoit « ${this.presetLabel(usedId)} », ${why}`;
  }
}
export const encodingExample = new EncodingExample();

/**
 * Où ira le fichier pris en exemple, calculé par Rust comme le rangement réel. À appeler à l'initialisation d'un composant ;
 * une réponse périmée est ignorée.
 */
export function useExampleDestination(): { readonly current: LibraryPreview | null } {
  let preview = $state.raw<LibraryPreview | null>(null);
  let seq = 0;
  $effect(() => {
    const f = exampleFile.file;
    const mine = ++seq;
    if (!f) { preview = null; return; }
    const job = libraryJobFor($state.snapshot(f) as AppFile, $state.snapshot(encoder.librarySort));
    invoke<LibraryPreview>("preview_library_path", { job, fileName: f.output_name || f.filename })
      .then((r) => { if (mine === seq) preview = r; })
      .catch((e) => { if (mine === seq) preview = { status: "kept", reason: String(e) }; });
  });
  return { get current() { return preview; } };
}

// sideActions.ts — ajouter, retirer et régler les sous-titres venus d'un fichier (onglet Pistes, lignes `SubFileRow`), et les
// annoncer après l'ajout de vidéos. Une action vaut pour toutes les vidéos de la ligne et ne fait qu'une entrée d'historique.

import { sideNotice, withSubPatch, type SubFileItem, type SubFileRow } from "#lib/inspector/subtitleFilesModel";
import { inspector } from "#lib/stores/app/inspector.store.svelte";
import { inspectorPanel } from "#lib/stores/app/inspectorPanel.svelte";
import { notice } from "#lib/stores/app/notice.svelte";
import { encoder } from "#lib/stores/encoder.svelte";
import { tracksEditable } from "#lib/stores/encoding/fileEvents";
import { filesStore } from "#lib/stores/files/files.store.svelte";
import type { ExternalSubtitleTrack } from "#lib/stores/types";
import { sideSubs } from "./sideSubs.svelte";

const editable = (i: SubFileItem): boolean => filesStore.files.some((f) => f.path === i.video && tracksEditable(f));

/** Ajoute aux vidéos (ou en retire) les sous-titres de ces lignes. Retiré, un sous-titre trouvé à côté garde ses réglages. */
export function setSubsAdded(rows: readonly SubFileRow[], on: boolean): void {
  const items = rows.flatMap((r) => r.items.map((i) => ({ i, side: r.side }))).filter(({ i }) => i.added !== on && editable(i));
  if (items.length === 0) return;
  encoder.recordHistory(on ? "Sous-titres ajoutés" : "Sous-titres retirés");
  for (const { i, side } of items) {
    if (on) {
      filesStore.addExternalSub(i.video, { ...i.track, default: undefined });
      if (i.track.default) filesStore.updateExternalSub(i.video, i.track.path, { default: true });
    } else {
      if (side) sideSubs.patch(i.video, i.track.path, i.track);
      filesStore.removeExternalSub(i.video, i.track.path);
    }
  }
}

/** Règle la ligne : langue, titre, étoile, drapeau. */
export function patchSubs(row: SubFileRow, patch: Partial<Pick<ExternalSubtitleTrack, "language" | "title" | "default" | "forced">>): void {
  const items = row.items.filter(editable);
  if (items.some((i) => i.added)) encoder.recordHistory("Modification de pistes");
  for (const i of items) {
    if (i.added) filesStore.updateExternalSub(i.video, i.track.path, withSubPatch(i.track, patch));
    else sideSubs.patch(i.video, i.track.path, patch);
  }
}

/** Vidéos qui viennent d'être ajoutées : cherche à côté d'elles et le dit, avec un accès direct à l'onglet Pistes. */
export async function announceSideSubs(paths: readonly string[]): Promise<void> {
  const ready = () => new Set(filesStore.files.filter((f) => f.status === "ready").map((f) => f.path));
  const known = ready();
  const videos = [...new Set(paths)].filter((p) => known.has(p));
  await sideSubs.refresh(videos);
  const served = videos.filter((v) => sideSubs.of(v).length > 0);
  const text = sideNotice(videos.length, served.map((v) => sideSubs.of(v).length));
  if (!text) return;
  notice.show(text, {
    action: {
      label: "Voir",
      run: () => {
        const still = ready();
        const list = served.filter((p) => still.has(p));
        if (list.length === 0) return;
        inspectorPanel.reveal();
        if (list.length === 1) inspector.focusSingle(list[0]);
        else {
          encoder.setEncodeSelectionMode(true);
          encoder.setEncodeSelection(list);
          filesStore.setStateSelection([]);
          inspector.setFocusedPath(list[0]);
        }
        inspector.setActiveTab("pistes");
      },
    },
  });
}

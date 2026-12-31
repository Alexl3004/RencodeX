// sideSubs.svelte.ts — sous-titres trouvés à côté des vidéos (même dossier, `Subs`, `Subtitles`), et leurs réglages avant ajout.
// Le Rust ne fait que lister les fichiers ; rien n'est ajouté sans une case cochée dans l'onglet Pistes. Non enregistré : relu à
// l'ajout d'une vidéo et à l'ouverture de Pistes.

import { invoke } from "@tauri-apps/api/core";
import { KNOWN_VIDEO_EXTENSIONS } from "#lib/fileTable/videoFormats";
import { sideSubOf, withSubPatch, type SideFound, type SideSub } from "#lib/inspector/subtitleFilesModel";
import { appLog } from "#lib/stores/app/appLog";
import type { ExternalSubtitleTrack } from "#lib/stores/types";

const NONE: readonly SideSub[] = [];
let found = $state.raw<Readonly<Record<string, readonly SideSub[]>>>({});

export const sideSubs = {
  of: (video: string): readonly SideSub[] => found[video] ?? NONE,

  /** Relit les dossiers de ces vidéos ; les réglages déjà faits sont gardés. */
  async refresh(videos: readonly string[]): Promise<void> {
    if (videos.length === 0) return;
    try {
      const list = await invoke<{ video: string; subs: SideFound[] }[] | undefined>("find_side_subtitles", { videos, extensions: KNOWN_VIDEO_EXTENSIONS });
      const next = { ...found };
      for (const v of videos) delete next[v];
      for (const { video, subs } of list ?? []) {
        next[video] = subs.map((s) => found[video]?.find((x) => x.path === s.path) ?? sideSubOf(s));
      }
      found = next;
    } catch (e) {
      appLog(`Recherche des sous-titres à côté des vidéos impossible : ${e}`, "warn");
    }
  },

  /** Règle un sous-titre pas encore ajouté. */
  patch(video: string, path: string, patch: Partial<ExternalSubtitleTrack>): void {
    found = { ...found, [video]: this.of(video).map((s) => (s.path === path ? { ...s, draft: withSubPatch(s.draft, patch) } : s)) };
  },
};

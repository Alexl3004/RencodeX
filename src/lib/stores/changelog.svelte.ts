import { invoke } from "@tauri-apps/api/core";

export interface ReleaseNotes { version: string; body: string; published_at: string | null }

function createChangelog() {
  let releases    = $state<ReleaseNotes[]>([]);
  let listLoading = $state(false);
  let listError   = $state<string | null>(null);
  let listLoaded  = $state(false);

  /** Charge toutes les releases (À propos). Sans effet si déjà chargé, sauf `force`. */
  async function loadAll(force = false) {
    if (listLoading || (listLoaded && !force)) return;
    listLoading = true; listError = null;
    try {
      releases = await invoke<ReleaseNotes[]>("fetch_all_release_notes");
      listLoaded = true;
    } catch {
      listError = "Impossible de récupérer l'historique des versions (hors ligne ?).";
    } finally { listLoading = false; }
  }

  return {
    get releases() { return releases; },
    get listLoading() { return listLoading; },
    get listError() { return listError; },
    loadAll,
  };
}

export const changelog = createChangelog();
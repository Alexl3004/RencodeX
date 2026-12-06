// sessionPersist.svelte.ts — sauvegarde automatique de la liste de fichiers dans localStorage et reprise au démarrage.
// Sortie de files.store.svelte.ts : même comportement ; l'état de la liste reste dans le store (accès par `ctx`), le
// format et le tri des fichiers sont dans sessionModel.

import { invoke } from "@tauri-apps/api/core";
import { plural } from "#lib/utils";
import type { AppFile } from "../types";
import {
  SESSION_KEY,
  SESSION_BACKUP_KEY,
  SAVE_DEBOUNCE_MS,
  backupAction,
  savedFileCount,
  parseSession,
  planRestore,
  type serializeSession,
} from "./sessionModel";

type LogLevel = "info" | "warn" | "error" | "success";
/** Session relue (format de sessionModel). */
export type SavedSession = NonNullable<ReturnType<typeof parseSession>>;

/** Ce que la sauvegarde lit et écrit dans le store des fichiers. */
export interface SessionCtx {
  /** État à sauvegarder ; lu dans un effet : chaque modification relance la sauvegarde. */
  serialize(): ReturnType<typeof serializeSession>;
  fileCount(): number;
  currentPaths(): Set<string>;
  /** Range la session relue dans le store (fichiers ajoutés à la suite, overrides orphelins écartés). */
  applyRestored(data: SavedSession, restored: AppFile[], keep: Set<string>): void;
  log(msg: string, level?: LogLevel): void;
  addFiles(paths: string[]): Promise<unknown>;
  startKindLookup(): void;
}

export function createSessionPersist(ctx: SessionCtx) {
  let _saveTimer: ReturnType<typeof setTimeout> | undefined;
  let _pendingJson: string | null = null;
  let _pendingCount = 0;
  let _stopAutoSave: (() => void) | null = null;
  /** La file a été vidée par l'utilisateur (retrait, vider la session) : une session vide est alors voulue. */
  let _userEmptied = false;

  /** La file vient d'être vidée par l'utilisateur : la prochaine sauvegarde vide est voulue. */
  function markUserEmptied() { _userEmptied = true; }

  function _writeSession(json: string, count: number) {
    try {
      // Ne jamais perdre une file non vide sur une sauvegarde vide que l'utilisateur n'a pas demandée : on la garde
      // en secours (relue au prochain démarrage, voir restoreSession).
      const stored = count === 0 && !_userEmptied ? localStorage.getItem(SESSION_KEY) : null;
      const action = backupAction(count, savedFileCount(stored), _userEmptied);
      if (action === "save" && stored) localStorage.setItem(SESSION_BACKUP_KEY, stored);
      else if (action === "drop") localStorage.removeItem(SESSION_BACKUP_KEY);
      if (count > 0) _userEmptied = false;
      localStorage.setItem(SESSION_KEY, json);
      _pendingJson = null;
    } catch (e) {
      // Quota dépassé ou stockage indisponible : on ne bloque jamais l'app
      console.warn("Sauvegarde de session impossible :", e);
    }
  }

  /** Démarre la sauvegarde automatique (debounce). À appeler APRÈS restoreSession(). */
  function startAutoSave() {
    if (_stopAutoSave || typeof localStorage === "undefined") return;
    _stopAutoSave = $effect.root(() => {
      $effect(() => {
        // La lecture de tout l'état ici déclenche l'effet à chaque modification
        const json = JSON.stringify(ctx.serialize());
        const count = ctx.fileCount();
        _pendingJson = json;
        _pendingCount = count;
        clearTimeout(_saveTimer);
        _saveTimer = setTimeout(() => _writeSession(json, count), SAVE_DEBOUNCE_MS);
      });
    });
  }

  /** Écrit immédiatement la sauvegarde en attente (fermeture de la fenêtre). */
  function flushSession() {
    clearTimeout(_saveTimer);
    if (_pendingJson !== null && typeof localStorage !== "undefined") {
      _writeSession(_pendingJson, _pendingCount);
    }
  }

  /**
   * Recharge la session sauvegardée. Les fichiers qui n'existent plus sur le
   * disque sont écartés ; ceux dont l'analyse n'avait pas fini sont ré-analysés.
   */
  async function restoreSession(): Promise<{ restored: number; missing: number }> {
    const none = { restored: 0, missing: 0 };
    if (typeof localStorage === "undefined") return none;

    let raw: string | null;
    try {
      raw = localStorage.getItem(SESSION_KEY);
    } catch {
      return none;
    }
    let data = parseSession(raw);
    // Session principale vide alors qu'une file non vide a été mise de côté (voir _writeSession) : on la reprend.
    let fromBackup = false;
    if (!data) {
      try { data = parseSession(localStorage.getItem(SESSION_BACKUP_KEY)); } catch { data = null; }
      fromBackup = data !== null;
    }
    if (!data) return none;

    const saved: AppFile[] = data.files;

    // Quels fichiers existent encore ? (en cas d'échec de la commande, on garde tout)
    let existing: Set<string>;
    try {
      const ok = await invoke<string[]>("check_paths_exist", { paths: saved.map((f) => f.path) });
      existing = new Set(ok);
    } catch {
      existing = new Set(saved.map((f) => f.path));
    }

    const { usable, interrupted, missing } = planRestore(
      saved,
      existing,
      ctx.currentPaths(), // pas de doublon si déjà ajouté
    );
    const keep = new Set(usable.map((f) => f.path));

    // Une base injoignable lors de la session précédente est réessayée au nouveau démarrage.
    const restored = usable.map((f): AppFile => {
      if (f.remote_state !== "unreachable") return f;
      const { remote_state: _s, ...rest } = f;
      return rest;
    });
    ctx.applyRestored(data, restored, keep);

    if (usable.length > 0) {
      ctx.log(
        fromBackup
          ? `File de la session précédente récupérée : ${plural(usable.length, "fichier")} (elle avait été enregistrée vide sans que vous la vidiez)`
          : `Session restaurée : ${plural(usable.length, "fichier")}`,
        fromBackup ? "warn" : "info",
      );
    }
    if (missing > 0)
      ctx.log(`${plural(missing, "fichier introuvable", "fichiers introuvables")} sur le disque — ${missing >= 2 ? "retirés" : "retiré"} de la liste`, "warn");

    if (interrupted.length > 0) void ctx.addFiles(interrupted.map((f) => f.path));
    if (usable.length > 0) ctx.startKindLookup();

    return { restored: usable.length, missing };
  }

  return { startAutoSave, flushSession, restoreSession, markUserEmptied };
}

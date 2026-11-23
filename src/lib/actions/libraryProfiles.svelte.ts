// libraryProfiles.svelte.ts — actions sur les profils de rangement (dialogues natifs, journal, garde d'encodage).
// La logique (changement, ajout, suppression, format des fichiers) est pure : stores/encoding/libraryProfiles.ts.
// Même principe que libraryTypeTransfer : retour par le journal (`encoder.log`), exclusion partagée des transferts.

import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { invoke } from "@tauri-apps/api/core";
import { encoder } from "#lib/stores/encoder.svelte";
import { exclusive } from "#lib/actions/configTransfer.svelte";
import { defaultLibrarySortConfig } from "#lib/stores/encoding/librarySort";
import {
  activeLibraryProfile, addLibraryProfile, buildLibraryProfilesFile, libraryConfigRoots,
  libraryProfileConfig, libraryProfilesFileName, planLibraryProfilesImport, readLibraryProfilesFile, removeLibraryProfile,
  renameLibraryProfile, switchLibraryProfile, type LibraryProfilesFile,
} from "#lib/stores/encoding/libraryProfiles";

const FILTERS = [{ name: "Profils de rangement RencodeX", extensions: ["json"] }];

/** Raison pour laquelle on ne peut pas changer la config active maintenant ; `null` = possible. */
export function profileSwitchBlocked(): string | null {
  return encoder.encoding ? "Indisponible pendant un encodage" : null;
}

export function switchToLibraryProfile(id: string): boolean {
  const blocked = profileSwitchBlocked();
  if (blocked) { encoder.log(`Changement de profil de rangement : ${blocked.toLowerCase()}.`, "warn"); return false; }
  const r = switchLibraryProfile(encoder.libraryProfiles, encoder.librarySort, id);
  if (!r) return false;
  encoder.setLibraryProfiles(r.profiles, r.config);
  encoder.log(`Profil de rangement « ${activeLibraryProfile(r.profiles).name} » activé.`, "success");
  return true;
}

/** Crée un profil (copie du profil `fromId`, ou réglages par défaut si `null`) et l'active. Message d'erreur, ou `null`. */
export function createLibraryProfile(name: string, fromId: string | null): string | null {
  const st = encoder.libraryProfiles;
  const source = fromId ? libraryProfileConfig(st, encoder.librarySort, fromId) : defaultLibrarySortConfig();
  if (!source) return "Profil source introuvable.";
  const r = addLibraryProfile(st, name, source);
  if (!r.ok) return r.message;
  encoder.setLibraryProfiles(r.profiles);
  if (!profileSwitchBlocked()) switchToLibraryProfile(r.id);
  else encoder.log(`Profil de rangement « ${name.trim()} » créé (activable après l'encodage).`, "success");
  return null;
}

export function renameLibraryProfileTo(id: string, name: string): string | null {
  const r = renameLibraryProfile(encoder.libraryProfiles, id, name);
  if (!r.ok) return r.message;
  encoder.setLibraryProfiles(r.profiles);
  return null;
}

export async function deleteLibraryProfile(id: string): Promise<void> {
  const st = encoder.libraryProfiles;
  const it = st.items.find((i) => i.id === id);
  if (!it || st.items.length <= 1) return;
  const isActive = id === st.active;
  if (isActive && profileSwitchBlocked()) { encoder.log("Suppression du profil actif : indisponible pendant un encodage.", "warn"); return; }
  const ok = await ask(
    isActive ? "Ses dossiers et ses types de contenu sont supprimés ; le profil suivant devient actif." : "Ses dossiers et ses types de contenu sont supprimés.",
    { title: `Supprimer le profil « ${it.name} » ?`, kind: "warning", okLabel: "Supprimer", cancelLabel: "Annuler" },
  );
  if (!ok) return;
  const r = removeLibraryProfile(encoder.libraryProfiles, encoder.librarySort, id);
  if (!r) return;
  encoder.setLibraryProfiles(r.profiles, isActive ? r.config : undefined);
  encoder.log(`Profil de rangement « ${it.name} » supprimé.`, "success");
}

/** Dossiers racines du profil ACTIF introuvables (disque débranché, dossier renommé). */
export async function missingActiveRoots(): Promise<string[]> {
  const roots = libraryConfigRoots(encoder.librarySort);
  if (roots.length === 0) return [];
  try {
    const exist = await invoke<boolean[]>("dirs_exist", { paths: roots });
    return roots.filter((_, i) => !exist[i]);
  } catch {
    return [];
  }
}

// ── Export / import par lot ──────────────────────────────────────────────────

export function exportLibraryProfiles(ids: readonly string[]): Promise<boolean> {
  return exclusive(async () => {
    try {
      const file = buildLibraryProfilesFile(encoder.libraryProfiles, encoder.librarySort, ids);
      if (file.profiles.length === 0) return true;
      const filePath = await save({ defaultPath: libraryProfilesFileName(file.profiles.map((p) => p.name)), filters: FILTERS });
      if (!filePath) return true;
      await writeTextFile(filePath, JSON.stringify(file, null, 2));
      const n = file.profiles.length;
      encoder.log(`${n} profil${n > 1 ? "s" : ""} de rangement exporté${n > 1 ? "s" : ""} → ${filePath}`, "success");
      return true;
    } catch (e) {
      encoder.log(`Erreur export profils : ${e}`, "error");
      return false;
    }
  }, true);
}

/** Lit un fichier de profils choisi par l'utilisateur ; `null` si annulé ou illisible (erreur au journal). */
export async function readLibraryProfilesFromDisk(): Promise<LibraryProfilesFile | null> {
  const filePath = await open({ filters: FILTERS, multiple: false });
  if (!filePath || typeof filePath !== "string") return null;
  let raw: unknown;
  try {
    raw = JSON.parse(await readTextFile(filePath));
  } catch {
    encoder.log("Import des profils impossible : fichier invalide — JSON illisible.", "error");
    return null;
  }
  const check = readLibraryProfilesFile(raw);
  if (!check.ok) { encoder.log(`Import des profils impossible : ${check.error}`, "error"); return null; }
  return check.file;
}

/** Ajoute les profils choisis du fichier (aucun profil existant n'est modifié, le profil actif ne change pas). */
export function importLibraryProfiles(file: LibraryProfilesFile, picked: readonly number[]): void {
  const plan = planLibraryProfilesImport(encoder.libraryProfiles, file, picked);
  if (plan.added.length) encoder.setLibraryProfiles(plan.profiles);
  for (const a of plan.added) {
    encoder.log(a.renamedFrom ? `Profil importé sous le nom « ${a.name} » (« ${a.renamedFrom} » existait déjà).` : `Profil « ${a.name} » importé.`, "success");
  }
  if (plan.skipped.length) encoder.log(`Profils non importés (nombre maximal atteint) : ${plan.skipped.join(", ")}`, "warn");
}

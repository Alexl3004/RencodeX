// encodingMenus.svelte.ts — état et actions des sous-menus Encodage ▸ Règles audio, Vérification, Sortie (dossier de sortie), Bibliothèque de la barre de menus
// (MenuBar.svelte). Le contenu des sous-menus vient de modèles purs (*MenuModel.ts) ; ici, leur lecture en direct et les
// actions des entrées. Instancié une fois par la barre de menus ; `ctx.close` referme le menu.

import { encoder } from "#lib/stores/encoder.svelte";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { settingsConfig as cfg } from "#lib/stores/app/settingsConfig.svelte";
import { inspector } from "#lib/stores/app/inspector.store.svelte";
import { filesStore } from "#lib/stores/files/files.store.svelte";
import type { AppFile, OutputExistsPolicy, QualityMetric, SizeGuardMode, SourceAction } from "#lib/stores/types";
import { buildAudioMenu, buildVerifyMenu, type VerifyToggleId } from "#lib/stores/app/encodingMenuModel";
import { buildLibraryMenu, type LibraryToggleId } from "#lib/stores/app/libraryMenuModel";
import { activeLibraryProfile } from "#lib/stores/encoding/libraryProfiles";
import { profileSwitchBlocked, switchToLibraryProfile } from "#lib/actions/libraryProfiles.svelte";
import type { MenuBarCtx } from "./menuBarCtx";

export class EncodingMenus {
  constructor(private readonly ctx: MenuBarCtx) {}

  /** Fichiers ciblés par l'inspecteur (sélection ∪ fichier focalisé), dans l'ordre de la file. */
  targetFiles = $derived.by((): AppFile[] => {
    const byPath = new Map(filesStore.files.map((f) => [f.path, f]));
    return inspector.targets.map((p) => byPath.get(p)).filter((f): f is AppFile => !!f);
  });

  // Encodage › Règles audio ▸ : préréglage audio et débit (les règles par codec restent dans la fenêtre).
  audioMenu = $derived(
    buildAudioMenu({ presets: encoder.allAudioPresets(), rules: encoder.audioCodecRules, bitrate: encoder.audioBitrate }),
  );

  /** Radio « Profil » : applique les règles du préréglage (le menu reste ouvert) ; ignoré s'il est déjà actif (évite de passer en « Personnalisé » pour rien). */
  pickAudioPreset = (id: string) => {
    if (this.audioMenu.presets.find((r) => r.id === id)?.checked) return;
    encoder.applyAudioPreset(id);
  };

  /** Radio « Débit » : sans codec réencodé le débit n'a aucun effet (entrée `aria-disabled`) ; valeur déjà active ignorée. */
  pickBitrate = (id: string) => {
    const v = Number(id);
    if (this.audioMenu.bitrateDisabled || !Number.isFinite(v) || v === encoder.audioBitrate) return;
    encoder.setAudioBitrate(v);
  };

  // Encodage › Vérification ▸ : mêmes réglages et mêmes valeurs que la fenêtre Vérification.
  verifyMenu = $derived(
    buildVerifyMenu({
      enabled: encoder.verifyEnabled,
      audioCheck: encoder.audioCheckEnabled,
      quality: encoder.qualityMetric,
      sizeGuard: encoder.sizeGuardMode,
      sourceAction: encoder.sourceAction,
      sourceMoveDir: encoder.sourceMoveDir,
    }),
  );

  toggleVerify = (id: VerifyToggleId, next: boolean) => {
    if (id === "verifyEnabled") encoder.setVerifyEnabled(next);
    else encoder.setAudioCheckEnabled(next);
  };
  pickQuality = (id: QualityMetric) => {
    if (id !== encoder.qualityMetric) encoder.setQualityMetric(id);
  };
  pickSizeGuard = (id: SizeGuardMode) => {
    if (id !== encoder.sizeGuardMode) encoder.setSizeGuardMode(id);
  };
  /** Sans vérification la source n'est jamais touchée : le réglage est figé (entrée `aria-disabled`), comme dans la fenêtre. */
  pickSourceAction = (id: SourceAction) => {
    if (this.verifyMenu.sourceDisabled || id === encoder.sourceAction) return;
    encoder.setSourceAction(id);
  };

  // Paramètres › Bibliothèque ▸ : tri des fichiers encodés. Mêmes réglages que la fenêtre ; « Fichier sélectionné » = surcharge par fichier.
  libraryMenu = $derived(
    buildLibraryMenu({
      config: encoder.librarySort,
      targets: this.targetFiles,
      canEditTargets: this.targetFiles.length > 0 && !encoder.encoding && this.targetFiles.every((f) => encoder.canSetFileLibrary(f)),
    }),
  );

  // Profil de rangement : changement rapide (Bibliothèque ▸ Profil ▸), affiché à partir de deux profils.
  libraryProfiles = $derived(encoder.libraryProfiles);
  activeProfileName = $derived(activeLibraryProfile(this.libraryProfiles).name);
  showProfiles = $derived(this.libraryProfiles.items.length > 1);
  pickLibraryProfile = (id: string) => {
    if (profileSwitchBlocked()) return;
    if (switchToLibraryProfile(id)) this.ctx.close(true);
  };

  toggleLibrary = (_id: LibraryToggleId, next: boolean) => {
    encoder.patchLibrarySort({ enabled: next });
  };
  pickLibrary = (patch: Parameters<typeof encoder.patchLibrarySort>[0]) => {
    if (this.libraryMenu.detailsDisabled) return;
    encoder.patchLibrarySort(patch);
  };
  pickLibraryFileMode = (mode: "auto" | "off") => {
    if (!this.libraryMenu.fileRadios || this.libraryMenu.fileLine?.startsWith("Plus modifiable")) return;
    const paths = this.targetFiles.filter((f) => encoder.canSetFileLibrary(f)).map((f) => f.path);
    if (paths.length) encoder.setFileLibrary(paths, mode);
  };
  pickLibraryRoot = async () => {
    this.ctx.close(true);
    try {
      const dialog = await import("@tauri-apps/plugin-dialog");
      const dir = await dialog.open({ directory: true, defaultPath: encoder.librarySort.root.trim() || undefined });
      if (dir && typeof dir === "string") encoder.patchLibrarySort({ root: dir });
    } catch (e) {
      console.warn("[library] sélection de dossier impossible", e);
    }
  };

  // ── Dossier de sortie ▸ (Encodage) ──
  readonly dirName = (p: string) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
  readonly shortPath = (p: string) => (p.length <= 48 ? p : "…/" + p.split(/[\\/]/).slice(-2).join("/"));
  /** Le dossier courant est toujours dans la liste (coché), même s'il n'est pas un prédéfini. */
  outputChoices = $derived.by(() => {
    const cur = encoder.outputDir;
    const presets = encoder.outputDirPresets;
    return cur && !presets.includes(cur) ? [cur, ...presets] : presets;
  });
  setOutputDir = (dir: string) => {
    encoder.outputDir = dir;
    encoder.log(`Dossier de sortie : ${dir}`, "info");
  };
  pickOutputDir = async () => {
    const dir = await openDialog({ directory: true, defaultPath: encoder.outputDir });
    if (dir && typeof dir === "string") this.setOutputDir(dir);
  };
  readonly EXISTS_OPTIONS: { id: OutputExistsPolicy; label: string }[] = [
    { id: "skip", label: "Ignorer" },
    { id: "number", label: "Numéroter" },
    { id: "overwrite", label: "Écraser" },
  ];
  existsLabel = $derived(this.EXISTS_OPTIONS.find((o) => o.id === encoder.onOutputExists)?.label);
  defaultDir = $derived(cfg.form.default_output_dir);
  defaultChoices = $derived([...new Set(cfg.form.output_dir_presets)]);
  /** Le dossier courant fait-il partie des chemins enregistrés ? (bascule « Enregistrer / Retirer ») */
  currentSaved = $derived(!!encoder.outputDir && cfg.form.output_dir_presets.includes(encoder.outputDir));
}

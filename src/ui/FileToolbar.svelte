<script lang="ts">
  import Loader from "#components/Loader.svelte";
  import ShortcutKbd from "#components/ShortcutKbd.svelte";
  import { isRetryable } from "#lib/stores/encoding/encoding.store.svelte";
  import { withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { open } from "@tauri-apps/plugin-dialog";
  import { invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import {
    File,
    FolderOpen,
    FolderInput,
    ChevronDown,
    Check,
    Play,
    Pause,
    SkipForward,
    RotateCcw,
    X,
    Ellipsis,
    Captions,
    Trash2,
    Search,
  } from "@lucide/svelte";
  import { Popover, Portal } from "@skeletonlabs/skeleton-svelte";

  let dragging = $state(false);
  let scanning = $state(false);
  let scanFound = $state(0);

  // L'historique est lu directement depuis le store (réactif). Le préréglage actif se choisit dans Encodage › Presets.
  // loadDirConfig() est appelé par Settings après sauvegarde via l'event ci-dessous.
  $effect(() => {
    function onConfigSaved() {
      encoder.loadDirConfig();
    }
    window.addEventListener("rencodex:config-saved", onConfigSaved);
    return () =>
      window.removeEventListener("rencodex:config-saved", onConfigSaved);
  });

  /** Dernier segment d'un chemin (nom du dossier) et chemin parent, pour l'affichage du bouton de sortie. */
  function dirName(p: string): string {
    const parts = p.replace(/[\\/]+$/, "").split(/[\\/]/);
    return parts[parts.length - 1] || p;
  }
  function dirParent(p: string): string {
    const t = p.replace(/[\\/]+$/, "");
    const i = Math.max(t.lastIndexOf("\\"), t.lastIndexOf("/"));
    return i > 0 ? t.slice(0, i) : "";
  }

  function shortPath(p: string): string {
    if (!p) return "";
    const parts = p.split(/[\\/]/);
    if (p.length <= 48) return p;
    return "…/" + parts.slice(-2).join("/");
  }

  async function pickFiles() {
    const result = await open({
      multiple: true,
      filters: [
        { name: "Vidéo", extensions: ["mp4", "mkv", "avi", "mov", "flv"] },
      ],
    });
    if (!result) return;
    await encoder.addFiles(Array.isArray(result) ? result : [result]);
  }

  async function pickFolder() {
    const folder = await open({ directory: true });
    if (!folder || typeof folder !== "string") return;
    scanning = true;
    scanFound = 0;
    const scanId = crypto.randomUUID();
    const unlisten = await listen<{
      scan_id: string;
      found: number;
      done: boolean;
    }>("scan-progress", (event) => {
      if (event.payload.scan_id !== scanId) return;
      scanFound = event.payload.found;
    });
    try {
      const paths = await invoke<string[]>("scan_folder", {
        folder,
        extensions: ["mp4", "mkv", "avi", "mov", "flv"],
        scanId,
      });
      if (paths.length === 0) {
        encoder.log(`Aucun fichier vidéo : ${folder}`, "warn");
        return;
      }
      await encoder.addFiles(paths);
    } catch (e) {
      encoder.log(`Erreur scan : ${e}`, "error");
    } finally {
      unlisten();
      scanning = false;
    }
  }

  async function pickOutputDir() {
    const dir = await open({ directory: true, defaultPath: encoder.outputDir });
    if (dir && typeof dir === "string") setOutputDir(dir);
  }

  async function setOutputDir(dir: string) {
    encoder.outputDir = dir;
    encoder.log(`Dossier de sortie : ${dir}`, "info");
  }

  // ── Actions d'encodage / extraction (ex-ControlBar) ────────────────────────
  let readyCount = $derived(
    encoder.files.filter((f) => f.status === "ready").length,
  );

  let encodeTargetCount = $derived(
    encoder.encodeSelectionMode && encoder.selectedForEncoding.size > 0
      ? encoder.selectedForEncoding.size
      : readyCount,
  );
  let canEncode = $derived(!encoder.encoding && !encoder.analysis.active && encodeTargetCount > 0);

  // Échecs d'encodage (hors erreurs d'analyse) + fichiers ignorés car leur sortie
  // existait déjà → bouton « Réessayer ».
  let failedCount = $derived(encoder.files.filter(isRetryable).length);
  // Plus rien à encoder mais des échecs : « Réessayer » prend la place d'« Encoder ».
  let retryMode = $derived(
    !encoder.encoding && failedCount > 0 && encodeTargetCount === 0,
  );
  let encodeLabel = $derived(`Encoder (${encodeTargetCount})`);

  // Pourquoi « Encoder » est grisé (infobulle).
  let encodeDisabledReason = $derived.by(() => {
    if (encoder.encoding) return "Encodage en cours";
    const files = encoder.files;
    if (encoder.analysis.active || files.some((f) => f.status === "analysing")) return "Analyse des fichiers en cours…";
    if (files.length === 0) return "Aucun fichier : ajoutez des fichiers ou un dossier";
    if (encoder.encodeSelectionMode && encoder.selectedForEncoding.size === 0 && readyCount > 0)
      return "Aucun fichier sélectionné pour l'encodage";
    if (files.every((f) => f.status === "done")) return "Tous les fichiers sont déjà encodés";
    return "Aucun fichier prêt à encoder";
  });

  // « Suivant » n'a de sens que s'il reste d'autres fichiers dans le lot.
  let hasNextFile = $derived((encoder.progress?.file_total ?? 0) > 1);

  // Contrôles d'extraction (pause / annuler / suivant) : seulement pendant une extraction.
  // Le lancement et le ré-affichage du panneau passent par le menu contextuel,
  // Ctrl+E et la barre de progression.
  let showExtract = $derived(encoder.extractingSubs);

  // « Vider la session » : bloqué pendant un encodage / une extraction.
  const sessionBusy = $derived(encoder.encoding || encoder.extractingSubs);

  // Menu « Plus » : mêmes gardes que le clavier (ShortcutManager) via l'évènement commun.
  function run(id: string) {
    window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: id }));
  }
  function clearSession() {
    if (sessionBusy) return;
    window.dispatchEvent(new CustomEvent("shortcut:clear-session"));
  }
</script>

<!--
  FileToolbar — barre d'actions, une seule ligne, style « utilitaire Windows 11 ».
  De gauche à droite :
    ajout (fichiers / dossier, icônes + infobulle) · dossier de sortie
    · [contrôles d'extraction] · menu « Plus » · action primaire (Encoder).
  « Encoder » devient « Pause » + « Annuler » (+ « Suivant ») pendant un encodage ;
  « Réessayer » prend sa place s'il ne reste que des échecs.
  Les actions secondaires (réessayer les échecs, extraire, scanner, vider, palette,
  raccourcis) vivent dans le menu « Plus ». Progression : bandeau du bas (ProgressStrip).
-->
<div class="toolbar">
  <div class="tb-actions">
    <!-- Fichiers : un seul bouton, menu « fichiers / dossier » -->
    <Popover positioning={{ placement: "bottom-start" }}>
      <Popover.Trigger
        data-tour="add-files"
        disabled={encoder.encoding || scanning}
        class="tb-fbtn"
        aria-label="Ajouter des fichiers ou un dossier"
        title={encoder.encoding
          ? "Indisponible pendant l'encodage"
          : scanning
            ? "Scan du dossier en cours…"
            : withShortcut("Ajouter des fichiers vidéo", "add-files")}
      >
        {#if scanning}
          <Loader size={14} />
          <span>Scan…{scanFound > 0 ? ` ${scanFound}` : ""}</span>
        {:else}
          <File class="tb-icon" />
          <span>Fichiers</span>
          <ChevronDown class="chevron-icon" />
        {/if}
      </Popover.Trigger>
      <Portal>
        <Popover.Positioner>
          <Popover.Content class="history-popover more-popover">
            <Popover.CloseTrigger class="history-item" onclick={pickFiles}>
              <span class="more-item"><File class="more-icon" />Ouvrir des fichiers…</span>
              <ShortcutKbd id="add-files" />
            </Popover.CloseTrigger>
            <Popover.CloseTrigger class="history-item" onclick={pickFolder}>
              <span class="more-item"><FolderOpen class="more-icon" />Ouvrir un dossier…</span>
              <ShortcutKbd id="scan-folder" />
            </Popover.CloseTrigger>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover>

    <!-- Sortie (le préréglage se choisit dans le menu Encodage › Presets) -->
    <div class="tb-settings">
      <!-- Sortie : bouton unique (nom du dossier + chemin parent) → menu Prédéfinis / Parcourir -->
      <Popover positioning={{ placement: "bottom-start" }}>
        <Popover.Trigger
          data-tour="output-dir"
          disabled={encoder.encoding}
          class="out-trigger"
          aria-label="Dossier de sortie"
          title={`${encoder.outputDir ? `Sortie : ${encoder.outputDir}` : "Choisir un dossier de sortie"}${withShortcut("", "cycle-output")}${encoder.encoding ? " — verrouillé pendant l'encodage" : ""}`}
        >
          <FolderInput class="tb-icon out-icon" />
          {#if encoder.outputDir}
            <span class="out-text">
              <span class="out-name">{dirName(encoder.outputDir)}</span>
              {#if dirParent(encoder.outputDir)}<span class="out-parent">{dirParent(encoder.outputDir)}</span>{/if}
            </span>
          {:else}
            <span class="out-text out-placeholder">Dossier de sortie…</span>
          {/if}
          <ChevronDown class="chevron-icon" />
        </Popover.Trigger>
        <Portal>
          <Popover.Positioner>
            <Popover.Content class="history-popover out-popover">
              {#if encoder.outputDir}
                <p class="history-header">Dossier de sortie</p>
                <p class="out-current" title={encoder.outputDir}>{encoder.outputDir}</p>
              {/if}
              {#if encoder.outputDirPresets.length > 0}
                <p class="history-header">Prédéfinis</p>
                {#each encoder.outputDirPresets as dir}
                  <Popover.CloseTrigger
                    onclick={() => setOutputDir(dir)}
                    class="history-item {dir === encoder.outputDir ? 'history-item--active' : ''}"
                    title={dir}
                  >
                    <span class="history-item-path">{shortPath(dir)}</span>
                    {#if dir === encoder.outputDir}<Check class="history-check" />{/if}
                  </Popover.CloseTrigger>
                {/each}
                <div class="more-sep" aria-hidden="true"></div>
              {/if}
              <Popover.CloseTrigger class="history-item" onclick={pickOutputDir}>
                <span class="more-item"><FolderOpen class="more-icon" />Parcourir…</span>
              </Popover.CloseTrigger>
            </Popover.Content>
          </Popover.Positioner>
        </Portal>
      </Popover>
    </div>

    <!-- Saut de ligne (barre < 1000 px) : Plus + action primaire passent sur la 2e ligne -->
    <div class="tb-break" aria-hidden="true"></div>
    <div class="tb-spacer"></div>

    {#if showExtract}
      <div class="tb-group">
        {#if encoder.extractingSubs}
          <button
            onclick={() =>
              encoder.extractPaused
                ? encoder.resumeSubtitleExtraction()
                : encoder.pauseSubtitleExtraction()}
            class="tb-btn tb-ico"
            aria-label={encoder.extractPaused
              ? "Reprendre l'extraction"
              : "Mettre l'extraction en pause"}
            title={withShortcut(
              encoder.extractPaused
                ? "Reprendre l'extraction"
                : "Mettre l'extraction en pause",
              "pause-resume",
            )}
          >
            {#if encoder.extractPaused}
              <Play class="tb-icon" />
              <span>Reprendre</span>
            {:else}
              <Pause class="tb-icon" />
              <span>Pause</span>
            {/if}
          </button>
          <button
            onclick={() => encoder.cancelSubtitleExtraction()}
            class="tb-btn tb-ico tb-btn--danger"
            aria-label="Annuler l'extraction"
            title="Annuler l'extraction"
          >
            <X class="tb-icon" />
            <span>Annuler</span>
          </button>
          <button
            onclick={() => encoder.skipSubtitleExtraction()}
            class="tb-btn tb-ico"
            aria-label="Suivant"
            title="Ignorer ce fichier et passer au suivant"
          >
            <SkipForward class="tb-icon" />
            <span>Suivant</span>
          </button>
        {/if}
      </div>
    {/if}

    <!-- Menu « Plus » : actions secondaires -->
    <Popover positioning={{ placement: "bottom-end" }}>
      <Popover.Trigger
        class="tb-sq tb-more"
        aria-label="Plus d'actions"
        title="Plus d'actions"
      >
        <Ellipsis class="tb-icon" />
        {#if failedCount > 0 && !encoder.encoding}<span class="tb-dot" aria-hidden="true"></span>{/if}
      </Popover.Trigger>
      <Portal>
        <Popover.Positioner>
          <Popover.Content class="history-popover more-popover">
            <Popover.CloseTrigger
              class="history-item"
              disabled={encoder.encoding || failedCount === 0}
              title={encoder.encoding ? "Indisponible pendant l'encodage" : failedCount === 0 ? "Aucun fichier en échec" : undefined}
              onclick={() => encoder.retryFailed()}
            >
              <span class="more-item"><RotateCcw class="more-icon" />Réessayer les échecs{failedCount > 0 ? ` (${failedCount})` : ""}</span>
            </Popover.CloseTrigger>
            <Popover.CloseTrigger
              class="history-item"
              disabled={encoder.encoding}
              title={encoder.encoding ? "Indisponible pendant l'encodage" : undefined}
              onclick={() => run("extract-subs")}
            >
              <span class="more-item"><Captions class="more-icon" />Extraire les sous-titres…</span>
              <ShortcutKbd id="extract-subs" />
            </Popover.CloseTrigger>
            <div class="more-sep" aria-hidden="true"></div>
            <Popover.CloseTrigger
              class="history-item"
              disabled={sessionBusy}
              title={sessionBusy ? (encoder.encoding ? "Indisponible pendant l'encodage" : "Extraction des sous-titres en cours") : undefined}
              onclick={clearSession}
            >
              <span class="more-item"><Trash2 class="more-icon" />Vider la session</span>
              <ShortcutKbd id="clear-session" />
            </Popover.CloseTrigger>
            <div class="more-sep" aria-hidden="true"></div>
            <Popover.CloseTrigger
              class="history-item"
              onclick={() => run("command-palette")}
            >
              <span class="more-item"><Search class="more-icon" />Palette de commandes</span>
              <ShortcutKbd id="command-palette" />
            </Popover.CloseTrigger>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover>

    <!-- Encodage : « Encoder » devient « Pause » + « Annuler » (largeur totale constante) -->
    <div class="tb-group tb-run">
      {#if encoder.encoding}
        <button
          onclick={() =>
            encoder.paused ? encoder.resumeEncoding() : encoder.pauseEncoding()}
          class="tb-btn tb-ico"
          aria-label={encoder.paused ? "Reprendre" : "Pause"}
          title={withShortcut(
            encoder.paused ? "Reprendre l'encodage" : "Mettre en pause",
            "pause-resume",
          )}
        >
          {#if encoder.paused}
            <Play class="tb-icon" />
            <span>Reprendre</span>
          {:else}
            <Pause class="tb-icon" />
            <span>Pause</span>
          {/if}
        </button>

        <button
          onclick={() => encoder.cancelEncoding()}
          class="tb-btn tb-ico tb-btn--danger"
          aria-label="Annuler"
          title="Annuler l'encodage"
        >
          <X class="tb-icon" />
          <span>Annuler</span>
        </button>

        {#if hasNextFile}
          <button
            onclick={() => encoder.skipEncoding()}
            disabled={encoder.paused}
            class="tb-btn tb-ico"
            aria-label="Suivant"
            title={encoder.paused ? "Reprenez l'encodage pour passer au fichier suivant" : "Ignorer ce fichier et passer au suivant"}
          >
            <SkipForward class="tb-icon" />
            <span>Suivant</span>
          </button>
        {/if}
      {:else if retryMode}
        <button
          onclick={() => encoder.retryFailed()}
          class="tb-btn tb-wide tb-btn--primary"
          title={withShortcut(
            `Relancer les ${failedCount} fichier${failedCount > 1 ? "s" : ""} en échec`,
            "start-encoding",
          )}
        >
          <RotateCcw class="tb-icon" />
          <span>Réessayer ({failedCount})</span>
        </button>
      {:else}
        <button
          onclick={() => encoder.startEncoding()}
          data-tour="encode"
          disabled={!canEncode}
          class="tb-btn tb-wide tb-btn--primary"
          title={canEncode
            ? withShortcut(encodeLabel, "start-encoding")
            : encodeDisabledReason}
        >
          <Play class="tb-icon" fill="currentColor" stroke="none" />
          <span>{encodeLabel}</span>
        </button>
      {/if}
    </div>
  </div>
</div>

<style>
  .toolbar {
    display: flex;
    flex-direction: column;
    container-type: inline-size;
  }

  /* ── Rangée unique ──────────────────────────── */
  .tb-actions {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 6px;
    padding: 0;
    --tb-slot: 112px; /* largeur d'un bouton d'action (tient « Encoder (999) ») */
  }

  .tb-group {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }

  /* Bouton compact : icône et libellé sur une ligne */
  .tb-btn {
    display: inline-flex;
    flex-direction: row;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: var(--ctl-h-md);
    padding: 0 10px;
    border-radius: var(--r-ctl);
    border: 1px solid transparent;
    background: transparent;
    color: var(--color-subtext);
    font-size: var(--fs-sm);
    font-weight: 500;
    white-space: nowrap;
    flex-shrink: 0;
    transition:
      background calc(0.12s * var(--motion-scale, 1)),
      border-color calc(0.12s * var(--motion-scale, 1)),
      color calc(0.12s * var(--motion-scale, 1)),
      opacity calc(0.12s * var(--motion-scale, 1));
  }
  .tb-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-text) 8%, transparent);
    color: var(--color-text);
  }
  .tb-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }
  :global(.tb-icon) {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
  }
  /* Bouton carré discret (menu « Plus ») */
  :global(.tb-sq) {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-width: var(--ctl-h-md);
    height: var(--ctl-h-md);
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--r-ctl);
    background: transparent;
    color: var(--color-subtext);
    font-size: var(--fs-sm);
    flex-shrink: 0;
    transition: background 100ms var(--ease), color 100ms var(--ease);
  }
  :global(.tb-sq:hover:not(:disabled)) {
    background: color-mix(in srgb, var(--color-text) 8%, transparent);
    color: var(--color-text);
  }
  :global(.tb-sq:disabled) { opacity: 0.35; cursor: not-allowed; }
  .tb-dot {
    position: absolute;
    top: 5px;
    right: 5px;
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: var(--color-warning);
  }
  /* Menu « Plus » */
  :global(.more-popover) { min-width: 250px; }
  :global(.more-popover .history-item:disabled) { opacity: 0.4; cursor: not-allowed; }
  :global(.more-item) { display: inline-flex; align-items: center; gap: 8px; }
  :global(.more-icon) { width: 14px; height: 14px; flex-shrink: 0; color: var(--color-subtext); }
  :global(.more-sep) { height: 1px; margin: 4px 0; background: var(--color-border); }

  /* Encoder / Pause / Annuler / Extraire : même largeur, pour que le bouton
     qui prend la place d'un autre ne décale rien. */
  .tb-wide {
    width: var(--tb-slot);
    justify-content: center;
  }

  /* Groupe encodage : même largeur qu'un bouton « Encoder ». Pendant l'encodage,
     Pause / Annuler / Suivant sont des boutons à icône seule qui se la partagent :
     rien ne bouge à côté. */
  .tb-run {
    width: var(--tb-slot);
  }
  .tb-ico {
    flex: 1 1 0;
    min-width: 0;
    padding: 0;
  }
  .tb-ico span {
    display: none;
  }

  /* Encoder : action principale */
  .tb-btn--primary {
    font-weight: 600;
    background: var(--color-accent);
    border-color: var(--color-accent);
    color: var(--color-on-accent);
  }
  .tb-btn--primary:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-accent) 85%, black);
    border-color: color-mix(in srgb, var(--color-accent) 85%, black);
    color: var(--color-on-accent);
  }

  .tb-btn--danger {
    color: var(--color-danger);
  }
  .tb-btn--danger:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-danger) 10%, var(--color-panel));
    border-color: color-mix(
      in srgb,
      var(--color-danger) 40%,
      var(--color-border)
    );
    color: var(--color-danger);
  }

  /* ── Sortie ── */
  .tb-spacer { flex: 1 1 0; min-width: 0; }
  .tb-break { display: none; }
  .tb-settings {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 6px;
    flex: 0 1 auto;
    min-width: 0;
    padding: 0 2px;
  }

  /* Icônes des champs : taille fixe pour ne pas gonfler la hauteur */
  :global(.chevron-icon) {
    width: 12px;
    height: 12px;
    flex-shrink: 0;
    margin-left: auto;
  }
  :global(.btn-icon) {
    width: 14px;
    height: 14px;
  }

  /* ── Boutons « champ » classiques : Fichiers · Sortie ── */
  :global(.tb-fbtn),
  :global(.out-trigger) {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: var(--ctl-h-md);
    padding: 0 8px;
    box-sizing: border-box;
    border: 1px solid var(--color-border2);
    border-radius: var(--r-ctl);
    background: var(--color-field);
    color: var(--color-text);
    font-size: var(--fs-sm);
    line-height: 1;
    white-space: nowrap;
    flex-shrink: 0;
    overflow: hidden;
    transition: background 100ms var(--ease), border-color 100ms var(--ease);
  }
  :global(.tb-fbtn:hover:not(:disabled)),
  :global(.out-trigger:hover:not(:disabled)) { border-color: var(--color-subtext2); }
  :global(.tb-fbtn:disabled),
  :global(.out-trigger:disabled) { opacity: 0.35; cursor: not-allowed; }

  /* Sortie : nom du dossier + chemin parent atténué */
  :global(.out-trigger) { flex: 0 1 auto; min-width: 120px; max-width: 440px; }
  :global(.out-icon) { color: var(--color-subtext); }
  :global(.out-text) { display: flex; align-items: baseline; gap: 8px; min-width: 0; flex: 1; overflow: hidden; }
  :global(.out-name) { font-weight: 500; flex-shrink: 0; max-width: 55%; overflow: hidden; text-overflow: ellipsis; }
  :global(.out-parent) { color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; direction: rtl; text-align: left; min-width: 0; }
  :global(.out-placeholder) { color: var(--color-subtext); }
  :global(.out-popover) { min-width: 280px; max-width: 420px; }
  :global(.out-current) {
    margin: 0;
    padding: 4px 12px 8px;
    color: var(--color-subtext);
    font-size: var(--fs-xs);
    word-break: break-all;
  }

  /* ── Barre < 1000 px : 2 lignes. Ligne 1 : Fichiers · Sortie ; ligne 2 : Plus · action primaire
     (à droite, le séparateur flexible reste devant). ── */
  @container (max-width: 999px) {
    .tb-actions { flex-wrap: wrap; row-gap: 6px; }
    .tb-break { display: block; flex: 0 0 100%; height: 0; }
  }

  /* ── Écran réduit : les libellés restent toujours visibles, seuls les champs rétrécissent ── */
  @container (max-width: 680px) {
    .tb-actions {
      --tb-slot: 100px;
    }
    .tb-wide {
      padding: 0 6px;
    }
    :global(.out-trigger) { max-width: 240px; min-width: 90px; }
  }

  /* ── History popover ─────────────────────────── */
  /* Ouverture / fermeture (E3) : fondu + échelle 0.98 → 1, 120 ms. `scale` (propriété individuelle) pour ne pas
     écraser le `transform` posé par le positionneur ; « Réduit » : fondu seul (scale neutralisé). */
  :global(.history-popover[data-state="open"]) {
    animation: popover-in calc(0.12s * var(--motion-scale, 1)) var(--ease) both;
  }
  :global(.history-popover[data-state="closed"]) {
    animation: popover-out calc(0.1s * var(--motion-scale, 1)) var(--ease) both;
  }
  @keyframes popover-in  { from { opacity: 0; scale: 0.98; } to { opacity: 1; scale: 1; } }
  @keyframes popover-out { from { opacity: 1; scale: 1; } to { opacity: 0; scale: 0.98; } }
  :global(html[data-motion="reduced"] .history-popover) { scale: none; }

  :global(.history-popover) {
    min-width: 240px;
    z-index: 30;
    border-radius: var(--r-card);
    box-shadow: var(--sh-menu);
    padding: 4px;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
  }

  :global(.history-header) {
    padding: 4px 12px 6px;
    font-size: var(--fs-sm);
    font-weight: 600;
    color: var(--color-subtext);
    border-bottom: 1px solid var(--color-border);
    margin-bottom: 2px;
  }

  :global(.history-item) {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    padding: 6px 12px;
    font-size: var(--fs-sm);
    color: var(--color-text);
    text-align: left;
    border-radius: var(--r-ctl);
    background: transparent;
    border: none;
    gap: 8px;
    transition: background calc(0.1s * var(--motion-scale, 1));
  }

  :global(.history-item:hover) {
    background: color-mix(in srgb, var(--color-text) 8%, transparent);
  }

  :global(.history-item--active) {
    color: var(--color-accent);
  }

  :global(.history-item-path) {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    flex: 1;
  }

  :global(.history-check) {
    width: 11px;
    height: 11px;
    flex-shrink: 0;
    color: var(--color-accent);
  }
</style>
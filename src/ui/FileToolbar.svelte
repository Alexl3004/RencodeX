<script lang="ts">
  import Loader from "$components/Loader.svelte";
  import { presetIconByKey } from "$lib/stores/encoding/presetIcons";
  import { isRetryable } from "$lib/stores/encoding/encoding.store.svelte";
  import { withShortcut } from "$lib/stores/prefs/shortcuts.store.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { open } from "@tauri-apps/plugin-dialog";
  import { invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import {
    File,
    FolderOpen,
    FolderInput,
    ChevronDown,
    Clapperboard,
    ListFilter,
    SlidersHorizontal,
    Check,
    Play,
    Pause,
    SkipForward,
    RotateCcw,
    X,
  } from "@lucide/svelte";
  import { Popover, Portal } from "@skeletonlabs/skeleton-svelte";

  let dragging = $state(false);
  let scanning = $state(false);
  let scanFound = $state(0);

  // ── Préréglages d'encodage : accès rapide ──────────────────────────────────
  let allPresets = $derived(encoder.allEncodePresets());
  let assignMode = $derived(encoder.assignMode);
  // Icône choisie pour le préréglage fixe actif (aucune en mode automatique : l'icône du mode prime).
  let activePresetIcon = $derived(
    assignMode === "none"
      ? presetIconByKey(allPresets.find((p) => p.id === encoder.activePresetId)?.icon)
      : null,
  );
  let activePresetLabel = $derived.by(() => {
    if (assignMode === "profiles") return "Profils par type de contenu";
    if (assignMode === "rules") return "Règles selon la source";
    const id = encoder.activePresetId;
    if (!id) return "Personnalisé";
    return allPresets.find((p) => p.id === id)?.label ?? "Personnalisé";
  });

  /** Libellé du préréglage fixe, utilisé quand un mode automatique ne trouve aucune correspondance. */
  let fallbackLabel = $derived(
    allPresets.find((p) => p.id === encoder.activePresetId)?.label ??
      "réglages globaux",
  );

  function quickPresetSummary(p: {
    videoMode: string;
    crf: number;
    preset: string;
  }): string {
    return p.videoMode === "copy"
      ? "copie sans réencodage"
      : `CRF ${p.crf} · ${p.preset.toUpperCase()}`;
  }

  /** Choisir un préréglage fixe quitte les modes automatiques. */
  function applyQuickPreset(id: string) {
    encoder.applyPreset(id);
    encoder.setAssignMode("none");
  }

  // Les presets et l'historique sont lus directement depuis le store (réactifs).
  // loadDirConfig() est appelé par Settings après sauvegarde via l'event ci-dessous.
  $effect(() => {
    function onConfigSaved() {
      encoder.loadDirConfig();
    }
    window.addEventListener("rencodex:config-saved", onConfigSaved);
    return () =>
      window.removeEventListener("rencodex:config-saved", onConfigSaved);
  });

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
  let canEncode = $derived(!encoder.encoding && encodeTargetCount > 0);

  // Échecs d'encodage (hors erreurs d'analyse) + fichiers ignorés car leur sortie
  // existait déjà → bouton « Réessayer ».
  let failedCount = $derived(encoder.files.filter(isRetryable).length);
  // Plus rien à encoder mais des échecs : « Réessayer » prend la place d'« Encoder ».
  let retryMode = $derived(
    !encoder.encoding && failedCount > 0 && encodeTargetCount === 0,
  );
  // Des fichiers prêts existent aussi : « Encoder » reste, « Réessayer » s'ajoute à côté.
  let showRetrySide = $derived(
    !encoder.encoding && failedCount > 0 && encodeTargetCount > 0,
  );
  let encodeLabel = $derived(`Encoder (${encodeTargetCount})`);

  // Pourquoi « Encoder » est grisé (infobulle).
  let encodeDisabledReason = $derived.by(() => {
    if (encoder.encoding) return "Encodage en cours";
    const files = encoder.files;
    if (files.length === 0) return "Aucun fichier : ajoutez des fichiers ou un dossier";
    if (files.some((f) => f.status === "analysing")) return "Analyse des fichiers en cours…";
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
</script>

<!--
  FileToolbar — barre d'actions centrale sur une seule ligne (esprit HandBrake).
  De gauche à droite :
    source (fichiers / dossier) · préréglage et dossier de sortie (prend l'espace libre)
    · extraction · encodage.
  « Encoder » devient « Pause » + « Annuler » pendant un encodage
  (« Suivant » s'ajoute s'il reste des fichiers) ; « Extraire » devient
  « Annuler » pendant une extraction. Même largeur pour tous.
  La progression est affichée dans le bandeau du bas (ProgressStrip).
-->
<div class="toolbar">
  <div class="tb-actions">
    <!-- Source -->
    <div class="tb-group tb-src">
      <button
        onclick={pickFiles}
        data-tour="add-files"
        disabled={encoder.encoding}
        class="tb-btn"
        title={withShortcut("Ajouter des fichiers vidéo", "add-files")}
        aria-label="Ajouter des fichiers"
      >
        <File class="tb-icon" />
        <span>Fichiers</span>
      </button>
      <button
        onclick={pickFolder}
        disabled={encoder.encoding || scanning}
        class="tb-btn"
        title={withShortcut("Scanner un dossier", "scan-folder")}
        aria-label="Scanner un dossier"
      >
        {#if scanning}
          <Loader size={14} />
          <span>Scan…{scanFound > 0 ? ` ${scanFound}` : ""}</span>
        {:else}
          <FolderOpen class="tb-icon" />
          <span>Dossier</span>
        {/if}
      </button>
    </div>

    <div class="tb-sep" aria-hidden="true"></div>

    <!-- Préréglage + sortie : occupe tout l'espace libre -->
    <div class="tb-settings">
      <span class="field-label">Préréglage</span>
      <div class="preset-wrap">
        <Popover positioning={{ placement: "bottom-start" }}>
          <Popover.Trigger
            disabled={encoder.encoding}
            class="preset-trigger {activePresetIcon ? 'preset-trigger--icon' : ''}"
            title={`${activePresetLabel} — ${withShortcut(
              "Changer de préréglage d'encodage",
              "cycle-preset",
            )}`}
          >
            {#if assignMode === "profiles"}<Clapperboard
                class="preset-mode-icon"
              />
            {:else if assignMode === "rules"}<ListFilter
                class="preset-mode-icon"
              />
            {:else if activePresetIcon}
              {@const PIcon = activePresetIcon.component}
              <PIcon class="preset-mode-icon" />
            {:else}<SlidersHorizontal class="preset-mode-icon" />{/if}
            <span class="preset-trigger-label">{activePresetLabel}</span>
            {#if assignMode !== "none"}<span class="preset-auto-tag">Auto</span
              >{/if}
            <ChevronDown class="chevron-icon" />
          </Popover.Trigger>
          <Portal>
            <Popover.Positioner>
              <Popover.Content class="history-popover preset-popover">
                <p class="history-header">Attribution automatique</p>
                <Popover.CloseTrigger
                  onclick={() => encoder.setAssignMode("profiles")}
                  class="history-item preset-item {assignMode === 'profiles'
                    ? 'history-item--active'
                    : ''}"
                  title="Suivre les profils par type de contenu"
                >
                  <Clapperboard class="preset-item-icon" />
                  <span class="preset-item-text">
                    <span class="preset-item-label"
                      >Profils par type de contenu</span
                    >
                    <span class="preset-item-hint"
                      >Film, série, animé : un préréglage par type</span
                    >
                  </span>
                  {#if assignMode === "profiles"}<Check
                      class="history-check"
                    />{/if}
                </Popover.CloseTrigger>
                <Popover.CloseTrigger
                  onclick={() => encoder.setAssignMode("rules")}
                  class="history-item preset-item {assignMode === 'rules'
                    ? 'history-item--active'
                    : ''}"
                  title="Suivre les règles selon la source"
                >
                  <ListFilter class="preset-item-icon" />
                  <span class="preset-item-text">
                    <span class="preset-item-label">Règles selon la source</span
                    >
                    <span class="preset-item-hint"
                      >Résolution, codec vidéo ou audio</span
                    >
                  </span>
                  {#if assignMode === "rules"}<Check
                      class="history-check"
                    />{/if}
                </Popover.CloseTrigger>
                {#if assignMode !== "none"}
                  <p class="preset-fallback">
                    Sans correspondance : {fallbackLabel}
                  </p>
                {/if}
                <p class="history-header">Préréglage fixe</p>
                {#each allPresets as p (p.id)}
                  <Popover.CloseTrigger
                    onclick={() => applyQuickPreset(p.id)}
                    class="history-item preset-item {assignMode === 'none' &&
                    p.id === encoder.activePresetId
                      ? 'history-item--active'
                      : ''}"
                    title={p.label}
                  >
                    {#if presetIconByKey(p.icon)}
                      {@const ItemIcon = presetIconByKey(p.icon)!.component}
                      <ItemIcon class="preset-item-icon" />
                    {:else}
                      <SlidersHorizontal class="preset-item-icon" />
                    {/if}
                    <span class="preset-item-text">
                      <span class="preset-item-label">{p.label}</span>
                      <span class="preset-item-hint"
                        >{quickPresetSummary(p)}</span
                      >
                    </span>
                    {#if assignMode === "none" && p.id === encoder.activePresetId}
                      <Check class="history-check" />
                    {/if}
                  </Popover.CloseTrigger>
                {/each}
                <p class="preset-shortcut">
                  {withShortcut("Changer de préréglage", "cycle-preset")}
                </p>
              </Popover.Content>
            </Popover.Positioner>
          </Portal>
        </Popover>
      </div>

      <span class="field-label">Sortie</span>
      <div class="output-field">
        <div class="output-path-wrap">
          {#if encoder.outputDirPresets.length > 0}
            <Popover positioning={{ placement: "bottom-end" }}>
              <Popover.Trigger
                disabled={encoder.encoding}
                class="output-trigger"
                title={encoder.outputDir || "Choisir un dossier de sortie"}
                style="display:flex; flex-direction:row; align-items:center; flex-wrap:nowrap; width:100%; overflow:hidden;"
              >
                <span class="output-path-text"
                  >{encoder.outputDir ? encoder.outputDir : "Choisir…"}</span
                >
                <ChevronDown class="chevron-icon" />
              </Popover.Trigger>
              <Portal>
                <Popover.Positioner>
                  <Popover.Content class="history-popover">
                    <p class="history-header">Prédéfinis</p>
                    {#each encoder.outputDirPresets as dir}
                      <Popover.CloseTrigger
                        onclick={() => setOutputDir(dir)}
                        class="history-item {dir === encoder.outputDir
                          ? 'history-item--active'
                          : ''}"
                        title={dir}
                      >
                        <span class="history-item-path">{shortPath(dir)}</span>
                        {#if dir === encoder.outputDir}
                          <Check class="history-check" />
                        {/if}
                      </Popover.CloseTrigger>
                    {/each}
                  </Popover.Content>
                </Popover.Positioner>
              </Portal>
            </Popover>
          {:else}
            <button
              onclick={pickOutputDir}
              disabled={encoder.encoding}
              class="output-trigger output-trigger--empty"
              title="Choisir le dossier de sortie"
            >
              <span class="output-path-text output-path-text--placeholder"
                >Choisir un dossier…</span
              >
            </button>
          {/if}
        </div>

        <button
          onclick={pickOutputDir}
          data-tour="output-dir"
          disabled={encoder.encoding}
          class="output-browse-btn"
          title="Parcourir"
          aria-label="Choisir le dossier de sortie"
        >
          <FolderInput class="btn-icon" />
        </button>
      </div>
    </div>

    <div class="tb-sep" aria-hidden="true"></div>

    <!-- Extraction des sous-titres en cours : « Pause » + « Annuler » + « Suivant » -->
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
      <div class="tb-sep" aria-hidden="true"></div>
    {/if}

    <!-- Relance des échecs (à côté d'« Encoder » seulement s'il reste des fichiers prêts) -->
    {#if showRetrySide}
      <div class="tb-group">
        <button
          onclick={() => encoder.retryFailed()}
          class="tb-btn tb-wide tb-btn--warn"
          title="Relancer les {failedCount} fichier{failedCount > 1
            ? 's'
            : ''} en échec"
        >
          <RotateCcw class="tb-icon" />
          <span>Réessayer ({failedCount})</span>
        </button>
      </div>
      <div class="tb-sep" aria-hidden="true"></div>
    {/if}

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
            title="Ignorer ce fichier et passer au suivant"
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
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    overflow: hidden;
    container-type: inline-size;
  }

  /* ── Rangée unique ──────────────────────────── */
  .tb-actions {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 2px;
    padding: 3px 6px;
    background: var(--color-panel);
    --tb-slot: 106px; /* largeur d'un bouton d'action (tient « Encoder (999) ») */
  }

  .tb-group {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }

  .tb-sep {
    width: 1px;
    align-self: stretch;
    margin: 2px 4px;
    background: var(--color-border);
    flex-shrink: 0;
  }

  /* Bouton compact : icône et libellé sur une ligne */
  .tb-btn {
    display: inline-flex;
    flex-direction: row;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 24px;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    border: 1px solid transparent;
    background: transparent;
    color: var(--color-subtext);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    letter-spacing: 0.01em;
    white-space: nowrap;
    cursor: pointer;
    flex-shrink: 0;
    transition:
      background calc(0.12s * var(--motion-scale, 1)),
      border-color calc(0.12s * var(--motion-scale, 1)),
      color calc(0.12s * var(--motion-scale, 1)),
      opacity calc(0.12s * var(--motion-scale, 1));
  }
  .tb-btn:hover:not(:disabled) {
    background: var(--color-surface);
    border-color: var(--color-border);
    color: var(--color-text);
  }
  .tb-btn:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 1px;
  }
  .tb-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }
  :global(.tb-icon) {
    width: 13px;
    height: 13px;
    flex-shrink: 0;
  }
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
    background: var(--color-accent);
    border-color: var(--color-accent);
    color: var(--color-on-accent);
  }
  .tb-btn--primary:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-accent) 85%, #000);
    border-color: color-mix(in srgb, var(--color-accent) 85%, #000);
    color: var(--color-on-accent);
  }

  .tb-btn--warn {
    color: var(--color-warning);
  }
  .tb-btn--warn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-warning) 12%, transparent);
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

  /* ── Préréglage / sortie : absorbe l'espace libre ── */
  .tb-settings {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 6px;
    flex: 1 1 0;
    min-width: 0;
    padding: 0 2px;
  }

  .field-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--color-subtext);
    opacity: 0.7;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .preset-wrap,
  .output-field {
    box-sizing: border-box;
    height: 24px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-panel);
    overflow: hidden;
  }

  /* ── Préréglage ───────────────────────────────── */
  .preset-wrap {
    display: flex;
    align-items: stretch;
    flex: 1 1 0;
    min-width: 70px;
    max-width: 140px;
  }
  :global(.preset-trigger) {
    display: flex;
    align-items: center;
    gap: 5px;
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    line-height: 1;
    padding: 0 6px;
    border-radius: var(--radius-sm);
    border: none;
    background: transparent;
    color: var(--color-text);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    overflow: hidden;
    transition: background calc(0.12s * var(--motion-scale, 1));
  }
  :global(.preset-trigger:hover:not(:disabled)) {
    background: var(--color-panel);
  }
  :global(.preset-trigger:disabled) {
    opacity: 0.35;
    cursor: not-allowed;
  }
  /* Champ étroit + icône personnalisée : l'icône suffit (le nom est dans l'infobulle). */
  .preset-wrap { container-type: inline-size; }
  @container (max-width: 96px) {
    :global(.preset-trigger--icon) .preset-trigger-label,
    :global(.preset-trigger--icon) .preset-auto-tag { display: none; }
    :global(.preset-trigger--icon) { justify-content: center; }
  }
  .preset-trigger-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  :global(.preset-popover) {
    min-width: 260px;
    max-height: 380px;
    overflow-y: auto;
  }
  :global(.preset-item) {
    align-items: center;
  }
  .preset-item-text {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    flex: 1;
    gap: 2px;
    min-width: 0;
    overflow: hidden;
    text-align: left;
  }
  :global(.preset-mode-icon) {
    width: 13px;
    height: 13px;
    flex-shrink: 0;
    color: var(--color-accent);
  }
  :global(.preset-item-icon) {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    opacity: 0.7;
  }
  :global(.preset-item--active .preset-item-icon),
  :global(.history-item--active .preset-item-icon) {
    color: var(--color-accent);
    opacity: 1;
  }
  .preset-auto-tag {
    flex-shrink: 0;
    padding: 0 5px;
    border-radius: var(--r-ctl);
    font-size: var(--fs-2xs);
    font-weight: 600;
    line-height: 14px;
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 35%, transparent);
  }
  .preset-fallback,
  .preset-shortcut {
    margin: 0;
    padding: 4px 12px 6px;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
  }
  .preset-shortcut {
    margin-top: 4px;
    border-top: 1px solid var(--color-border);
    padding-top: 8px;
  }
  .preset-item-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .preset-item-hint {
    font-size: var(--fs-2xs);
    opacity: 0.6;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Icônes des champs : taille fixe pour ne pas gonfler la hauteur */
  :global(.chevron-icon) {
    width: 12px;
    height: 12px;
    flex-shrink: 0;
    margin-left: auto;
  }
  :global(.btn-icon) {
    width: 13px;
    height: 13px;
  }

  /* ── Output path ─────────────────────────────── */
  .output-field {
    display: flex;
    align-items: center;
    flex: 1 1 0;
    min-width: 80px;
    max-width: 180px;
  }
  .output-path-wrap {
    min-width: 0;
    flex: 1;
    overflow: hidden;
  }

  .output-trigger {
    box-sizing: border-box;
    height: 24px;
    line-height: 1;
    display: flex;
    align-items: center;
    flex-direction: row;
    gap: 3px;
    width: 100%;
    padding: 0 6px;
    border-radius: var(--radius-sm);
    border: none;
    background: transparent;
    cursor: pointer;
    transition: background calc(0.12s * var(--motion-scale, 1));
    min-width: 0;
    overflow: hidden;
  }

  .output-trigger:hover:not(:disabled) {
    background: var(--color-panel);
  }

  .output-trigger:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .output-path-text {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    direction: rtl;
    text-align: left;
    flex: 1;
    min-width: 0;
  }

  .output-path-text--placeholder {
    color: var(--color-subtext);
    opacity: 0.6;
    font-style: italic;
    direction: ltr;
  }

  .output-browse-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    align-self: stretch;
    padding: 0 5px;
    border-radius: var(--radius-sm);
    border: none;
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    transition:
      background calc(0.12s * var(--motion-scale, 1)),
      color calc(0.12s * var(--motion-scale, 1));
    flex-shrink: 0;
  }

  .output-browse-btn:hover:not(:disabled) {
    background: var(--color-panel);
    color: var(--color-text);
  }

  .output-browse-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  /* ── Écran réduit : les libellés restent toujours visibles, seuls les champs rétrécissent ── */
  @container (max-width: 680px) {
    .tb-actions {
      --tb-slot: 94px;
    }
    .tb-wide {
      padding: 0 6px;
    }
    .preset-wrap {
      min-width: 60px;
      max-width: 110px;
    }
    .output-field {
      min-width: 70px;
      max-width: 140px;
    }
  }

  /* ── History popover ─────────────────────────── */
  :global(.history-popover) {
    min-width: 240px;
    z-index: 30;
    border-radius: var(--radius-sm);
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18);
    padding: 4px 0;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
  }

  :global(.history-header) {
    padding: 4px 12px 6px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--color-subtext);
    opacity: 0.6;
    border-bottom: 1px solid var(--color-border);
    margin-bottom: 2px;
  }

  :global(.history-item) {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    padding: 6px 12px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-text);
    text-align: left;
    background: transparent;
    border: none;
    cursor: pointer;
    gap: 8px;
    transition: background calc(0.1s * var(--motion-scale, 1));
  }

  :global(.history-item:hover) {
    background: color-mix(in srgb, var(--color-accent) 8%, var(--color-panel));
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

<script lang="ts">
  import { invoke }              from "@tauri-apps/api/core";
  import { save, open }          from "@tauri-apps/plugin-dialog";
  import { writeTextFile, readTextFile } from "@tauri-apps/plugin-fs";
  import { Download, Upload, CheckCircle, XCircle, Eye, EyeOff } from "@lucide/svelte";
  import { encoder }             from "$lib/stores/encoder.svelte";
  import { prefs }               from "$lib/stores/prefs/prefs.store.svelte";

  // ── Props ──────────────────────────────────────────────────────────────────
  interface Props {
    /** Appelé après un import réussi pour recharger Settings */
    onImported?: () => void;
  }
  let { onImported }: Props = $props();

  // ── État ───────────────────────────────────────────────────────────────────
  type Status = "idle" | "loading" | "ok" | "error";

  let exportStatus  = $state<Status>("idle");
  let importStatus  = $state<Status>("idle");
  let statusMsg     = $state("");
  let previewJson   = $state<string | null>(null);
  let showToken     = $state(false);
  let importPreview = $state<null | {
    exported_at: string;
    schema_version: number;
    ffmpeg_path: string;
    output_dir_presets: string[];
    default_output_dir: string;
    tag_order: string[];
    discord_token_set: boolean;
    discord_token_masked: string;
  }>(null);
  let pendingImportJson = $state<string | null>(null);
  // Presets audio custom lus dans le fichier (absents des anciens exports → undefined)
  let pendingAudioPresets: unknown = undefined;
  // Presets d'encodage custom lus dans le fichier
  let pendingEncodePresets: unknown = undefined;

  // ── Helpers ────────────────────────────────────────────────────────────────

  function maskToken(token: string): string {
    if (!token) return "—";
    if (token.length <= 8) return "•".repeat(token.length);
    return token.slice(0, 4) + "•".repeat(Math.max(token.length - 8, 4)) + token.slice(-4);
  }

  function formatDate(iso: string): string {
    try {
      return new Date(iso).toLocaleString("fr-FR", {
        day: "2-digit", month: "2-digit", year: "numeric",
        hour: "2-digit", minute: "2-digit"
      });
    } catch { return iso; }
  }

  function flashStatus(which: "export" | "import", s: Status, msg: string) {
    statusMsg = msg;
    if (which === "export") exportStatus = s;
    else importStatus = s;
    if (s === "ok" || s === "error") {
      setTimeout(() => {
        if (which === "export") exportStatus = "idle";
        else importStatus = "idle";
        statusMsg = "";
      }, 4000);
    }
  }

  // ── Export ─────────────────────────────────────────────────────────────────

  async function handleExport() {
    exportStatus = "loading";
    try {
      // Le backend ne connaît pas les presets audio custom (stockés en localStorage) :
      // on les injecte dans le JSON exporté.
      const exported = JSON.parse(await invoke<string>("export_config"));
      exported.audio_presets = prefs.exportCustomAudioPresets();
      exported.encode_presets = prefs.exportCustomEncodePresets();
      const json = JSON.stringify(exported, null, 2);

      // Dialogue de sauvegarde natif
      const filePath = await save({
        defaultPath: `rencodex-config-${new Date().toISOString().slice(0, 10)}.json`,
        filters: [{ name: "Config JSON", extensions: ["json"] }],
      });

      if (!filePath) {
        exportStatus = "idle";
        return;
      }

      await writeTextFile(filePath, json);
      flashStatus("export", "ok", "Configuration exportée avec succès !");
      encoder.log(`Config exportée → ${filePath}`, "success");
    } catch (e) {
      flashStatus("export", "error", `Erreur export : ${e}`);
      encoder.log(`Erreur export config : ${e}`, "error");
    }
  }

  // ── Import — étape 1 : choisir le fichier & prévisualiser ─────────────────

  async function handleImportPick() {
    importStatus = "loading";
    importPreview = null;
    pendingImportJson = null;
    showToken = false;

    try {
      const filePath = await open({
        filters: [{ name: "Config JSON", extensions: ["json"] }],
        multiple: false,
      });
      if (!filePath || typeof filePath !== "string") {
        importStatus = "idle";
        return;
      }

      const json = await readTextFile(filePath);
      const parsed = JSON.parse(json);

      // Validation minimale avant aperçu
      if (!parsed.schema_version || !parsed.app_config || !parsed.encoding_prefs) {
        flashStatus("import", "error", "Fichier invalide — ce n'est pas un export RencodeX.");
        return;
      }

      const token = parsed.app_config?.discord_bot_token ?? "";
      importPreview = {
        exported_at:          parsed.exported_at ?? "—",
        schema_version:       parsed.schema_version,
        ffmpeg_path:          parsed.app_config?.ffmpeg_path ?? "—",
        output_dir_presets:   parsed.app_config?.output_dir_presets ?? [],
        default_output_dir:   parsed.app_config?.default_output_dir ?? "",
        tag_order:            parsed.encoding_prefs?.tag_order ?? [],
        discord_token_set:    token.length > 0,
        discord_token_masked: maskToken(token),
      };
      pendingImportJson = json;
      pendingAudioPresets = parsed.audio_presets;
      pendingEncodePresets = parsed.encode_presets;
      importStatus = "idle";
    } catch (e) {
      flashStatus("import", "error", `Erreur lecture fichier : ${e}`);
    }
  }

  // ── Import — étape 2 : confirmer ──────────────────────────────────────────

  async function confirmImport() {
    if (!pendingImportJson) return;
    importStatus = "loading";
    try {
      await invoke("import_config", { json: pendingImportJson });
      // Restaurer les presets audio custom (localStorage) seulement si l'export les contient
      if (pendingAudioPresets !== undefined) {
        prefs.importCustomAudioPresets(pendingAudioPresets);
      }
      if (pendingEncodePresets !== undefined) {
        prefs.importCustomEncodePresets(pendingEncodePresets);
      }
      // Recharger les prefs dans le store frontend
      await prefs.load();
      importPreview = null;
      pendingImportJson = null;
      pendingAudioPresets = undefined;
      pendingEncodePresets = undefined;
      flashStatus("import", "ok", "Configuration importée et appliquée !");
      encoder.log("Config importée avec succès.", "success");
      onImported?.();
    } catch (e) {
      flashStatus("import", "error", `Erreur import : ${e}`);
      encoder.log(`Erreur import config : ${e}`, "error");
    }
  }

  function cancelImport() {
    importPreview = null;
    pendingImportJson = null;
    pendingAudioPresets = undefined;
    pendingEncodePresets = undefined;
    importStatus = "idle";
  }
</script>

<!-- ── Export ──────────────────────────────────────────────────────────────── -->
<section class="transfer-section">
  <div class="section-header">
    <span class="section-title">Exporter la configuration</span>
    <span class="section-desc">
      Crée un fichier JSON transportable (presets audio, ordre des tags, chemins, token Discord).
    </span>
  </div>

  <div class="action-row">
    <button
      class="transfer-btn transfer-btn--export"
      onclick={handleExport}
      disabled={exportStatus === "loading"}
    >
      {#if exportStatus === "loading"}
        <span class="spinner" aria-hidden="true"></span>
        Export en cours…
      {:else}
        <Download class="w-3.5 h-3.5" />
        Exporter config
      {/if}
    </button>

    {#if exportStatus === "ok"}
      <span class="status-badge status-badge--ok">
        <CheckCircle class="w-3 h-3" /> {statusMsg}
      </span>
    {:else if exportStatus === "error"}
      <span class="status-badge status-badge--error">
        <XCircle class="w-3 h-3" /> {statusMsg}
      </span>
    {/if}
  </div>
</section>

<div class="divider"></div>

<!-- ── Import ──────────────────────────────────────────────────────────────── -->
<section class="transfer-section">
  <div class="section-header">
    <span class="section-title">Importer une configuration</span>
    <span class="section-desc">
      Charge un export JSON RencodeX et remplace la configuration actuelle.
    </span>
  </div>

  {#if !importPreview}
    <div class="action-row">
      <button
        class="transfer-btn transfer-btn--import"
        onclick={handleImportPick}
        disabled={importStatus === "loading"}
      >
        {#if importStatus === "loading"}
          <span class="spinner" aria-hidden="true"></span>
          Lecture…
        {:else}
          <Upload class="w-3.5 h-3.5" />
          Choisir un fichier…
        {/if}
      </button>

      {#if importStatus === "ok"}
        <span class="status-badge status-badge--ok">
          <CheckCircle class="w-3 h-3" /> {statusMsg}
        </span>
      {:else if importStatus === "error"}
        <span class="status-badge status-badge--error">
          <XCircle class="w-3 h-3" /> {statusMsg}
        </span>
      {/if}
    </div>
  {:else}
    <!-- Aperçu avant confirmation -->
    <div class="preview-card">
      <div class="preview-header">
        <span class="preview-label">Aperçu de l'import</span>
        <span class="preview-meta">
          Exporté le {formatDate(importPreview.exported_at)}
          · Schéma v{importPreview.schema_version}
        </span>
      </div>

      <dl class="preview-fields">
        <div class="field-row">
          <dt>FFmpeg</dt>
          <dd class="field-mono">{importPreview.ffmpeg_path}</dd>
        </div>

        <div class="field-row">
          <dt>Chemins de sortie</dt>
          <dd>
            {#if importPreview.output_dir_presets.length > 0}
              {#each importPreview.output_dir_presets as p}
                <span class="tag">{p}</span>
              {/each}
            {:else}
              <span class="field-empty">aucun preset</span>
            {/if}
          </dd>
        </div>

        <div class="field-row">
          <dt>Dossier par défaut</dt>
          <dd class="field-mono">
            {importPreview.default_output_dir || "aucun (Téléchargements)"}
          </dd>
        </div>

        <div class="field-row">
          <dt>Ordre des tags</dt>
          <dd class="field-tags">
            {#each importPreview.tag_order as tag}
              <span class="tag">{tag}</span>
            {/each}
          </dd>
        </div>

        <div class="field-row">
          <dt>Token Discord</dt>
          <dd class="field-token">
            {#if importPreview.discord_token_set}
              <span class="field-mono">
                {showToken ? importPreview.discord_token_masked : "•".repeat(24)}
              </span>
              <button
                class="icon-btn"
                onclick={() => (showToken = !showToken)}
                aria-label={showToken ? "Masquer le token" : "Afficher le token"}
              >
                {#if showToken}
                  <EyeOff class="w-3 h-3" />
                {:else}
                  <Eye class="w-3 h-3" />
                {/if}
              </button>
            {:else}
              <span class="field-empty">non défini</span>
            {/if}
          </dd>
        </div>
      </dl>

      <p class="preview-warning">
        ⚠ Cette action remplacera toutes vos préférences actuelles.
      </p>

      <div class="preview-actions">
        <button class="confirm-btn" onclick={confirmImport} disabled={importStatus === "loading"}>
          {#if importStatus === "loading"}
            <span class="spinner" aria-hidden="true"></span>
            Application…
          {:else}
            <CheckCircle class="w-3.5 h-3.5" />
            Confirmer l'import
          {/if}
        </button>
        <button class="cancel-btn" onclick={cancelImport}>
          Annuler
        </button>
      </div>
    </div>
  {/if}
</section>

<style>
  /* ── Layout ───────────────────────────────────────────────────────────────── */

  .transfer-section {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 20px 0;
  }

  .divider {
    height: 1px;
    background: var(--color-border);
    margin: 0;
  }

  /* ── Section header ───────────────────────────────────────────────────────── */

  .section-header {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .section-title {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-sm);
    font-weight: 600;
    color: var(--color-text);
  }

  .section-desc {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    line-height: 1.5;
  }

  /* ── Action row ───────────────────────────────────────────────────────────── */

  .action-row {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
  }

  /* ── Buttons ──────────────────────────────────────────────────────────────── */

  .transfer-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 14px;
    border-radius: var(--radius-sm);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 500;
    cursor: pointer;
    border: 1px solid;
    transition: background 0.15s, border-color 0.15s, opacity 0.15s;
  }

  .transfer-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .transfer-btn--export {
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 30%, transparent);
    color: var(--color-accent);
  }
  .transfer-btn--export:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-accent) 20%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 45%, transparent);
  }

  .transfer-btn--import {
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 30%, transparent);
    color: var(--color-accent);
  }
  .transfer-btn--import:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-accent) 20%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 45%, transparent);
  }

  /* ── Status badge ─────────────────────────────────────────────────────────── */

  .status-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 500;
    padding: 4px 8px;
    border-radius: var(--radius-sm);
  }

  .status-badge--ok {
    background: color-mix(in srgb, var(--color-success) 12%, transparent);
    color: var(--color-success);
    border: 1px solid color-mix(in srgb, var(--color-success) 30%, transparent);
  }

  .status-badge--error {
    background: color-mix(in srgb, var(--color-danger) 12%, transparent);
    color: var(--color-danger);
    border: 1px solid color-mix(in srgb, var(--color-danger) 30%, transparent);
  }

  /* ── Preview card ─────────────────────────────────────────────────────────── */

  .preview-card {
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md, 8px);
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .preview-header {
    display: flex;
    align-items: baseline;
    gap: 10px;
    flex-wrap: wrap;
  }

  .preview-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--color-text);
  }

  .preview-meta {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
  }

  /* ── Preview fields ───────────────────────────────────────────────────────── */

  .preview-fields {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
  }

  .field-row {
    display: grid;
    grid-template-columns: 130px 1fr;
    gap: 8px;
    align-items: start;
  }

  .field-row dt {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    padding-top: 2px;
  }

  .field-row dd {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-text);
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    align-items: center;
  }

  .field-mono {
    font-size: var(--fs-xs);
    color: var(--color-accent);
    word-break: break-all;
  }

  .field-empty {
    color: var(--color-subtext2);
    font-style: italic;
  }

  .field-token {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  /* ── Tags ─────────────────────────────────────────────────────────────────── */

  .tag {
    display: inline-block;
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 20%, transparent);
    color: var(--color-accent);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    padding: 2px 6px;
    border-radius: 3px;
  }

  /* ── Icon button (eye toggle) ─────────────────────────────────────────────── */

  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    border: 1px solid var(--color-border);
    border-radius: 4px;
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    transition: background 0.12s, color 0.12s;
  }

  .icon-btn:hover {
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
    color: var(--color-accent);
  }

  /* ── Warning ──────────────────────────────────────────────────────────────── */

  .preview-warning {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-warning);
    background: color-mix(in srgb, var(--color-warning) 8%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-warning) 25%, transparent);
    border-radius: var(--radius-sm);
    padding: 7px 10px;
    margin: 0;
  }

  /* ── Confirm / Cancel ─────────────────────────────────────────────────────── */

  .preview-actions {
    display: flex;
    gap: 8px;
  }

  .confirm-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 14px;
    border-radius: var(--radius-sm);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 500;
    cursor: pointer;
    border: 1px solid color-mix(in srgb, var(--color-success) 35%, transparent);
    background: color-mix(in srgb, var(--color-success) 12%, transparent);
    color: var(--color-success);
    transition: background 0.15s;
  }

  .confirm-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-success) 22%, transparent);
  }

  .confirm-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .cancel-btn {
    display: inline-flex;
    align-items: center;
    padding: 7px 14px;
    border-radius: var(--radius-sm);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    cursor: pointer;
    border: 1px solid var(--color-border);
    background: transparent;
    color: var(--color-subtext);
    transition: background 0.15s, color 0.15s;
  }

  .cancel-btn:hover {
    background: color-mix(in srgb, var(--color-border) 40%, transparent);
    color: var(--color-text);
  }

  /* ── Spinner ──────────────────────────────────────────────────────────────── */

  .spinner {
    display: inline-block;
    width: 11px;
    height: 11px;
    border: 1.5px solid color-mix(in srgb, currentColor 30%, transparent);
    border-top-color: currentColor;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }
</style>
<script lang="ts">
  import { TabView } from "$components/base";
  import { WINDOW_TABS } from "$lib/ui/windowTabs";
  import Loader from "$components/Loader.svelte";
  import { tick, onMount }        from "svelte";
  import { invoke }              from "@tauri-apps/api/core";
  import { save, open }          from "@tauri-apps/plugin-dialog";
  import { writeTextFile, readTextFile } from "@tauri-apps/plugin-fs";
  import { Download, Upload, CheckCircle, XCircle, TriangleAlert } from "@lucide/svelte";
  import { encoder }             from "$lib/stores/encoder.svelte";
  import { prefs }               from "$lib/stores/prefs/prefs.store.svelte";
  import { shortcutsStore, DEFAULTS as SHORTCUT_DEFAULTS } from "$lib/stores/prefs/shortcuts.store.svelte";
  import { theme }               from "$lib/stores/appearance/theme.svelte";
  import { appearance }          from "$lib/stores/appearance/appearance.svelte";
  import { extraction }          from "$lib/stores/extraction/extraction.store.svelte";
  import { columnsStore }        from "$lib/fileTable/columns.store.svelte";
  import { tableView }           from "$lib/fileTable/tableView.store.svelte";
  import { sidebar }             from "$lib/stores/app/sidebar.svelte";
  import { buildExportJson, createBackup, getBackupsDir } from "$lib/stores/prefs/backup";
  import { takeImportHandoff } from "$lib/stores/app/importHandoff";
  import {
    SCHEMA_VERSION, STRATEGIES,
    checkExportFile, hasPlainToken, readUiData, buildSectionPreviews, defaultSelection,
    isBackendSection, filterExport,
    type ConflictStrategy, type SectionId, type SectionPreview,
  } from "$lib/stores/prefs/configTransfer";

  // ── Props ──────────────────────────────────────────────────────────────────
  interface Props {
    /** Appelé après un import réussi pour recharger Settings */
    onImported?: () => void;
  }
  let { onImported }: Props = $props();

  // ── État ───────────────────────────────────────────────────────────────────
  type Status = "idle" | "loading" | "ok" | "error";

  /** Onglet affiché : « Importer » s'active quand un fichier est choisi ou qu'une sauvegarde est restaurée (l'aperçu d'import s'y trouve). */
  let tab = $state<string>(WINDOW_TABS["settings-transfer"][0].id);

  let exportStatus  = $state<Status>("idle");
  let importStatus  = $state<Status>("idle");
  let statusMsg     = $state("");

  /** Contenu brut du fichier choisi (envoyé tel quel au backend à la confirmation). */
  let pendingImportJson = $state<string | null>(null);
  let pendingParsed: Record<string, any> | null = null;
  let importMeta = $state<null | { exported_at: string; schema_version: number; plainToken: boolean }>(null);
  let previews   = $state<SectionPreview[]>([]);
  let selected   = $state<Record<string, boolean>>({});
  let strategy   = $state<ConflictStrategy>("rename");

  // Export : aperçu des sections avant écriture du fichier
  let exportFull      = $state<Record<string, any> | null>(null);
  let exportPreviews  = $state<SectionPreview[]>([]);
  let exportSelected  = $state<Record<string, boolean>>({});
  const exportCount   = $derived(exportPreviews.filter((p) => exportSelected[p.id]).length);

  const SHORTCUT_IDS = new Set<string>(SHORTCUT_DEFAULTS.map((d) => d.id));

  const selectedCount = $derived(previews.filter((p) => selected[p.id]).length);
  const presetsSelected = $derived(!!selected["audio_presets"] || !!selected["encode_presets"]);
  const replaceSelected = $derived(presetsSelected && strategy === "replace");

  // ── Helpers ────────────────────────────────────────────────────────────────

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

  function resetImportState() {
    importMeta = null;
    pendingImportJson = null;
    pendingParsed = null;
    previews = [];
    selected = {};
    strategy = "rename";
  }

  // ── Export ─────────────────────────────────────────────────────────────────

  /** Étape 1 : construit l'export complet et ouvre la sélection des sections. */
  async function handleExport() {
    exportStatus = "loading";
    try {
      // Même construction que les sauvegardes automatiques (cf. backup.ts).
      const full = JSON.parse(await buildExportJson());
      exportPreviews = buildSectionPreviews(full, { audioPresets: [], encodePresets: [] }, SHORTCUT_IDS);
      exportSelected = defaultSelection(exportPreviews);
      exportFull = full;
      exportStatus = "idle";
    } catch (e) {
      flashStatus("export", "error", `Erreur export : ${e}`);
      encoder.log(`Erreur export config : ${e}`, "error");
    }
  }

  function cancelExport() {
    exportFull = null;
    exportPreviews = [];
    exportSelected = {};
    exportStatus = "idle";
  }

  function setAllExport(value: boolean) {
    for (const p of exportPreviews) if (p.available) exportSelected[p.id] = value;
  }

  /** Étape 2 : écrit le fichier avec uniquement les sections cochées. */
  async function confirmExport() {
    if (!exportFull || exportCount === 0) return;
    exportStatus = "loading";
    try {
      const keep = new Set(exportPreviews.filter((p) => exportSelected[p.id]).map((p) => p.id as SectionId));
      const json = JSON.stringify(filterExport(exportFull, keep), null, 2);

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
      cancelExport();
      flashStatus("export", "ok", "Configuration exportée avec succès !");
      encoder.log(`Config exportée (${keep.size} section(s)) → ${filePath}`, "success");
    } catch (e) {
      flashStatus("export", "error", `Erreur export : ${e}`);
      encoder.log(`Erreur export config : ${e}`, "error");
    }
  }

  // ── Import — étape 1 : choisir le fichier & prévisualiser ─────────────────

  async function handleImportPick() {
    importStatus = "loading";
    resetImportState();

    try {
      const filePath = await open({
        defaultPath: await getBackupsDir(), // sauvegardes automatiques à portée de main
        filters: [{ name: "Config JSON", extensions: ["json"] }],
        multiple: false,
      });
      if (!filePath || typeof filePath !== "string") {
        importStatus = "idle";
        return;
      }

      await prepareImport(await readTextFile(filePath));
    } catch (e) {
      flashStatus("import", "error", `Erreur lecture fichier : ${e}`);
    }
  }

  /**
   * Analyse un export JSON (fichier choisi ou sauvegarde automatique) et ouvre l'aperçu
   * d'import. Retourne `false` (message affiché) si le contenu n'est pas exploitable.
   */
  async function prepareImport(json: string): Promise<boolean> {
    resetImportState();
    let raw: unknown;
    try { raw = JSON.parse(json); }
    catch { flashStatus("import", "error", "Fichier invalide — JSON illisible."); return false; }

    const check = checkExportFile(raw);
    if (!check.ok) {
      flashStatus("import", "error", check.error);
      return false;
    }

    previews = buildSectionPreviews(
      check.parsed,
      {
        audioPresets:  prefs.customAudioPresets,
        encodePresets: prefs.customPresets,
      },
      SHORTCUT_IDS,
    );
    selected = defaultSelection(previews);
    importMeta = {
      exported_at:    check.parsed.exported_at ?? "—",
      schema_version: check.version,
      plainToken:     hasPlainToken(check.parsed),
    };
    pendingParsed = check.parsed;
    pendingImportJson = json;
    importStatus = "idle";

    // L'aperçu d'import vit dans l'onglet « Importer » (le panneau est monté mais caché ailleurs) : on y bascule
    // — quel que soit l'onglet d'où vient l'appel (fichier choisi, sauvegarde restaurée) — puis on l'amène à l'écran.
    tab = WINDOW_TABS["settings-transfer"][1].id;
    await tick();
    document.querySelector(".preview-card")?.scrollIntoView({ behavior: "smooth", block: "center" });
    return true;
  }

  // « Restaurer » (fenêtre Sauvegardes) dépose le JSON dans `importHandoff` puis ouvre cette fenêtre : on affiche l'aperçu d'import.
  onMount(() => {
    const json = takeImportHandoff();
    if (json === null) return;
    void prepareImport(json).then((ok) => {
      if (ok === false) flashStatus("import", "error", "Cette sauvegarde n'est pas exploitable.");
    });
  });

  // ── Import — étape 2 : confirmer ──────────────────────────────────────────

  async function confirmImport() {
    if (!pendingImportJson || !pendingParsed || selectedCount === 0) return;
    importStatus = "loading";
    try {
      const ids = previews.filter((p) => selected[p.id]).map((p) => p.id as SectionId);
      const backendIds = ids.filter(isBackendSection);
      const ui = readUiData(pendingParsed);
      const notes: string[] = [];

      // Filet de sécurité : sauvegarde de l'état actuel avant d'écraser quoi que ce soit
      // (écrit aussi les préférences en attente). Un échec est journalisé, pas bloquant.
      await createBackup("pre-import");

      // Écrire d'abord les préférences en attente (debounce) : le backend fusionne
      // l'import par-dessus le fichier actuel.
      await prefs.flush();

      // 1) Sections backend (config, naming, langues, listes de nommage…)
      if (backendIds.length > 0) {
        await invoke("import_config", { json: pendingImportJson, sections: backendIds });
      }
      // Recharger les prefs backend dans le store AVANT de fusionner les presets,
      // sinon le prochain flush écraserait l'import avec l'ancien état en mémoire.
      await prefs.load();

      // 2) Presets audio (backend via le store, avec stratégie de conflit)
      if (ids.includes("audio_presets") && ui.audioPresets) {
        const r = await prefs.importCustomAudioPresets(ui.audioPresets, strategy);
        notes.push(`presets audio : ${r.added} ajouté(s), ${r.overwritten} écrasé(s), ${r.renamed} renommé(s)`);
      }

      // 3) Presets d'encodage (localStorage)
      if (ids.includes("encode_presets")) {
        const r = prefs.importEncodeConfig(
          {
            presets:         ui.encodePresets,
            hidden:          ui.builtinHidden,
            overrides:       ui.builtinOverrides,
            defaultPresetId: ui.defaultPresetId,
          },
          strategy,
        );
        notes.push(`presets d'encodage : ${r.added} ajouté(s), ${r.overwritten} écrasé(s), ${r.renamed} renommé(s)`);
      }

      // Le marqueur « préréglage actif » suit les réglages d'encodage qu'il décrit.
      // Appliqué après les presets : l'id doit exister pour être retenu.
      if (ids.includes("naming_encoding") && ui.activePresetId !== undefined) {
        prefs.restoreActivePreset(ui.activePresetId);
      }

      // 4) Raccourcis, thème & apparence
      if (ids.includes("shortcuts") && ui.shortcuts) shortcutsStore.importOverrides(ui.shortcuts);
      if (ids.includes("appearance")) {
        if (ui.appearance) appearance.importSettings(ui.appearance);
        if (ui.theme) theme.applyCombo({ id: "imported", label: "Importé", ...ui.theme });
      }

      // 5) Espace de travail : options d'extraction, colonnes masquées, tri et largeurs, barre latérale
      if (ids.includes("workspace")) {
        if (ui.extraction) extraction.importOptions(ui.extraction);
        if (ui.hiddenColumns) columnsStore.set(ui.hiddenColumns);
        if (ui.tableView) tableView.set(ui.tableView);
        if (ui.sidebarCollapsed !== undefined) sidebar.set(ui.sidebarCollapsed);
      }

      await prefs.flush();
      resetImportState();
      encoder.log(`Config importée (${ids.length} section(s))${notes.length ? " — " + notes.join(" ; ") : ""}.`, "success");
      onImported?.();

      // Redémarrage : tous les stores repartent de la config importée (navigation,
      // thème, listes de nommage…). Pas pendant un encodage / une extraction : le
      // redémarrage les tuerait — l'utilisateur redémarre alors lui-même.
      if (encoder.encoding || encoder.extractingSubs) {
        flashStatus("import", "ok", "Configuration importée. Redémarrez l'application pour tout appliquer.");
      } else {
        flashStatus("import", "ok", "Configuration importée — redémarrage…");
        await new Promise((r) => setTimeout(r, 800)); // laisse lire le message
        try {
          await invoke("restart_app");
        } catch {
          window.location.reload(); // hors Tauri / permission absente
        }
      }
    } catch (e) {
      flashStatus("import", "error", `Erreur import : ${e}`);
      encoder.log(`Erreur import config : ${e}`, "error");
    }
  }

  function cancelImport() {
    resetImportState();
    importStatus = "idle";
  }
</script>

{#snippet tabExport()}
<!-- ── Export ──────────────────────────────────────────────────────────────── -->
<section class="transfer-section">
  <div class="section-header">
    <span class="section-title">Exporter la configuration</span>
    <span class="section-desc">
      Crée un fichier JSON transportable : presets audio et d'encodage (avec leurs icônes),
      réglages de nommage, langues, raccourcis, thème et apparence, options d'extraction,
      colonnes masquées, tri et largeurs des colonnes du tableau, barre latérale, préréglage
      actif, sources, providers, tags techniques, groupes, réglages Discord. Vous choisissez, section par section, ce qui est exporté. Le token Discord
      n'est jamais inclus.
    </span>
  </div>

  {#if !exportFull}
    <div class="action-row">
      <button
        class="transfer-btn transfer-btn--export"
        onclick={handleExport}
        disabled={exportStatus === "loading"}
      >
        {#if exportStatus === "loading"}
          <Loader size={11} />
          Préparation…
        {:else}
          <Download class="w-3.5 h-3.5" />
          Exporter config…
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
  {:else}
    <div class="preview-card">
      <div class="preview-header">
        <span class="preview-label">Contenu de l'export</span>
        <button type="button" class="link-btn" onclick={() => setAllExport(true)}>Tout cocher</button>
        <button type="button" class="link-btn" onclick={() => setAllExport(false)}>Tout décocher</button>
      </div>

      <ul class="section-list">
        {#each exportPreviews as p (p.id)}
          <li class="section-item" class:section-item--off={!p.available}>
            <label class="section-check">
              <input type="checkbox" bind:checked={exportSelected[p.id]} disabled={!p.available} />
              <span class="section-name">{p.label}</span>
              <span class="section-summary" class:field-empty={!p.available}>{p.summary}</span>
            </label>
            {#if p.hint && p.available}
              <span class="section-hint">{p.hint}</span>
            {/if}
          </li>
        {/each}
      </ul>

      {#if exportSelected["paths"]}
        <p class="preview-warning">
          <TriangleAlert class="w-3 h-3 inline-block" />
          Les chemins locaux (FFmpeg, dossiers de sortie) sont propres à cet ordinateur : évitez de les
          inclure si vous partagez le fichier.
        </p>
      {/if}

      <p class="preview-meta">
        {exportCount} section{exportCount > 1 ? "s" : ""} sélectionnée{exportCount > 1 ? "s" : ""}.
        Le token Discord n'est jamais inclus.
      </p>

      <div class="preview-actions">
        <button
          class="confirm-btn"
          onclick={confirmExport}
          disabled={exportStatus === "loading" || exportCount === 0}
        >
          {#if exportStatus === "loading"}
            <Loader size={11} />
            Export en cours…
          {:else}
            <Download class="w-3.5 h-3.5" />
            Exporter la sélection
          {/if}
        </button>
        <button class="cancel-btn" onclick={cancelExport}>Annuler</button>
        {#if exportStatus === "error"}
          <span class="status-badge status-badge--error">
            <XCircle class="w-3 h-3" /> {statusMsg}
          </span>
        {/if}
      </div>
    </div>
  {/if}
</section>
{/snippet}

{#snippet tabImport()}
<!-- ── Import ──────────────────────────────────────────────────────────────── -->
<section class="transfer-section">
  <div class="section-header">
    <span class="section-title">Importer une configuration</span>
    <span class="section-desc">
      Charge un export JSON RencodeX. Vous choisissez, section par section, ce qui est appliqué.
    </span>
  </div>

  {#if !importMeta}
    <div class="action-row">
      <button
        class="transfer-btn transfer-btn--import"
        onclick={handleImportPick}
        disabled={importStatus === "loading"}
      >
        {#if importStatus === "loading"}
          <Loader size={11} />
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
          Exporté le {formatDate(importMeta.exported_at)}
          · Schéma v{importMeta.schema_version}
        </span>
      </div>

      {#if importMeta.schema_version < SCHEMA_VERSION}
        <p class="preview-note">
          Ancien export (schéma v{importMeta.schema_version}) : les sections absentes du fichier
          sont grisées et vos réglages actuels correspondants ne sont pas modifiés.
        </p>
      {/if}

      {#if importMeta.plainToken}
        <p class="preview-warning">
          <TriangleAlert class="w-3 h-3 inline-block" />
          Ce fichier contient un token Discord en clair. Il sera ignoré (le token de cet ordinateur est
          conservé) — pensez à le régénérer et à supprimer ce fichier.
        </p>
      {/if}

      <ul class="section-list">
        {#each previews as p (p.id)}
          <li class="section-item" class:section-item--off={!p.available}>
            <label class="section-check">
              <input
                type="checkbox"
                bind:checked={selected[p.id]}
                disabled={!p.available}
              />
              <span class="section-name">{p.label}</span>
              <span class="section-summary" class:field-empty={!p.available}>{p.summary}</span>
            </label>
            {#if p.hint && p.available}
              <span class="section-hint">{p.hint}</span>
            {/if}
          </li>
        {/each}
      </ul>

      {#if presetsSelected}
        <fieldset class="strategy">
          <legend>Presets du même nom</legend>
          {#each STRATEGIES as st (st.id)}
            <label class="strategy-opt">
              <input type="radio" name="conflict-strategy" value={st.id} bind:group={strategy} />
              <span class="strategy-label">{st.label}</span>
              <span class="strategy-desc">{st.desc}</span>
            </label>
          {/each}
        </fieldset>
      {/if}

      {#if replaceSelected}
        <p class="preview-warning">
          <TriangleAlert class="w-3 h-3 inline-block" />
          « Tout remplacer » supprime vos presets personnalisés actuels qui ne sont pas dans le fichier.
        </p>
      {/if}

      <p class="preview-meta">
        {selectedCount} section{selectedCount > 1 ? "s" : ""} sélectionnée{selectedCount > 1 ? "s" : ""}.
      </p>

      <div class="preview-actions">
        <button
          class="confirm-btn"
          onclick={confirmImport}
          disabled={importStatus === "loading" || selectedCount === 0}
        >
          {#if importStatus === "loading"}
            <Loader size={11} />
            Application…
          {:else}
            <CheckCircle class="w-3.5 h-3.5" />
            Importer la sélection
          {/if}
        </button>
        <button class="cancel-btn" onclick={cancelImport}>
          Annuler
        </button>
        {#if importStatus === "error"}
          <span class="status-badge status-badge--error">
            <XCircle class="w-3 h-3" /> {statusMsg}
          </span>
        {/if}
      </div>
    </div>
  {/if}
</section>
{/snippet}

<TabView
  label="Transfert de configuration"
  bind:active={tab}
  tabs={[
    { ...WINDOW_TABS["settings-transfer"][0], content: tabExport },
    { ...WINDOW_TABS["settings-transfer"][1], content: tabImport },
  ]}
/>

<style>
  /* ── Layout ───────────────────────────────────────────────────────────────── */

  .transfer-section {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 18px 20px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
  }


  /* ── Section header ───────────────────────────────────────────────────────── */

  .section-header {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .section-title {
    display: flex;
    align-items: center;
    gap: 9px;
    font-size: var(--fs-md);
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--color-text);
  }
  .section-title::before { content: ""; width: 3px; height: 14px; border-radius: 1px; background: var(--color-accent); }

  .section-desc {
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    line-height: 1.55;
    max-width: 560px;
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
    padding: 7px 16px;
    border-radius: var(--radius-sm);
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs);
    font-weight: 500;
    border: 1px solid;
    transition: background calc(0.15s * var(--motion-scale, 1)), border-color calc(0.15s * var(--motion-scale, 1)), opacity calc(0.15s * var(--motion-scale, 1));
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
    font-family: var(--font-ui), sans-serif;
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
    background: var(--color-field, var(--color-panel));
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
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--color-text);
  }

  .preview-meta {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
  }

  .link-btn {
    margin-left: auto;
    padding: 0;
    border: none;
    background: transparent;
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-2xs);
    color: var(--color-subtext);
  }
  .link-btn + .link-btn { margin-left: 0; }
  .link-btn:hover { color: var(--color-accent); }

  .field-empty {
    color: var(--color-subtext2);
    font-style: italic;
  }

  /* ── Warning ──────────────────────────────────────────────────────────────── */

  .preview-warning {
    font-family: var(--font-ui), sans-serif;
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
    padding: 7px 16px;
    border-radius: var(--radius-sm);
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs);
    font-weight: 500;
    border: 1px solid color-mix(in srgb, var(--color-success) 35%, transparent);
    background: color-mix(in srgb, var(--color-success) 12%, transparent);
    color: var(--color-success);
    transition: background calc(0.15s * var(--motion-scale, 1));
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
    padding: 7px 16px;
    border-radius: var(--radius-sm);
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs);
    border: 1px solid var(--color-border);
    background: transparent;
    color: var(--color-subtext);
    transition: background calc(0.15s * var(--motion-scale, 1)), color calc(0.15s * var(--motion-scale, 1));
  }

  .cancel-btn:hover {
    background: color-mix(in srgb, var(--color-border) 40%, transparent);
    color: var(--color-text);
  }

  /* ── Liste de sections (aperçu import) ────────────────────────────────────── */

  .section-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .section-item {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 7px 8px;
    border-radius: var(--radius-sm);
  }
  .section-item:hover:not(.section-item--off) {
    background: color-mix(in srgb, var(--color-accent) 6%, transparent);
  }
  .section-item--off { opacity: 0.55; }
  .section-check input, .strategy-opt input { accent-color: var(--color-accent); }

  .section-check {
    display: grid;
    grid-template-columns: auto minmax(150px, 220px) 1fr;
    align-items: center;
    gap: 10px;
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs);
    color: var(--color-text);
  }
  .section-item--off .section-check { cursor: not-allowed; }

  .section-name { font-weight: 500; }
  .section-summary { color: var(--color-subtext); }

  .section-hint {
    margin-left: 26px;
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
    line-height: 1.4;
  }

  .strategy {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    padding: 8px 10px;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .strategy legend {
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--color-text);
    padding: 0 4px;
  }
  .strategy-opt {
    display: grid;
    grid-template-columns: auto minmax(130px, 160px) 1fr;
    align-items: baseline;
    gap: 8px;
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs);
  }
  .strategy-label { color: var(--color-text); font-weight: 500; }
  .strategy-desc  { color: var(--color-subtext); }

  .preview-note {
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    margin: 0;
    line-height: 1.5;
  }



</style>
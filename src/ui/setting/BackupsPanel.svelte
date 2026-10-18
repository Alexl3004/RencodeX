<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { onMount } from "svelte";
  import { Archive, FolderOpen, RotateCcw, Trash2, Save, CheckCircle, XCircle } from "@lucide/svelte";
  import {
    createBackup, getBackupsDir, getBackupSettings, setBackupSettings, listBackups, runAutoBackup,
    DEFAULT_BACKUP_SETTINGS,
    type BackupInfo, type BackupReason, type BackupSettings,
  } from "$lib/stores/prefs/backup";

  interface Props {
    /** Reçoit le JSON d'une sauvegarde : le parent ouvre l'aperçu d'import habituel. */
    onRestore: (json: string) => boolean | void | Promise<boolean | void>;
  }
  let { onRestore }: Props = $props();

  const FREQUENCIES: { hours: number; label: string }[] = [
    { hours: 6,   label: "Toutes les 6 heures" },
    { hours: 12,  label: "Toutes les 12 heures" },
    { hours: 24,  label: "Tous les jours" },
    { hours: 72,  label: "Tous les 3 jours" },
    { hours: 168, label: "Toutes les semaines" },
  ];

  const REASON_LABEL: Record<BackupReason, string> = {
    "auto":       "Automatique",
    "manual":     "Manuelle",
    "pre-import": "Avant import",
    "pre-reset":  "Avant réinitialisation",
  };

  let settings = $state<BackupSettings>({ ...DEFAULT_BACKUP_SETTINGS });
  let backups  = $state<BackupInfo[]>([]);
  let loading  = $state(true);
  let busy     = $state(false);
  let feedback = $state<{ ok: boolean; text: string } | null>(null);
  /** Nom de la sauvegarde dont la suppression attend une confirmation. */
  let confirmDelete = $state<string | null>(null);
  let feedbackTimer: ReturnType<typeof setTimeout> | null = null;

  function flash(ok: boolean, text: string) {
    feedback = { ok, text };
    if (feedbackTimer) clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => (feedback = null), 4000);
  }

  function formatDate(ms: number): string {
    return new Date(ms).toLocaleString("fr-FR", {
      day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
    });
  }

  function formatSize(bytes: number): string {
    return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${(bytes / 1048576).toFixed(1)} Mo`;
  }

  async function refresh() {
    try { backups = await listBackups(); }
    catch (e) { flash(false, `Liste des sauvegardes illisible : ${e}`); }
  }

  onMount(async () => {
    settings = await getBackupSettings();
    await refresh();
    loading = false;
  });

  async function saveSettings(next: BackupSettings) {
    const previous = settings;
    settings = next;
    try {
      settings = await setBackupSettings(next);
      flash(true, settings.enabled ? "Réglages enregistrés." : "Sauvegardes automatiques désactivées.");
      if (settings.enabled) {
        await runAutoBackup(); // le délai est peut-être déjà écoulé avec la nouvelle fréquence
        await refresh();
      }
    } catch (e) {
      settings = previous;
      flash(false, `Enregistrement impossible : ${e}`);
    }
  }

  async function backupNow() {
    busy = true;
    const path = await createBackup("manual");
    busy = false;
    if (path) { flash(true, "Sauvegarde créée."); await refresh(); }
    else flash(false, "Sauvegarde impossible (voir les logs).");
  }

  async function openFolder() {
    try {
      const dir = await getBackupsDir();
      if (dir) await invoke("reveal_in_explorer", { path: dir });
    } catch (e) {
      flash(false, `Ouverture du dossier impossible : ${e}`);
    }
  }

  async function restore(b: BackupInfo) {
    busy = true;
    try {
      const json = await invoke<string>("read_config_backup", { name: b.name });
      if ((await onRestore(json)) === false) flash(false, "Cette sauvegarde n'est pas exploitable.");
    } catch (e) {
      flash(false, `Lecture de la sauvegarde impossible : ${e}`);
    } finally {
      busy = false;
    }
  }

  async function remove(b: BackupInfo) {
    if (confirmDelete !== b.name) {
      confirmDelete = b.name;
      setTimeout(() => { if (confirmDelete === b.name) confirmDelete = null; }, 4000);
      return;
    }
    confirmDelete = null;
    try {
      await invoke("delete_config_backup", { name: b.name });
      await refresh();
    } catch (e) {
      flash(false, `Suppression impossible : ${e}`);
    }
  }
</script>

<section class="transfer-section">
  <div class="section-header">
    <span class="section-title">Sauvegardes de la configuration</span>
    <span class="section-desc">
      Une sauvegarde est créée automatiquement avant chaque import et chaque réinitialisation, et
      périodiquement si elle est activée. Les 5 dernières de chaque type sont conservées.
      « Restaurer » ouvre l'aperçu d'import : vous choisissez les sections à appliquer.
    </span>
  </div>

  <div class="settings-row">
    <label class="sw-row">
      <span class="sw-text">Sauvegarde automatique</span>
      <button
        type="button"
        role="switch"
        aria-checked={settings.enabled}
        aria-label="Sauvegarde automatique"
        class="toggle"
        class:on={settings.enabled}
        disabled={loading}
        onclick={() => saveSettings({ ...settings, enabled: !settings.enabled })}
      ></button>
    </label>
    <select
      class="freq"
      aria-label="Fréquence des sauvegardes automatiques"
      disabled={loading || !settings.enabled}
      value={settings.intervalHours}
      onchange={(e) => saveSettings({ ...settings, intervalHours: Number(e.currentTarget.value) })}
    >
      {#each FREQUENCIES as f (f.hours)}
        <option value={f.hours}>{f.label}</option>
      {/each}
      {#if !FREQUENCIES.some((f) => f.hours === settings.intervalHours)}
        <option value={settings.intervalHours}>Toutes les {settings.intervalHours} h</option>
      {/if}
    </select>
    <span class="hint">Une sauvegarde automatique n'est créée que si la configuration a changé.</span>
  </div>

  <div class="action-row">
    <button class="transfer-btn" onclick={backupNow} disabled={busy}>
      <Save class="w-3.5 h-3.5" /> Sauvegarder maintenant
    </button>
    <button class="transfer-btn transfer-btn--neutral" onclick={openFolder}>
      <FolderOpen class="w-3.5 h-3.5" /> Ouvrir le dossier
    </button>
    {#if feedback}
      <span class="status-badge" class:status-badge--ok={feedback.ok} class:status-badge--error={!feedback.ok}>
        {#if feedback.ok}<CheckCircle class="w-3 h-3" />{:else}<XCircle class="w-3 h-3" />{/if}
        {feedback.text}
      </span>
    {/if}
  </div>

  {#if loading}
    <p class="empty">Chargement…</p>
  {:else if backups.length === 0}
    <p class="empty"><Archive class="w-3.5 h-3.5" /> Aucune sauvegarde pour le moment.</p>
  {:else}
    <ul class="list">
      {#each backups as b (b.name)}
        <li class="row">
          <div class="row-info">
            <span class="row-date">{formatDate(b.createdAt)}</span>
            <span class="badge badge--{b.reason}">{REASON_LABEL[b.reason] ?? b.reason}</span>
            <span class="row-size">{formatSize(b.size)}</span>
          </div>
          <div class="row-actions">
            <button class="transfer-btn transfer-btn--small" onclick={() => restore(b)} disabled={busy}>
              <RotateCcw class="w-3 h-3" /> Restaurer
            </button>
            <button
              class="transfer-btn transfer-btn--small transfer-btn--danger"
              onclick={() => remove(b)}
              aria-label="Supprimer cette sauvegarde"
              title="Supprimer cette sauvegarde"
            >
              <Trash2 class="w-3 h-3" />
              {#if confirmDelete === b.name}Confirmer ?{/if}
            </button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .transfer-section { display: flex; flex-direction: column; gap: 14px; padding: 18px 20px; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
  .section-header { display: flex; flex-direction: column; gap: 6px; }
  .section-title { display: flex; align-items: center; gap: 9px; font-size: var(--fs-md); font-weight: 600; letter-spacing: -0.01em; color: var(--color-text); }
  .section-title::before { content: ""; width: 3px; height: 14px; border-radius: 1px; background: var(--color-accent); }
  .section-desc { font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); color: var(--color-subtext); line-height: 1.55; max-width: 560px; }

  .settings-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .sw-row { display: inline-flex; align-items: center; gap: 12px; cursor: pointer; }
  .sw-text { font-family: var(--font-ui), sans-serif; font-size: var(--fs-sm); color: var(--color-text); }
  .toggle:disabled { opacity: 0.5; cursor: not-allowed; }
  .freq {
    padding: 6px 10px; border-radius: var(--radius-sm);
    border: 1px solid var(--color-border); background: var(--color-field, var(--color-surface)); color: var(--color-text);
    font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs);
  }
  .freq:disabled { opacity: 0.5; }
  .hint { font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); color: var(--color-subtext); }

  .action-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .transfer-btn {
    display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px;
    border-radius: var(--radius-sm); font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); font-weight: 500;
    cursor: pointer; border: 1px solid color-mix(in srgb, var(--color-accent) 30%, transparent);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent); color: var(--color-accent);
  }
  .transfer-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-accent) 20%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 45%, transparent);
  }
  .transfer-btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .transfer-btn--neutral { background: transparent; border-color: var(--color-border); color: var(--color-subtext); }
  .transfer-btn--neutral:hover:not(:disabled) { background: var(--color-panel2); border-color: var(--color-border2); color: var(--color-text); }
  .transfer-btn--small { padding: 4px 10px; }
  .transfer-btn--danger { background: transparent; border-color: var(--color-border); color: var(--color-subtext); }
  .transfer-btn--danger:hover:not(:disabled) { background: color-mix(in srgb, var(--color-danger) 14%, transparent); border-color: var(--color-danger); color: var(--color-danger); }

  .status-badge { display: inline-flex; align-items: center; gap: 5px; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); }
  .status-badge--ok { color: var(--color-success, #4ade80); }
  .status-badge--error { color: var(--color-danger); }

  .empty { display: flex; align-items: center; justify-content: center; gap: 8px; margin: 0; padding: 16px; border: 1px dashed var(--color-border); border-radius: var(--radius-sm); font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); color: var(--color-subtext); }

  .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; border: 1px solid var(--color-border); border-radius: var(--radius-sm); overflow: hidden; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 9px 12px; background: var(--color-field, var(--color-surface)); }
  .row + .row { border-top: 1px solid var(--color-border); }
  .row-info { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; min-width: 0; }
  .row-date { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text); }
  .row-size { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext); }
  .row-actions { display: flex; gap: 6px; flex-shrink: 0; }

  .badge { font-family: var(--font-mono), monospace; font-size: 10px; padding: 1px 7px; border-radius: var(--r-ctl); border: 1px solid var(--color-border); color: var(--color-subtext); }
  .badge--auto { color: var(--color-accent); border-color: color-mix(in srgb, var(--color-accent) 35%, transparent); }
  .badge--manual { color: var(--color-text); }
  .badge--pre-import, .badge--pre-reset { color: var(--color-warning, #fbbf24); border-color: color-mix(in srgb, var(--color-warning, #fbbf24) 40%, transparent); }
</style>

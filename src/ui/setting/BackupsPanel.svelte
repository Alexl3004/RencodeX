<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { onMount } from "svelte";
  import { Download, FolderOpen, RotateCcw, Trash2, Save, Upload, CheckCircle, XCircle } from "@lucide/svelte";
  import { Badge, Button, EmptyState, Select, SettingGrid, SettingGroup, SettingRow, SettingStats, Switch } from "#components/base";
  import type { StatItem } from "#components/base/SettingStats.svelte";
  import {
    createBackup, getBackupsDir, getBackupSettings, setBackupSettings, listBackups, runAutoBackup,
    DEFAULT_BACKUP_SETTINGS,
    type BackupInfo, type BackupReason, type BackupSettings,
  } from "#lib/stores/prefs/backup";
  import { exportConfig, importConfigFromFile, transfer } from "#lib/actions/configTransfer.svelte";

  interface Props {
    /** Reçoit le JSON d'une sauvegarde et la restaure (confirmation comprise) ; `false` = sauvegarde inexploitable. */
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
  const REASON_TONE: Record<BackupReason, "default" | "muted" | "warn"> = {
    "auto": "muted", "manual": "default", "pre-import": "warn", "pre-reset": "warn",
  };
  /** Nom de la sauvegarde dont la suppression attend une confirmation. */
  let confirmDelete = $state<string | null>(null);
  let feedbackTimer: ReturnType<typeof setTimeout> | null = null;

  function flash(ok: boolean, text: string) {
    feedback = { ok, text };
    if (feedbackTimer) clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => (feedback = null), 4000);
  }

  // Direction B : chiffres clés en tête de page.
  const stats = $derived.by((): StatItem[] => {
    const last = backups.reduce<BackupInfo | null>((a, b) => (!a || b.createdAt > a.createdAt ? b : a), null);
    const total = backups.reduce((n, b) => n + b.size, 0);
    const freq = FREQUENCIES.find((f) => f.hours === settings.intervalHours)?.label ?? `Toutes les ${settings.intervalHours} h`;
    return [
      { label: "Sauvegarde auto", value: settings.enabled ? "Activée" : "Désactivée", detail: settings.enabled ? freq : "Seulement avant import et réinitialisation", tone: settings.enabled ? "ok" : "off" },
      { label: "Dernière sauvegarde", value: last ? formatDate(last.createdAt) : loading ? "…" : "Aucune", detail: last ? REASON_LABEL[last.reason] : undefined, tone: last ? "ok" : "off" },
      { label: "Conservées", value: String(backups.length), detail: "5 dernières de chaque type", tone: backups.length ? "ok" : "off" },
      { label: "Espace utilisé", value: formatSize(total), detail: "Dossier backups", tone: "off" },
    ];
  });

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

<!-- Direction B : chiffres clés, puis réglages | export et import, et la liste des sauvegardes sur toute la largeur. -->
<SettingStats items={stats} label="État des sauvegardes" />
<SettingGrid>
<SettingGroup
  boxed
  title="Sauvegardes de la configuration"
  description="Une sauvegarde est créée automatiquement avant chaque import et chaque réinitialisation, et périodiquement si elle est activée. Les 5 dernières de chaque type sont conservées. « Restaurer » demande confirmation, puis applique toutes les sections sauf les chemins locaux."
>
  <SettingRow
    title="Sauvegarde automatique"
    description="Une sauvegarde automatique n'est créée que si la configuration a changé."
  >
    <Switch
      checked={settings.enabled}
      label="Sauvegarde automatique"
      disabled={loading}
      onchange={(v) => saveSettings({ ...settings, enabled: v })}
    />
  </SettingRow>

  <SettingRow title="Fréquence" for="backup-freq" disabled={!settings.enabled}>
    <Select
      id="backup-freq"
      aria-label="Fréquence des sauvegardes automatiques"
      disabled={loading || !settings.enabled}
      value={settings.intervalHours}
      onchange={(v) => saveSettings({ ...settings, intervalHours: v })}
      options={[
        ...FREQUENCIES.map((f) => ({ value: f.hours, label: f.label })),
        ...(FREQUENCIES.some((f) => f.hours === settings.intervalHours) ? [] : [{ value: settings.intervalHours, label: `Toutes les ${settings.intervalHours} h` }]),
      ]}
    />
  </SettingRow>

  <SettingRow title="Sauvegarder maintenant">
    {#if feedback}
      <span class="fb" class:fb--ok={feedback.ok} class:fb--error={!feedback.ok} role="status">
        {#if feedback.ok}<CheckCircle class="ico-sm" />{:else}<XCircle class="ico-sm" />{/if}
        {feedback.text}
      </span>
    {/if}
    <Button variant="primary" onclick={backupNow} disabled={busy}>
      <Save class="ico" /> Sauvegarder maintenant
    </Button>
    <Button variant="secondary" onclick={openFolder}>
      <FolderOpen class="ico" /> Ouvrir le dossier
    </Button>
  </SettingRow>
</SettingGroup>

<SettingGroup
  boxed
  title="Export et import"
  description="Un export est un fichier JSON transportable d'un ordinateur à l'autre : préréglages, réglages de nommage, langues, raccourcis, thème, espace de travail, sources, Discord… Le token Discord n'est jamais inclus. Ces mêmes actions sont dans le menu Paramètres › Sauvegardes ▸. L'import conserve vos chemins locaux, ignore les préréglages déjà présents à l'identique, garde les deux en cas de même nom et crée d'abord une sauvegarde de l'état actuel."
>
  <SettingRow title="Exporter la configuration" description="Sans les chemins locaux (FFmpeg, dossiers de sortie), propres à cet ordinateur.">
    <Button variant="secondary" onclick={() => exportConfig()} disabled={transfer.busy || busy}>
      <Download class="ico" /> Exporter…
    </Button>
    <Button variant="ghost" onclick={() => exportConfig({ withPaths: true })} disabled={transfer.busy || busy}>
      Avec les chemins locaux…
    </Button>
  </SettingRow>
  <SettingRow title="Importer une configuration" description="Charge un export JSON RencodeX ; une confirmation précède l'import, puis l'application redémarre.">
    <Button variant="secondary" onclick={() => importConfigFromFile()} disabled={transfer.busy || busy}>
      <Upload class="ico" /> Choisir un fichier…
    </Button>
  </SettingRow>
</SettingGroup>

<SettingGroup boxed wide title="Sauvegardes disponibles">
  {#if loading}
    <EmptyState title="Chargement…" busy delay={200} />
  {:else if backups.length === 0}
    <SettingRow
      title="Aucune sauvegarde pour le moment"
      description={settings.enabled
        ? "Une sauvegarde est créée automatiquement quand la configuration change, avant chaque import ou réinitialisation, ou à la demande."
        : "La sauvegarde automatique est désactivée. Une sauvegarde reste créée avant chaque import ou réinitialisation, ou à la demande."}
    />
  {:else}
    {#each backups as b (b.name)}
      <SettingRow title={formatDate(b.createdAt)} description={formatSize(b.size)}>
        <Badge tone={REASON_TONE[b.reason] ?? "default"}>{REASON_LABEL[b.reason] ?? b.reason}</Badge>
        <Button size="sm" onclick={() => restore(b)} disabled={busy}>
          <RotateCcw class="ico" /> Restaurer
        </Button>
        <Button
          size="sm"
          variant={confirmDelete === b.name ? "danger" : "ghost"}
          onclick={() => remove(b)}
          aria-label="Supprimer cette sauvegarde"
          title="Supprimer cette sauvegarde"
        >
          <Trash2 class="ico" />
          {#if confirmDelete === b.name}Confirmer ?{/if}
        </Button>
      </SettingRow>
    {/each}
  {/if}
</SettingGroup>
</SettingGrid>

<style>
  .fb { display: inline-flex; align-items: center; gap: 5px; font-size: var(--fs-xs); }
  .fb--ok { color: var(--color-success); }
  .fb--error { color: var(--color-danger); }
</style>

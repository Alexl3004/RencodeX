<!-- BackupsPanel.svelte — Paramètres › Sauvegardes et réinitialisation : état en tête, puis trois onglets (sauvegardes ;
     autre PC : export et import ; réinitialiser : voir ResetPanel). -->
<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { onMount, untrack } from "svelte";
  import { Save, Trash2 } from "@lucide/svelte";
  import { Button, EmptyState, Select, Switch } from "#components/base";
  import ResetPanel from "./ResetPanel.svelte";
  import ServiceFoot from "./service/ServiceFoot.svelte";
  import ServiceGrid from "./service/ServiceGrid.svelte";
  import ServiceHeader from "./service/ServiceHeader.svelte";
  import ServicePage from "./service/ServicePage.svelte";
  import ServicePanel from "./service/ServicePanel.svelte";
  import ServiceRow from "./service/ServiceRow.svelte";
  import {
    createBackup, getBackupsDir, getBackupSettings, setBackupSettings, listBackups, runAutoBackup,
    DEFAULT_BACKUP_SETTINGS,
    type BackupInfo, type BackupReason, type BackupSettings,
  } from "#lib/stores/prefs/backup";
  import { exportConfig, importConfigFromFile, transfer } from "#lib/actions/configTransfer.svelte";

  import { windows } from "#lib/stores/app/windows.svelte";
  import { BACKUPS_TABS, type BackupsTabId } from "#lib/ui/windowTabs";
  import { backupsTab } from "#lib/ui/settingCells";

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

  let tab = $state<BackupsTabId>("backups");
  // Réglage choisi dans la palette, la recherche ou le menu : ouvre l'onglet qui le contient.
  $effect(() => {
    const p = windows.pendingAnchor;
    const wanted = p?.id === "settings-backups" ? backupsTab(p.anchor) : null;
    if (wanted) untrack(() => (tab = wanted));
  });
  /** Export avec les dossiers de ce PC. */
  let withPaths = $state(false);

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
    // Une erreur reste jusqu'à la prochaine action : elle ouvre une ligne sous l'en-tête.
    if (ok) feedbackTimer = setTimeout(() => (feedback = null), 4000);
  }

  const last = $derived(backups.reduce<BackupInfo | null>((a, b) => (!a || b.createdAt > a.createdAt ? b : a), null));
  const kept = $derived(`${backups.length} gardée${backups.length > 1 ? "s" : ""}, ${formatSize(backups.reduce((n, b) => n + b.size, 0))}`);
  const title = $derived(
    loading ? "Sauvegardes"
    : !settings.enabled ? "La sauvegarde automatique est coupée"
    : last ? "Votre configuration est sauvegardée" : "Aucune sauvegarde pour le moment",
  );
  const detail = $derived(
    loading ? ""
    : feedback?.ok ? feedback.text
    : last ? `La dernière le ${formatDate(last.createdAt)}, ${kept}`
    : settings.enabled ? "La première sera créée quand un réglage changera" : "Une sauvegarde reste créée avant chaque import ou réinitialisation",
  );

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
      flash(true, settings.enabled ? "Réglages enregistrés." : "Sauvegarde automatique coupée.");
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

<ServicePage label="Sauvegardes et réinitialisation" tabs={BACKUPS_TABS} {tab} ontab={(id) => (tab = id)} idPrefix="backups">
  {#snippet header()}
    <ServiceHeader {title} {detail} detailOk={!!feedback?.ok} color="var(--color-{loading || !settings.enabled ? 'subtext' : last ? 'success' : 'warning'})"
      alert={feedback && !feedback.ok ? { title: "L'action a échoué.", text: feedback.text, tone: "danger" } : null}>
      {#snippet mark()}<Save class="ico" />{/snippet}
      {#snippet actions()}<Button variant="primary" onclick={backupNow} disabled={busy}>Sauvegarder maintenant</Button>{/snippet}
    </ServiceHeader>
  {/snippet}

  {#if tab === "backups"}
  <ServiceGrid>
    <ServicePanel title="Sauvegardes disponibles" note="Les 5 dernières de chaque origine sont gardées">
      <div class="list">
        {#if loading}
          <EmptyState title="Chargement…" busy delay={200} />
        {:else if backups.length === 0}
          <p>Aucune sauvegarde. « Sauvegarder maintenant » en crée une tout de suite.</p>
        {:else}
          <table>
            <thead><tr><th scope="col">Date</th><th scope="col">Origine</th><th scope="col" class="size">Taille</th><th scope="col" class="acts"><span class="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {#each backups as b (b.name)}
                <tr>
                  <td>{formatDate(b.createdAt)}</td>
                  <td class="sub">{REASON_LABEL[b.reason] ?? b.reason}</td>
                  <td class="sub size">{formatSize(b.size)}</td>
                  <td class="acts">
                    <div>
                      {#if confirmDelete === b.name}
                        <Button size="sm" variant="danger" onclick={() => remove(b)}>Supprimer ?</Button>
                      {:else}
                        <Button size="sm" variant="secondary" onclick={() => restore(b)} disabled={busy} aria-label="Restaurer la sauvegarde du {formatDate(b.createdAt)}">Restaurer</Button>
                        <Button size="sm" variant="ghost" onclick={() => remove(b)} aria-label="Supprimer la sauvegarde du {formatDate(b.createdAt)}" title="Supprimer cette sauvegarde"><Trash2 class="ico-sm" /></Button>
                      {/if}
                    </div>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      </div>
      <ServiceFoot note="Restaurer demande confirmation et ne change pas les chemins de ce PC.">
        <Button variant="secondary" onclick={openFolder}>Ouvrir le dossier</Button>
      </ServiceFoot>
    </ServicePanel>

    <ServicePanel title="Sauvegarde automatique">
      {#snippet actions()}<Switch checked={settings.enabled} label="Sauvegarde automatique" disabled={loading} onchange={(v) => saveSettings({ ...settings, enabled: v })} />{/snippet}
      <ServiceRow label="Fréquence" detail="Seulement si un réglage a changé" disabled={!settings.enabled} wrap>
        <Select
          class="w-48"
          aria-label="Fréquence des sauvegardes automatiques"
          disabled={loading || !settings.enabled}
          value={settings.intervalHours}
          onchange={(v) => saveSettings({ ...settings, intervalHours: v })}
          options={[
            ...FREQUENCIES.map((f) => ({ value: f.hours, label: f.label })),
            ...(FREQUENCIES.some((f) => f.hours === settings.intervalHours) ? [] : [{ value: settings.intervalHours, label: `Toutes les ${settings.intervalHours} h` }]),
          ]}
        />
      </ServiceRow>
      <ServiceRow label="Avant un import ou une réinitialisation" detail="Toujours faite, même sans sauvegarde automatique" wrap><span class="sub">Toujours</span></ServiceRow>
      <ServiceRow label="Contenu" detail="Réglages, préréglages, nommage, thème et raccourcis. Jamais le token du bot" wrap />
    </ServicePanel>
  </ServiceGrid>
  {:else if tab === "transfer"}
  <ServiceGrid>
    <ServicePanel title="Emporter cette configuration" note="Un fichier à ouvrir sur un autre PC">
      <ServiceRow label="Contenu" detail="Préréglages, nommage, thème, raccourcis et Discord" wrap />
      <ServiceRow label="Jamais inclus" detail="Le token du bot, les clés et les mots de passe" wrap />
      <ServiceRow label="Dossiers de ce PC" detail="Inutiles sur un autre ordinateur" wrap>
        <Switch checked={withPaths} label="Inclure les dossiers de ce PC" onchange={(v) => (withPaths = v)} />
      </ServiceRow>
      <ServiceFoot><Button variant="secondary" onclick={() => exportConfig(withPaths ? { withPaths: true } : undefined)} disabled={transfer.busy || busy}>Exporter…</Button></ServiceFoot>
    </ServicePanel>
    <ServicePanel title="Reprendre une configuration" note="RenCodeX redémarre ensuite">
      <ServiceRow label="Ce qui est gardé" detail="Vos dossiers et les préréglages déjà présents" wrap />
      <ServiceRow label="Par sécurité" detail="L'état actuel est sauvegardé d'abord" wrap />
      <ServiceFoot><Button variant="secondary" onclick={() => importConfigFromFile()} disabled={transfer.busy || busy}>Choisir un fichier…</Button></ServiceFoot>
    </ServicePanel>
  </ServiceGrid>
  {:else}<ResetPanel />{/if}
</ServicePage>

<style>
  .list { flex: 1 1 0; min-height: calc(var(--ctl-h-lg) * 7); overflow-y: auto; margin-bottom: var(--sp-5); }
  table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: var(--fs-sm); color: var(--color-text); }
  th, td { height: var(--ctl-h-lg); box-sizing: border-box; padding: 0 var(--sp-4); border-bottom: 1px solid var(--color-border); text-align: left; white-space: nowrap; font-variant-numeric: tabular-nums; }
  th { position: sticky; top: 0; z-index: 1; background: var(--color-layer-2); font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); }
  tbody tr:hover { background: var(--row-hover); }
  .sub { color: var(--color-subtext); }
  .size { text-align: right; }
  /* Largeur fixe : la demande de confirmation ne décale rien. */
  .acts { width: calc(var(--ctl-h-lg) * 4); }
  .acts div { display: flex; justify-content: flex-end; gap: var(--sp-2); }
  .list p { margin: 0; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>

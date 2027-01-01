<!--
  SettingsHomeWindow.svelte — Paramètres › Vue d'ensemble : en-tête d'état (tout est prêt, ou ce qui demande une action),
  puis trois panneaux.
    État : une ligne par outil ou service (détail, état, action rapide) ; un clic ouvre sa page.
    Réglages modifiés : ce qui diffère des valeurs d'origine (modifiedSettings) ; un clic ouvre la section sur la ligne,
      « Rétablir » passe par les mêmes setters que la section.
    En bref : les autres sections résumées, et le clic droit de l'Explorateur.
  Lecture seule sur les stores ; à l'ouverture, ne relance que les lectures que les pages concernées lancent déjà à leur
  montage (binaire FFmpeg, cache TMDB, quota OpenSubtitles, sauvegardes).
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { ChevronRight, House } from "@lucide/svelte";
  import { Button, Switch } from "#components/base";
  import { explorerMenu } from "#lib/stores/app/explorerMenu.svelte";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import ServicePage from "#components/setting/service/ServicePage.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { SPACES } from "#lib/stores/app/spacesModel";
  import type { WindowId } from "#lib/stores/app/windowsModel";
  import { settingsConfig as cfg } from "#lib/stores/app/settingsConfig.svelte";
  import { ffmpegSetup } from "#lib/stores/app/ffmpegSetup.svelte";
  import { encoderTest, NVENC_ENCODERS } from "#lib/stores/app/encoderTest.svelte";
  import { detectionSettings as det } from "#lib/stores/prefs/detectionSettings.svelte";
  import { formatCacheSize, formatEntries } from "#lib/stores/prefs/detectionModel";
  import { openSubtitlesSettings as os } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
  import { languageLabel, quotaLine } from "#lib/stores/prefs/opensubtitlesModel";
  import { getBotConnection } from "#components/setting/bot/botConnection.svelte";
  import { createBackup, getBackupSettings, listBackups, DEFAULT_BACKUP_SETTINGS, type BackupInfo, type BackupSettings } from "#lib/stores/prefs/backup";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { theme } from "#lib/stores/appearance/theme.svelte";
  import { shortcutsStore } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { modifiedSettings, SETTING_DEFAULTS as D, type ModifiedRow, type TrackedSettingId } from "#lib/stores/app/modifiedSettings";
  import { shortcutLabel } from "#lib/stores/prefs/shortcuts.store.svelte";

  type Tone = "ok" | "warn" | "error" | "off" | "busy";
  type Action = { label: string; run: () => void | Promise<void>; disabled?: boolean };
  type StatusRow = { id: WindowId; key?: string; name: string; tone: Tone; state: string; detail: string; action?: Action };

  const bot = getBotConnection();

  let backupSettings = $state<BackupSettings>({ ...DEFAULT_BACKUP_SETTINGS });
  let backups = $state<BackupInfo[] | null>(null);
  let backupBusy = $state(false);

  async function refreshBackups() {
    try { backups = await listBackups(); } catch { backups = null; }
  }

  async function backupNow() {
    backupBusy = true;
    try { if (await createBackup("manual")) await refreshBackups(); } finally { backupBusy = false; }
  }

  onMount(() => {
    void explorerMenu.load();
    void cfg.load().then(() => cfg.runFfmpegCheck(cfg.form.ffmpeg_path));
    void det.load();
    void det.refreshStats();
    void os.load().then(() => { if (os.configured && !os.quota) void os.refreshQuota(); });
    void bot.syncSaved();
    void getBackupSettings().then((s) => (backupSettings = s));
    void refreshBackups();
  });

  const open = (id: WindowId) => void windows.open({ id });

  // ── Réglages modifiés ────────────────────────────────────────────────────
  const modified = $derived(
    modifiedSettings({
      themeMode: theme.mode,
      uiScale: appearance.uiScale,
      onOutputExists: encoder.onOutputExists,
      librarySortEnabled: encoder.librarySort.enabled,
      verifyEnabled: encoder.verifyEnabled,
      sourceAction: encoder.sourceAction,
      startRecapAuto: encoder.startRecapAuto,
      batchRunAuto: encoder.batchRunAuto,
      batchSummaryAuto: encoder.batchSummaryAuto,
      autoOpenInfos: inspector.autoOpenInfos,
      nativeNotifyBatch: encoder.nativeNotifyBatch,
      nativeNotifyFile: encoder.nativeNotifyFile,
    }),
  );

  /** Remet un réglage à sa valeur par défaut, par le setter qu'utilise sa section. */
  const RESET: Record<TrackedSettingId, () => void> = {
    themeMode: () => theme.setMode(D.themeMode),
    uiScale: () => appearance.setUiScale(D.uiScale),
    onOutputExists: () => encoder.setOnOutputExists(D.onOutputExists as Parameters<typeof encoder.setOnOutputExists>[0]),
    librarySortEnabled: () => encoder.setLibrarySort({ ...encoder.librarySort, enabled: D.librarySortEnabled }),
    verifyEnabled: () => encoder.setVerifyEnabled(D.verifyEnabled),
    sourceAction: () => encoder.setSourceAction(D.sourceAction as Parameters<typeof encoder.setSourceAction>[0]),
    startRecapAuto: () => encoder.setStartRecapAuto(D.startRecapAuto),
    batchRunAuto: () => encoder.setBatchRunAuto(D.batchRunAuto),
    batchSummaryAuto: () => encoder.setBatchSummaryAuto(D.batchSummaryAuto),
    autoOpenInfos: () => inspector.setAutoOpenInfos(D.autoOpenInfos),
    nativeNotifyBatch: () => encoder.setNativeNotifyBatch(D.nativeNotifyBatch),
    nativeNotifyFile: () => encoder.setNativeNotifyFile(D.nativeNotifyFile),
  };
  const openAt = (r: ModifiedRow) => void windows.open({ id: r.windowId, ...(r.anchor ? { anchor: r.anchor } : {}) });

  const FREQ: Record<number, string> = { 6: "Toutes les 6 h", 12: "Toutes les 12 h", 24: "Quotidienne", 72: "Tous les 3 jours", 168: "Hebdomadaire" };
  const freqLabel = (h: number) => FREQ[h] ?? `Toutes les ${h} h`;
  const fmtDate = (ms: number) =>
    new Date(ms).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const latestBackup = $derived(backups?.reduce<BackupInfo | null>((a, b) => (!a || b.createdAt > a.createdAt ? b : a), null) ?? null);

  // ── État des outils et services ──────────────────────────────────────────
  const ffmpegRow = $derived.by((): StatusRow => {
    const c = cfg.ffmpegCheck;
    const base = { id: "settings-ffmpeg" as const, name: "FFmpeg" };
    if (cfg.ffmpegChecking) return { ...base, tone: "busy", state: "Vérification…", detail: cfg.form.ffmpeg_path || "Détection automatique" };
    if (!c) return { ...base, tone: "off", state: "Non vérifié", detail: cfg.form.ffmpeg_path || "Détection automatique" };
    if (!c.exists || !c.executable) {
      return {
        ...base, tone: "error", state: c.exists ? "Non exécutable" : "Introuvable", detail: c.path || "Aucun binaire",
        action: { label: "Détecter…", run: () => ffmpegSetup.open() },
      };
    }
    return { ...base, tone: "ok", state: "Prêt", detail: [c.version, c.path].filter(Boolean).join(" · ") };
  });

  // Maquette L5-01 : carte « Encodeur NVENC » (test de 1 s par codec, lancé à la demande ; résultat partagé avec FFmpeg).
  const nvencRow = $derived.by((): StatusRow => {
    const base = { id: "settings-ffmpeg" as const, key: "nvenc", name: "Encodeur NVENC" };
    const ffOk = !!cfg.ffmpegCheck?.executable;
    const action: Action = {
      label: "Tester", run: () => encoderTest.testAll(cfg.form.ffmpeg_path),
      disabled: !ffOk || cfg.ffmpegChecking || encoderTest.testing !== null,
    };
    const t = encoderTest.testing;
    if (t) return { ...base, tone: "busy", state: "Test…", detail: `Test de ${NVENC_ENCODERS.find((e) => e.codec === t)?.name ?? t}…`, action };
    const done = NVENC_ENCODERS.filter((e) => encoderTest.results[e.codec] || encoderTest.errors[e.codec]);
    if (done.length === 0) return { ...base, tone: "off", state: "Non testé", detail: ffOk ? "H.265 et H.264, 1 s d'encodage chacun" : "FFmpeg requis", action };
    const ok = done.filter((e) => encoderTest.results[e.codec]?.ok);
    const bad = done.filter((e) => !encoderTest.results[e.codec]?.ok);
    const detail = [
      ok.length ? `${ok.map((e) => e.label).join(" et ")} : ${ok.length > 1 ? "fonctionnent" : "fonctionne"}` : "",
      bad.length ? `${bad.map((e) => e.label).join(" et ")} : échec` : "",
    ].filter(Boolean).join(" · ");
    if (bad.length === 0) return { ...base, tone: "ok", state: "Prêt", detail, action };
    return { ...base, tone: ok.length ? "warn" : "error", state: ok.length ? "Partiel" : "Échec", detail, action };
  });

  const tmdbRow = $derived.by((): StatusRow => {
    const base = { id: "settings-detection" as const, name: "TMDB" };
    const cache = det.stats ? `${formatEntries(det.stats.entries)} en cache · ${formatCacheSize(det.stats.size_bytes)}` : "Cache non lu";
    if (!det.loaded) return { ...base, tone: "busy", state: "Lecture…", detail: "" };
    if (det.active) return { ...base, tone: "ok", state: "Active", detail: cache };
    if (det.enabled) return { ...base, tone: "warn", state: "Clé manquante", detail: "Aucune requête ne part tant que la clé n'est pas saisie" };
    return { ...base, tone: "off", state: "Désactivée", detail: cache };
  });

  const osRow = $derived.by((): StatusRow => {
    const base = { id: "settings-opensubtitles" as const, name: "OpenSubtitles" };
    if (!os.loaded) return { ...base, tone: "busy", state: "Lecture…", detail: "" };
    if (!os.enabled) return { ...base, tone: "off", state: "Désactivé", detail: "Recherche de sous-titres inactive" };
    if (!os.configured) return { ...base, tone: "warn", state: "Incomplet", detail: "Clé API, identifiant ou mot de passe manquant" };
    const out = os.quota?.remaining === 0;
    return {
      ...base, tone: out ? "warn" : "ok", state: out ? "Quota épuisé" : "Actif",
      detail: `Quota : ${os.quotaLoading ? "…" : quotaLine(os.quota)}`,
      action: { label: "Actualiser", run: () => os.refreshQuota(), disabled: os.quotaLoading },
    };
  });

  const botRow = $derived.by((): StatusRow => {
    const base = { id: "settings-discord" as const, name: "Bot Discord" };
    if (!bot.enabled) return { ...base, tone: "off", state: "Désactivé", detail: "Notifications et commandes Discord inactives" };
    const name = bot.botName ?? "";
    switch (bot.status) {
      case "connected":
        return { ...base, tone: "ok", state: "Connecté", detail: [name, bot.uptimeStr].filter(Boolean).join(" · ") };
      case "connecting":
        return { ...base, tone: "busy", state: "Connexion…", detail: name };
      case "error":
        return {
          ...base, tone: "error", state: "Erreur", detail: bot.lastError ?? "",
          action: { label: "Redémarrer", run: () => bot.restart(), disabled: bot.restarting || !bot.canStart },
        };
      default:
        return {
          ...base, tone: "off", state: "Hors ligne", detail: bot.canStart ? name : "Token ou salon manquant",
          action: { label: "Démarrer", run: () => bot.start(), disabled: bot.starting || !bot.canStart },
        };
    }
  });

  const backupRow = $derived.by((): StatusRow => ({
    id: "settings-backups", name: "Sauvegardes",
    tone: backupSettings.enabled ? "ok" : "off",
    state: backupSettings.enabled ? "Automatiques" : "Manuelles",
    detail: [
      backupSettings.enabled ? freqLabel(backupSettings.intervalHours) : "",
      latestBackup ? `dernière : ${fmtDate(latestBackup.createdAt)}` : backups ? "aucune sauvegarde" : "",
    ].filter(Boolean).join(" · "),
    action: { label: "Sauvegarder", run: backupNow, disabled: backupBusy },
  }));

  const statusRows = $derived([ffmpegRow, nvencRow, tmdbRow, osRow, botRow, backupRow]);

  // ── En-tête : ce qui demande une action, sinon ce qui fonctionne ──────────
  const todo = $derived(statusRows.filter((r) => r.tone === "error" || r.tone === "warn"));
  const failing = $derived(todo.some((r) => r.tone === "error"));
  const busy = $derived(statusRows.some((r) => r.tone === "busy"));
  const head = $derived.by(() => {
    const ready = statusRows.filter((r) => r.tone === "ok").map((r) => r.name);
    const off = statusRows.filter((r) => r.tone === "off").map((r) => `${r.name} ${r.state.toLowerCase()}`);
    return {
      title: todo.length ? plural(todo.length, "point à vérifier", "points à vérifier") : busy ? "Vérification en cours…" : "Tout est prêt",
      detail: [ready.length ? `En service : ${ready.join(", ")}` : "", ...off].filter(Boolean).join(" · "),
      color: `var(--color-${failing ? "danger" : todo.length ? "warning" : busy ? "subtext2" : "success"})`,
      alert: todo.length ? { title: `${todo[0]!.name} :`, text: [todo[0]!.state.toLowerCase(), todo[0]!.detail].filter(Boolean).join(". ") + (todo.length > 1 ? `. Aussi : ${todo.slice(1).map((r) => r.name).join(", ")}.` : "."), tone: failing ? ("danger" as const) : ("warning" as const) } : null,
    };
  });

  // ── Résumés des sections ──────────────────────────────────────────────────
  const MOTION: Record<string, string> = { full: "Complètes", reduced: "Réduites", none: "Désactivées" };
  const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

  const activeThemeName = $derived(
    appearance.allThemes.find((t) =>
      theme.backgroundColor.toLowerCase() === t.bg && theme.accent.toLowerCase() === t.accent && theme.dark === t.dark,
    )?.label ?? "Thème personnalisé",
  );

  const summaries = $derived.by((): Partial<Record<WindowId, string>> => {
    const custom = Object.keys(shortcutsStore.exportOverrides()).length;
    const notifs = [
      encoder.nativeNotifyBatch && "fin de lot",
      encoder.nativeNotifyFile && "chaque fichier",
    ].filter(Boolean) as string[];
    const codec = [appearance.codecAlert.hevc && "HEVC", appearance.codecAlert.av1 && "AV1"].filter(Boolean).join(" et ");
    return {
      "settings-appearance": `${activeThemeName} · interface ${appearance.uiScale} %`,
      "settings-motion": MOTION[appearance.motion.level] ?? "",
      "settings-shortcuts": `${plural(shortcutsStore.shortcuts.length, "raccourci", "raccourcis")}${custom ? ` · ${plural(custom, "personnalisé", "personnalisés")}` : ""}`,
      "settings-notifications": [notifs.length ? `Windows : ${notifs.join(", ")}` : "Aucune notification Windows", codec ? `alertes ${codec}` : ""].filter(Boolean).join(" · "),
      "settings-hardware": "Processeur, carte graphique, encodeurs et disques",
    };
  });

  /** Sections sans ligne d'état : résumées dans « En bref ». */
  const brief = $derived((SPACES.find((s) => s.id === "settings")?.sections ?? []).filter((s) => s.windowId in summaries));
</script>

<ServicePage label="Vue d'ensemble des paramètres">
  {#snippet header()}
    <ServiceHeader title={head.title} detail={head.detail} color={head.color} alert={head.alert}>
      {#snippet mark()}<House class="ico" />{/snippet}
      {#snippet alertActions()}<Button variant="secondary" size="sm" onclick={() => open(todo[0]!.id)}>Ouvrir {todo[0]!.name}</Button>{/snippet}
    </ServiceHeader>
  {/snippet}

  <ServiceGrid cols="third">
    <ServicePanel title="État" note="Cliquez une ligne pour ouvrir sa page.">
      <div class="rows">
        {#each statusRows as r (r.key ?? r.id)}
          <div class="row">
            {@render link(r.name, r.detail, `Ouvrir ${r.name}`, () => open(r.id))}
            <span class="state state--{r.tone}">{r.state}</span>
            {#if r.action}<Button variant="secondary" size="sm" disabled={r.action.disabled} onclick={() => void r.action?.run()} aria-label="{r.action.label} : {r.name}">{r.action.label}</Button>{/if}
          </div>
        {/each}
      </div>
    </ServicePanel>

    <ServicePanel title="Réglages modifiés" note={modified.length ? `${plural(modified.length, "réglage diffère", "réglages diffèrent")} des valeurs d'origine.` : "Par rapport aux valeurs d'origine."}>
      {#if modified.length}
        <div class="rows">
          {#each modified as r (r.id)}
            <div class="row">
              {@render link(r.label, `${r.value}, par défaut ${r.defaultValue}`, `Ouvrir ${r.where}`, () => openAt(r))}
              <Button variant="ghost" size="sm" onclick={() => RESET[r.id]()} title="Remettre « {r.label} » sur {r.defaultValue}">Rétablir</Button>
            </div>
          {/each}
        </div>
      {:else}
        <p class="none">Aucun : tout est aux valeurs d'origine.</p>
      {/if}
    </ServicePanel>

    <ServicePanel title="En bref">
      <div class="rows">
        {#each brief as s (s.windowId)}
          <div class="row">
            {@render link(s.label, summaries[s.windowId] ?? "", `Ouvrir ${s.label}`, () => open(s.windowId))}
            <ChevronRight class="ico chev" aria-hidden="true" />
          </div>
        {/each}
        <ServiceRow label="Clic droit de l'Explorateur" wrap detail="« Ouvrir avec RenCodeX » sur les vidéos et « Ajouter à RenCodeX » sur les dossiers. Sous Windows 11 : dans « Afficher plus d'options ».">
          <Switch checked={explorerMenu.enabled} disabled={explorerMenu.busy} label="Ajouter RenCodeX au clic droit de l'Explorateur" onchange={(v) => void explorerMenu.set(v)} />
        </ServiceRow>
      </div>
    </ServicePanel>
  </ServiceGrid>
</ServicePage>

{#snippet link(name: string, detail: string, title: string, go: () => void)}
  <Button variant="bare" class="home-link" {title} onclick={go}><span>{name}</span><small>{detail || " "}</small></Button>
{/snippet}

<style>
  /* Lignes cliquables, au gabarit de <ServiceRow> : elles se partagent la hauteur libre. */
  .rows { flex: 1 0 auto; display: flex; flex-direction: column; margin-top: var(--sp-4); }
  .row {
    flex: 1 0 auto; display: flex; align-items: center; gap: var(--sp-4); min-width: 0;
    min-height: calc(var(--ctl-h-lg) + var(--sp-5)); max-height: calc(var(--ctl-h-lg) * 3); border-top: 1px solid var(--color-border);
  }
  .row:hover { background: var(--row-hover); }
  .row :global(.btn-bare.home-link) { flex: 1 1 0; align-self: stretch; display: flex; flex-direction: column; align-items: stretch; justify-content: center; min-width: 0; text-align: left; font-size: var(--fs-body-lg); line-height: 1.42; color: var(--color-text); }
  .row :global(.home-link > *) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .row small { font-size: var(--fs-xs); color: var(--color-subtext); }
  .row :global(.chev) { flex: none; color: var(--color-subtext2); }
  .state { flex: none; font-size: var(--fs-sm); color: var(--color-subtext); }
  .state--ok { color: var(--color-success); }
  .state--warn { color: var(--color-warning); }
  .state--error { color: var(--color-danger); }
  .none { margin: 0; padding: var(--sp-5) 0; font-size: var(--fs-sm); color: var(--color-subtext); }
</style>

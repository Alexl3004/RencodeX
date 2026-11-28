<!--
  SettingsHomeWindow.svelte — Paramètres › Vue d'ensemble (direction C) : page d'accueil des Paramètres.
    Haut : champ « Rechercher dans tous les réglages » (ouvre la palette, qui indexe chaque réglage), puis
           « État des outils et services » — une ligne par service (état, détail, action rapide existante).
    Puis : « Modifiés par rapport aux valeurs par défaut » (modifiedSettings) — valeur, défaut, emplacement (ouvre la
           section sur la ligne, surlignée) et « Rétablir » (mêmes setters que la section).
    Bas  : les 4 familles (spacesModel) en deux colonnes ; chaque section résume ses valeurs actuelles, un clic l'ouvre.
  Défile si la fenêtre est trop basse. Lecture seule sur les stores ; à l'ouverture, ne relance que les lectures que
  les pages concernées lancent déjà à leur montage (binaire FFmpeg, cache TMDB, quota OpenSubtitles, sauvegardes).
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { Captions, ChevronRight, Cpu, Globe, RotateCcw, Save, ScanSearch, Search, SquareTerminal } from "@lucide/svelte";
  /** Maquette L5-01 : une icône par carte d'état. */
  const STATUS_ICON: Partial<Record<string, typeof Search>> = {
    "settings-ffmpeg": SquareTerminal, "settings-detection": ScanSearch, "settings-opensubtitles": Captions,
    "settings-discord": Globe, "settings-backups": Save,
  };
  /** Carte « Encodeur NVENC » : même page que FFmpeg, mais une clé de liste à part. */
  const NVENC_KEY = "nvenc";
  import { Button } from "#components/base";
  import WindowBody from "./WindowBody.svelte";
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
    void cfg.load().then(() => cfg.runFfmpegCheck(cfg.form.ffmpeg_path));
    void det.load();
    void det.refreshStats();
    void os.load().then(() => { if (os.configured && !os.quota) void os.refreshQuota(); });
    void bot.syncSaved();
    void getBackupSettings().then((s) => (backupSettings = s));
    void refreshBackups();
  });

  const open = (id: WindowId) => void windows.open({ id });

  // ── Recherche : la palette indexe chaque réglage (settingsIndex) ─────────
  const paletteKey = $derived(shortcutLabel("command-palette"));
  function openSearch() {
    window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: "command-palette" }));
  }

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
    batchSummaryAuto: () => encoder.setBatchSummaryAuto(D.batchSummaryAuto),
    autoOpenInfos: () => inspector.setAutoOpenInfos(D.autoOpenInfos),
    nativeNotifyBatch: () => encoder.setNativeNotifyBatch(D.nativeNotifyBatch),
    nativeNotifyFile: () => encoder.setNativeNotifyFile(D.nativeNotifyFile),
  };
  const openAt = (r: ModifiedRow) => void windows.open({ id: r.windowId, ...(r.anchor ? { anchor: r.anchor } : {}) });

  const FREQ: Record<number, string> = { 6: "toutes les 6 h", 12: "toutes les 12 h", 24: "quotidienne", 72: "tous les 3 jours", 168: "hebdomadaire" };
  const freqLabel = (h: number) => FREQ[h] ?? `toutes les ${h} h`;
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
        action: { label: "Détecter ou télécharger…", run: () => ffmpegSetup.open() },
      };
    }
    return { ...base, tone: "ok", state: "Prêt", detail: [c.version, c.path].filter(Boolean).join(" · ") };
  });

  // Maquette L5-01 : carte « Encodeur NVENC » (test de 1 s par codec, lancé à la demande ; résultat partagé avec FFmpeg).
  const nvencRow = $derived.by((): StatusRow => {
    const base = { id: "settings-ffmpeg" as const, key: NVENC_KEY, name: "Encodeur NVENC" };
    const ffOk = !!cfg.ffmpegCheck?.executable;
    const action: Action = {
      label: "Tester l'encodeur", run: () => encoderTest.testAll(cfg.form.ffmpeg_path),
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
      action: { label: "Actualiser le quota", run: () => os.refreshQuota(), disabled: os.quotaLoading },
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
    action: { label: "Sauvegarder maintenant", run: backupNow, disabled: backupBusy },
  }));

  const statusRows = $derived([ffmpegRow, nvencRow, tmdbRow, osRow, botRow, backupRow]);

  // ── Résumés des sections ──────────────────────────────────────────────────
  const MOTION: Record<string, string> = { full: "animations complètes", reduced: "animations réduites", none: "sans animation" };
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
    const langs = os.languages.map(languageLabel).join(", ");
    return {
      "settings-appearance": `${activeThemeName} · interface ${appearance.uiScale} % · ${MOTION[appearance.motion.level] ?? ""}`,
      "settings-shortcuts": `${plural(shortcutsStore.shortcuts.length, "raccourci", "raccourcis")}${custom ? ` · ${plural(custom, "personnalisé", "personnalisés")}` : ""}`,
      "settings-notifications": [notifs.length ? `Windows : ${notifs.join(", ")}` : "aucune notification Windows", codec ? `alertes ${codec}` : ""].filter(Boolean).join(" · "),
      "settings-ffmpeg": cfg.form.ffmpeg_path || "Détection automatique du binaire",
      "settings-detection": det.active ? "Détection du type de contenu active" : det.enabled ? "Activée, clé API manquante" : "Détection désactivée",
      "settings-opensubtitles": os.enabled ? (langs ? `Langues : ${langs}` : "Aucune langue préférée") : "Recherche désactivée",
      "settings-discord": bot.enabled ? `Bot ${bot.status === "connected" ? "connecté" : "hors ligne"}` : "Bot désactivé",
      "settings-backups": backups ? `${plural(backups.length, "sauvegarde conservée", "sauvegardes conservées")} · export et import` : "Export, import et historique",
    };
  });

  /** Familles de l'espace Paramètres (l'accueil, sans famille, n'y figure pas). */
  const families = $derived.by(() => {
    const sections = SPACES.find((s) => s.id === "settings")?.sections ?? [];
    const out: { label: string; items: { id: WindowId; label: string }[] }[] = [];
    for (const s of sections) {
      if (!s.group) continue;
      let f = out.find((x) => x.label === s.group);
      if (!f) out.push((f = { label: s.group, items: [] }));
      f.items.push({ id: s.windowId, label: s.label });
    }
    return out;
  });
</script>

<WindowBody fit>
  <div class="home">
    <header class="home-head">
      <h1>Vue d'ensemble</h1>
      <p>L'état des outils et des services, et un accès direct à chaque réglage.</p>
    </header>
    <Button variant="ghost" class="home-search" onclick={openSearch} aria-label="Rechercher dans tous les réglages">
      <Search class="ico" aria-hidden="true" />
      <span class="hs-ph">Rechercher dans tous les réglages</span>
      {#if paletteKey}<kbd class="hs-kbd">{paletteKey}</kbd>{/if}
    </Button>

    <!-- Maquette L5-01 : « État » en grille de cartes (icône, nom, pastille d'état, détail, action ou accès). -->
    <section class="block" aria-labelledby="home-status">
      <h2 class="cap" id="home-status">État</h2>
      <div class="cards">
        {#each statusRows as r (r.key ?? r.id)}
          {@const Icon = r.key === NVENC_KEY ? Cpu : STATUS_ICON[r.id]}
          <div class="card">
            <div class="card-head">
              {#if Icon}<Icon class="ico card-ico" aria-hidden="true" />{/if}
              <span class="card-name">{r.name}</span>
              <span class="st-state st-state--{r.tone}"><span class="dot" aria-hidden="true"></span>{r.state}</span>
            </div>
            <!-- Détail en police normale ; seule la ligne FFmpeg (version, chemin) se lit comme du code. -->
            <span class={["st-detail", r.id === "settings-ffmpeg" && !r.key && "font-mono"]} title={r.detail}>{r.detail || " "}</span>
            <div class="card-acts">
              {#if r.action}
                <Button variant="secondary" size="md" disabled={r.action.disabled} onclick={() => void r.action?.run()}>{r.action.label}</Button>
              {/if}
              <Button variant="ghost" size="md" onclick={() => open(r.id)} title="Ouvrir {r.name}">{r.name}</Button>
            </div>
          </div>
        {/each}
      </div>
    </section>

    {#if modified.length}
      <section class="block block--mod" aria-labelledby="home-modified">
        <h2 class="cap" id="home-modified">Modifiés par rapport aux valeurs par défaut <span class="cap-n">{modified.length}</span></h2>
        <div class="status">
          {#each modified as r (r.id)}
            <div class="st-row">
              <Button variant="ghost" class="st-open mod-open" onclick={() => openAt(r)} title="Ouvrir {r.where}">
                <span class="st-name">{r.label}</span>
                <span class="mod-val">{r.value} <span class="mod-def">· par défaut : {r.defaultValue}</span></span>
                <span class="mod-where">{r.where}</span>
              </Button>
              <div class="st-action">
                <Button variant="ghost" size="sm" onclick={() => RESET[r.id]()} title="Remettre « {r.label} » sur {r.defaultValue}">
                  <RotateCcw class="ico" aria-hidden="true" /><span>Rétablir</span>
                </Button>
              </div>
            </div>
          {/each}
        </div>
      </section>
    {/if}

    <section class="families" aria-label="Sections des paramètres">
      {#each families as f (f.label)}
        <div class="family">
          <h2 class="cap">{f.label}</h2>
          {#each f.items as it (it.id)}
            <Button variant="ghost" class="sec" onclick={() => open(it.id)}>
              <span class="sec-text">
                <span class="sec-name">{it.label}</span>
                <span class="sec-sum">{summaries[it.id] ?? ""}</span>
              </span>
              <ChevronRight class="ico sec-chev" aria-hidden="true" />
            </Button>
          {/each}
        </div>
      {/each}
    </section>
  </div>
</WindowBody>

<style>
  /* Page posée sur layer-0, largeur bornée et centrée ; séparation par filets et typographie, sans cartes. */
  .home {
    /* La page ne défile pas : seule la liste des réglages modifiés défile si elle devient longue. */
    height: 100%; min-height: 0; box-sizing: border-box; overflow: hidden;
    width: 100%; max-width: var(--settings-home-w); margin: 0;
    padding: var(--sp-7) var(--sp-7) var(--sp-6);
    display: flex; flex-direction: column; gap: var(--sp-7);
  }
  .home-head h1 { margin: 0; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; color: var(--color-text); }
  .home-head p { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .home-head + :global(.btn.home-search) { margin-top: calc(var(--sp-3) - var(--sp-7)); }
  .cap { margin: 0 0 var(--sp-2); font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  #home-status { margin-bottom: var(--sp-4); font-size: var(--fs-body-lg); color: var(--color-text); }

  /* ── État : cartes (couche 1, filet, rayon), deux par ligne ── */
  /* Les six services sur une ligne en plein écran (sans défilement de page) ; ils passent à la ligne si la fenêtre se rétrécit. */
  .home > :global(*) { flex: none; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: var(--sp-4); }
  .card-head .card-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .home > .block--mod { flex: 0 1 auto; min-height: 0; display: flex; flex-direction: column; }
  .block--mod > .status { min-height: 0; overflow-y: auto; }
  .card {
    min-width: 0; display: flex; flex-direction: column; gap: var(--sp-3);
    padding: var(--sp-5); background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .card-head { display: flex; align-items: center; gap: var(--sp-4); min-width: 0; }
  .card-head :global(.card-ico) { flex: none; color: var(--color-subtext); }
  .card-name { flex: 1 1 auto; min-width: 0; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .card .st-state { flex: none; padding: var(--sp-1) var(--sp-4); border-radius: var(--radius-full); background: var(--color-layer-2); font-size: var(--fs-xs); font-weight: 600; }
  .card-acts { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); margin-left: calc(-1 * var(--sp-4)); }
  .card-acts :global(.btn:only-child), .card-acts :global(.btn.btn-ghost) { font-weight: 400; }
  .card-acts :global(.btn.btn-secondary) { margin-left: var(--sp-4); }
  .cap-n { font-weight: 400; color: var(--color-subtext2); margin-left: var(--sp-2); }

  /* Recherche : un champ qui ouvre la palette (même grammaire que le champ de la barre de titre). */
  .home :global(.btn.home-search) {
    flex: none; display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-4);
    width: 100%; height: var(--ctl-h-md); padding: 0 var(--sp-3) 0 var(--sp-4);
    border: 1px solid var(--color-control-stroke); border-radius: var(--r-ctl); background: var(--color-field);
    color: var(--color-subtext); font-weight: 400;
  }
  .hs-ph { flex: 1; min-width: 0; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hs-kbd {
    flex: none; font-family: var(--font-mono); font-size: var(--fs-2xs); color: var(--color-subtext2);
    padding: 0 var(--sp-2); border: 1px solid var(--color-border2); border-radius: var(--r-ctl);
  }

  /* Réglages modifiés : mêmes colonnes que l'état des services (nom · valeur · emplacement · action). */
  .status :global(.btn.st-open.mod-open) { grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) minmax(0, 0.9fr); }
  .status :global(.btn.mod-open .st-name) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mod-val { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--color-text); }
  .mod-def { color: var(--color-subtext); }
  .mod-where { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-accent); }

  /* ── État : colonnes alignées (service · état · détail · action) ── */
  .status { border-top: 1px solid var(--color-border); }
  .st-row {
    display: grid; grid-template-columns: minmax(0, 1fr) var(--settings-home-action-w); align-items: center;
    column-gap: var(--sp-5); border-bottom: 1px solid var(--color-border);
  }
  .status :global(.btn.st-open) {
    display: grid; grid-template-columns: var(--settings-home-name-w) var(--settings-home-state-w) minmax(0, 1fr);
    align-items: center; column-gap: var(--sp-6); justify-content: stretch;
    width: 100%; height: var(--ctl-h-lg); padding: 0 var(--sp-4); border: 0; border-radius: 0;
    font-weight: 400; text-align: left;
  }
  .st-name { font-size: var(--fs-sm); color: var(--color-text); }
  .st-state { display: inline-flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--color-text); }
  .dot { flex: none; width: 8px; height: 8px; border-radius: 50%; }
  .st-state--ok .dot { background: var(--color-success); }
  .st-state--warn .dot { background: var(--color-warning); }
  .st-state--error .dot { background: var(--color-danger); }
  .st-state--off, .st-state--busy { color: var(--color-subtext); }
  .st-state--off .dot { border: 1px solid var(--color-subtext2); }
  .st-state--busy .dot { background: var(--color-subtext2); }
  .st-detail {
    min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .st-action { display: flex; justify-content: flex-end; padding-right: var(--sp-4); }

  /* ── Familles : grille 2 × 2, une ligne cliquable par section (nom + résumé) ── */
  /* Les quatre familles sur une ligne (deux colonnes si la fenêtre est étroite). */
  .families { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); column-gap: var(--sp-7); row-gap: var(--sp-7); align-content: start; }
  @container win (max-width: 1300px) { .families { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .family { min-width: 0; display: flex; flex-direction: column; }
  .family :global(.btn.sec) {
    display: flex; align-items: center; justify-content: space-between; gap: var(--sp-5);
    width: 100%; min-height: calc(var(--ctl-h-lg) + var(--sp-4)); padding: var(--sp-3) var(--sp-4);
    border: 0; border-top: 1px solid var(--color-border); border-radius: 0;
    font-weight: 400; text-align: left;
  }
  .sec-text { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .sec-name { font-size: var(--fs-sm); color: var(--color-text); }
  .sec-sum { font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .family :global(.sec-chev) { flex: none; color: var(--color-subtext2); }

  /* Fenêtre étroite : familles sur une colonne ; la page défile alors (repli). */
  @container win (max-width: 760px) {
    .home { overflow: visible; height: auto; }
    .families { grid-template-columns: minmax(0, 1fr); }
    .status :global(.btn.st-open) { grid-template-columns: var(--settings-home-name-w) minmax(0, 1fr); }
    .st-detail, .mod-where { display: none; }
  }
</style>

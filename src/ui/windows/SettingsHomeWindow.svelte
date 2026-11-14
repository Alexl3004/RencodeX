<!--
  SettingsHomeWindow.svelte — Paramètres › Vue d'ensemble (direction C) : page d'accueil des Paramètres.
    Haut : « État des outils et services » — une ligne par service (état, détail, action rapide existante).
    Bas  : les 4 familles (spacesModel) en deux colonnes ; chaque section résume ses valeurs actuelles, un clic l'ouvre.
  Tient sur un écran, sans défilement. Lecture seule sur les stores ; à l'ouverture, ne relance que les lectures que
  les pages concernées lancent déjà à leur montage (binaire FFmpeg, cache TMDB, quota OpenSubtitles, sauvegardes).
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { ChevronRight } from "@lucide/svelte";
  import { Button } from "#components/base";
  import WindowBody from "./WindowBody.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { SPACES } from "#lib/stores/app/spacesModel";
  import type { WindowId } from "#lib/stores/app/windowsModel";
  import { settingsConfig as cfg } from "#lib/stores/app/settingsConfig.svelte";
  import { ffmpegSetup } from "#lib/stores/app/ffmpegSetup.svelte";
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

  type Tone = "ok" | "warn" | "error" | "off" | "busy";
  type Action = { label: string; run: () => void | Promise<void>; disabled?: boolean };
  type StatusRow = { id: WindowId; name: string; tone: Tone; state: string; detail: string; action?: Action };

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

  const statusRows = $derived([ffmpegRow, tmdbRow, osRow, botRow, backupRow]);

  // ── Résumés des sections ──────────────────────────────────────────────────
  const MOTION: Record<string, string> = { full: "animations complètes", reduced: "animations réduites", none: "sans animation" };
  const EXISTS: Record<string, string> = { skip: "ignorer", number: "numéroter", overwrite: "écraser" };
  const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

  const activeThemeName = $derived(
    appearance.allThemes.find((t) =>
      theme.backgroundColor.toLowerCase() === t.bg && theme.accent.toLowerCase() === t.accent && theme.dark === t.dark,
    )?.label ?? "Thème personnalisé",
  );

  const summaries = $derived.by((): Partial<Record<WindowId, string>> => {
    const custom = Object.keys(shortcutsStore.exportOverrides()).length;
    const notifs = [
      encoder.startRecapAuto && "récapitulatif",
      encoder.batchSummaryAuto && "synthèse de fin de lot",
      (encoder.nativeNotifyBatch || encoder.nativeNotifyFile) && "notifications Windows",
    ].filter(Boolean) as string[];
    const codec = [appearance.codecAlert.hevc && "HEVC", appearance.codecAlert.av1 && "AV1"].filter(Boolean).join(" et ");
    const lib = encoder.librarySort;
    const presets = cfg.form.output_dir_presets?.length ?? 0;
    const langs = os.languages.map(languageLabel).join(", ");
    return {
      "settings-appearance": `${activeThemeName} · interface ${appearance.uiScale} % · ${MOTION[appearance.motion.level] ?? ""}`,
      "settings-shortcuts": `${plural(shortcutsStore.shortcuts.length, "raccourci", "raccourcis")}${custom ? ` · ${plural(custom, "personnalisé", "personnalisés")}` : ""}`,
      "settings-notifications": [notifs.length ? notifs.join(", ") : "aucune notification automatique", codec ? `alertes ${codec}` : ""].filter(Boolean).join(" · "),
      "settings-ffmpeg": cfg.form.ffmpeg_path || "Détection automatique du binaire",
      "settings-paths": `${plural(presets, "dossier enregistré", "dossiers enregistrés")} · sortie existante : ${EXISTS[encoder.onOutputExists] ?? "—"}`,
      "settings-library": lib.enabled ? `Tri automatique · ${plural(5 + (lib.custom_types?.length ?? 0), "type", "types")} de contenu` : "Tri automatique désactivé",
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
    <section class="block" aria-labelledby="home-status">
      <h2 class="cap" id="home-status">État des outils et services</h2>
      <div class="status">
        {#each statusRows as r (r.id)}
          <div class="st-row">
            <Button variant="ghost" class="st-open" onclick={() => open(r.id)} title="Ouvrir {r.name}">
              <span class="st-name">{r.name}</span>
              <span class="st-state st-state--{r.tone}"><span class="dot" aria-hidden="true"></span>{r.state}</span>
              <span class="st-detail">{r.detail}</span>
            </Button>
            <div class="st-action">
              {#if r.action}
                <Button variant="secondary" size="sm" disabled={r.action.disabled} onclick={() => void r.action?.run()}>{r.action.label}</Button>
              {/if}
            </div>
          </div>
        {/each}
      </div>
    </section>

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
    height: 100%; min-height: 0; box-sizing: border-box; overflow: hidden;
    width: 100%; max-width: var(--settings-home-w); margin: 0 auto;
    padding: var(--sp-7) var(--sp-7) var(--sp-6);
    display: flex; flex-direction: column; gap: var(--sp-7);
  }
  .cap { margin: 0 0 var(--sp-2); font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }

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
    font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .st-action { display: flex; justify-content: flex-end; padding-right: var(--sp-4); }

  /* ── Familles : grille 2 × 2, une ligne cliquable par section (nom + résumé) ── */
  .families { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: calc(var(--sp-7) * 2); row-gap: var(--sp-7); align-content: start; }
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
    .st-detail { display: none; }
  }
</style>

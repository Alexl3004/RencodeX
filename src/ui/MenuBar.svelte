<!--
  MenuBar.svelte — barre de menus RÉDUITE (direction « Studio », lot 5b) : Encodage · Paramètres, dans la barre de titre.
  La navigation passe par le rail et les espaces de travail ; la barre ne garde que des RÉGLAGES RAPIDES (#lib/stores/app/
  quickMenus) : Encodage › Presets ▸, Attribution automatique ▸, Dossier de sortie ▸ ; Paramètres › Apparence ▸,
  Notifications ▸, Bibliothèque ▸, Détection ▸, OpenSubtitles ▸, FFmpeg ▸, Bot Discord ▸, Sauvegardes ▸. Les actions de
  l'ancien menu Fichier sont dans la barre de la file (« Ajouter ▾ », « ⋯ ») et la palette. La description ci-dessous
  reste valable pour les sous-menus gardés (les autres restent dans le code, sans déclencheur dans la barre).
  Rôle face au rail (choix produit, à conserver) : les menus donnent un accès DIRECT à une section ou à un réglage, le rail
  ramène à un espace. Le titre du menu de l'espace affiché porte un trait d'accent (`aria-current`), son infobulle donne le
  raccourci de l'espace, et l'entrée de la section affichée porte le liseré `current` de <MenuItem>.

  Chaque entrée porte le `WindowId` d'UNE section (une fenêtre = une section, voir windowsModel.ts) et l'ouvre via
  windows.open ; « Visite guidée » (`help-tour`) lance la visite, aussi via windows.open. Les menus sont des <Menu>
  du design system ; ce composant ajoute le comportement d'une barre de menus Windows :
    - un menu ouvert : le survol d'un autre titre bascule dessus, ← / → aussi ;
    - ↓ sur un titre ouvre son menu ; ← / → déplacent le focus entre titres (menus fermés) ;
    - Échap / clic en dehors referme et rend le focus au titre.
  Encodage › « Presets ▸ » : sous-menu latéral du <Menu> (flip à gauche si la place manque, largeur auto) listant les préréglages
  (coche sur l'actif, icône, binding de Ctrl+P sur l'entrée active), puis « Créer un préréglage… », « Importer un préréglage… » (fichier de
  preset seul, avec aperçu des conflits de nom avant d'écrire) et « Bibliothèque des préréglages… » (où chaque préréglage s'exporte et se modifie). « Attribution automatique ▸ » est un sous-menu de PREMIER niveau,
  juste après « Presets ▸ » : 2 radios (Un seul préréglage / Selon des règles) calqués sur `encoder.assignMode`, + « Configurer les règles… ».
  Sous-menus « en ligne » (Paramètres › « Sauvegardes ▸ » / « Notifications ▸ » / « Affichage ▸ » / « Détection ▸ » / « Bot Discord ▸ », Aide › « À propos ▸ ») : l'entrée qui les porte devient leur déclencheur, à sa place ;
  chacun porte de vraies actions rapides (sauvegarder maintenant, exporter / importer la configuration, activer un type de notification Discord,
  tester la connexion du bot, rechercher une mise à jour) et se termine par l'ouverture de la fenêtre complète.
  Encodage › « Règles audio ▸ » / « Vérification ▸ » : mêmes sous-menus en ligne, faits de bascules (cases, radios) sur les réglages de leur
  fenêtre (contenu : encodingMenuModel.ts) ; les choix ne ferment pas le menu, la dernière ligne ouvre la fenêtre complète.
  Nommage › « Nom de sortie ▸ » (modèles, puis mise en forme et team en second niveau) / « Langues ▸ » / « Banc d'essai ▸ » : mêmes sous-menus
  en ligne (contenu : namingMenuModel.ts) ; les choix (case à cocher, radios) ne ferment pas le menu, « Copier » et « Régénérer » le ferment ;
  « Team ▸ » mémorise les dernières teams (recentTeams).
  Fichier › « Dossier de sortie ▸ » : sous-menu en ligne (dossiers prédéfinis, Parcourir…, dossier par défaut, politique « Si le fichier existe », enregistrer / retirer le dossier actuel) ; sa dernière ligne ouvre « Dossiers et chemins ».
  Leur contenu vient de modèles purs (settingsMenuModel.ts, helpMenuModel.ts) ; une action en cours n'est pas `disabled` (le focus quitterait le
  menu et le clavier serait perdu) mais `aria-disabled`, et sa fonction ignore le clic.
  Le fond du <Menu> couvre la barre : le survol est donc détecté par position (pointermove), pas par les boutons.
-->
<script lang="ts">
  import { tick } from "svelte";
  import { CircleCheck, Download, Folder, HardDrive, Layers, ListVideo, Pause, Play, Plus, SlidersHorizontal, Volume1 } from "@lucide/svelte";
  import { Button, Menu, MenuItem, MenuSeparator } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { settingsConfig as cfg } from "#lib/stores/app/settingsConfig.svelte";
  import { menuRequest } from "#lib/stores/app/menuRequest.svelte";
  import { presetIconByKey } from "#lib/stores/encoding/presetIcons";
  import { shortcutLabel, withShortcut, type ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { spaceOf, type SpaceId } from "#lib/stores/app/spacesModel";
  import { shortcutForWindow } from "#lib/stores/prefs/shortcutsModel";
  import { AUTO_ASSIGN_LABEL, AUTO_ASSIGN_VALUE, buildAutoAssignMenu, buildPresetMenuItems, presetsEntryValue, type AssignMode } from "#lib/stores/app/presetsMenuModel";
  import { openPresetCreator, openPresetsSection } from "#lib/stores/app/presetsCreate";
  import { requestNewPreset } from "#lib/stores/app/presetsEditor.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { about } from "#lib/stores/app/about.svelte";
  import { buildAboutMenu } from "#lib/stores/app/helpMenuModel";
  import { checkedLabel } from "#lib/stores/app/radioMenuModel";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { THEME_MODES, theme, type ThemeMode } from "#lib/stores/appearance/theme.svelte";
  import type { Density, FontScale, ListLines } from "#lib/stores/appearance/appearanceModel";
  import type { MotionLevel, MotionSpeed } from "#lib/stores/appearance/motionModel";
  import type { CodecAlertRow } from "#lib/stores/appearance/codecAlertPrefsModel";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { recentTeams } from "#lib/stores/app/recentTeams.svelte";
  import { recentFolders } from "#lib/stores/app/recentFolders.svelte";
  import ClearSessionMenuItem from "./menus/ClearSessionMenuItem.svelte";
  import { profileSwitchBlocked } from "#lib/actions/libraryProfiles.svelte";
  import { exportConfig, transfer } from "#lib/actions/configTransfer.svelte";
  import { importPresetFromFile } from "#lib/actions/presetTransfer.svelte";
  import { detectionSettings as detection } from "#lib/stores/prefs/detectionSettings.svelte";
  import { detectionHistory } from "#lib/stores/prefs/detectionHistory.svelte";
  import { openSubtitlesSettings as openSubtitles } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
  import { ffmpegSetup } from "#lib/stores/app/ffmpegSetup.svelte";
  import { INLINE_SUBMENU_LABELS, PRESETS_SUBMENU_LABEL, submenuEntries, type InlineSubmenuId, type MenuId, type WindowId } from "#lib/stores/app/windowsModel";
  import { BAR_MENUS, quickMenuRows } from "#lib/stores/app/quickMenus";
  import { SettingsMenus } from "./menubar/settingsMenus.svelte";
  import { EncodingMenus } from "./menubar/encodingMenus.svelte";
  import { NamingMenus } from "./menubar/namingMenus.svelte";

  let openMenu = $state<{ id: MenuId; x: number; y: number } | null>(null);
  let barEl = $state<HTMLElement | null>(null);
  const isOpen = $derived(openMenu !== null);
  /** Nouvelle version disponible : point sur « Aide » et pastille sur « À propos » (plus de notification). */
  const updateAvailable = $derived(about.status === "available");
  const def = $derived(openMenu ? BAR_MENUS.find((m) => m.id === openMenu!.id) ?? null : null);

  // ── Rôle des menus face au rail : accès DIRECT à une section précise. Le menu de l'espace affiché porte le même
  //    repère que l'icône du rail, la section affichée est marquée dans le menu, et l'infobulle du titre donne le
  //    raccourci de l'espace (le même que celui du rail). ──
  const SPACE_MENU: Record<SpaceId, MenuId> = { presets: "encoding", naming: "renaming", stats: "stats", settings: "settings", help: "help" };
  const MENU_SHORTCUT: Partial<Record<MenuId, ShortcutId>> = {
    encoding: "goto-presets", renaming: "goto-renaming", stats: "goto-stats", settings: "goto-settings", help: "open-help",
  };
  /** Section affichée (fenêtre d'outil en place), `null` sur l'Accueil. */
  const currentWindow = $derived<WindowId | null>(windows.current?.id ?? null);
  /** Menu dont l'espace est affiché. */
  const activeMenu = $derived.by<MenuId | null>(() => {
    const space = spaceOf(currentWindow);
    return space ? SPACE_MENU[space.id] : null;
  });
  const triggerTitle = (id: MenuId, label: string): string | undefined => {
    const sc = MENU_SHORTCUT[id];
    return sc ? withShortcut(label, sc) : undefined;
  };
  /** Sous-menu latéral ouvert (nom de l'entrée parente, `bind:sub` de <Menu>). */
  let sub = $state<string | null>(null);
  /** Sous-sous-menu ouvert (2ᵉ niveau, ex. Notifications › Windows), `bind:sub2` de <Menu>. */
  let sub2 = $state<string | null>(null);
  /** Sous-menu « Presets » : seulement dans le menu qui porte des entrées `parent: "presets"` (Encodage). */
  const presetsSubEntries = $derived(def ? submenuEntries(def, "presets") : []);
  const presetItems = $derived(
    buildPresetMenuItems(encoder.allEncodePresets(), encoder.activePresetId, shortcutLabel("cycle-preset")),
  );

  const autoAssign = $derived(buildAutoAssignMenu(encoder.assignMode));
  /** Valeurs courantes affichées à droite des deux entrées de sous-menu (M3). */
  const presetsValue = $derived(presetsEntryValue(presetItems) ?? undefined);
  const autoAssignValue = $derived(AUTO_ASSIGN_VALUE[encoder.assignMode]);

  /** Lignes génériques du menu ouvert (entrées simples + déclencheurs des sous-menus en ligne), dans l'ordre. */
  const rows = $derived(def ? quickMenuRows(def.id) : []);

  // Aide › À propos ▸ : état en direct de `about` (la vérification peut se terminer menu ouvert).
  const aboutMenu = $derived(
    buildAboutMenu({ version: about.version, status: about.status, latestVersion: about.latestVersion, lastCheckedAt: about.lastCheckedAt }),
  );

  // Sous-menus Paramètres, Encodage et Nommage : état et actions dans ui/menubar (un objet par menu).
  const menuCtx = { close: (restore: boolean) => void hide(restore) };
  const S = new SettingsMenus(menuCtx);
  const E = new EncodingMenus(menuCtx);
  const N = new NamingMenus(menuCtx);





  /** Valeur courante à droite d'un sous-menu en ligne (rien pour « Notifications » : pas de valeur unique). */
  const inlineValue = (name: InlineSubmenuId): string | undefined =>
    name === "backups" ? S.backupsMenu.value
      : name === "about" ? aboutMenu.value
      : name === "display" ? S.displayMenu.value
      : name === "motion" ? checkedLabel(S.displayMenu.motionLevels)
      : name === "ffmpeg" ? S.ffmpegMenu.value
      : name === "naming-langtags" ? N.langTagsMenu.value
      : name === "discord" ? S.discordMenu.value
      : name === "detection" ? S.detectionMenu.value
      : name === "opensubtitles" ? S.openSubtitlesMenu.value
      : name === "naming-template" ? N.templateMenu.value
      : name === "encoding-audio" ? E.audioMenu.value
      : name === "encoding-verify" ? E.verifyMenu.value
      : name === "library" ? (E.showProfiles ? `${E.libraryMenu.value} · ${E.activeProfileName}` : E.libraryMenu.value)
      : name === "output" ? (encoder.outputDir ? E.dirName(encoder.outputDir) : undefined)
      : undefined;

  /** Nom du sous-menu → libellé du panneau latéral (accessibilité). */
  const flyLabelOf = (name: string | null): string =>
    name === "auto-assign" ? AUTO_ASSIGN_LABEL
      : name === "recent-folders" ? RECENT_FOLDERS_LABEL
      : name !== null && name in INLINE_SUBMENU_LABELS ? INLINE_SUBMENU_LABELS[name as InlineSubmenuId]
      : PRESETS_SUBMENU_LABEL;

  /** Nom du sous-sous-menu → libellé du panneau (accessibilité). */
  const fly2LabelOf = (name: string | null): string | undefined => {
    if (!name) return undefined;
    const labels: Record<string, string> = {
      [S.notificationsMenu.row.id]: S.notificationsMenu.row.label,
      "display-mode": "Mode",
      "display-theme": S.displayMenu.themeHeading,
      "display-density": S.displayMenu.densityHeading,
      "display-scale": S.displayMenu.uiScaleHeading,
      "display-font": S.displayMenu.fontScaleHeading,
      "display-lines": S.displayMenu.listLinesHeading,
      "display-radius": S.displayMenu.radiusHeading,
      "audio-preset": E.audioMenu.presetHeading,
      "audio-bitrate": E.audioMenu.bitrateHeading,
      "verify-quality": E.verifyMenu.qualityHeading,
      "verify-size": E.verifyMenu.sizeHeading,
      "verify-source": E.verifyMenu.sourceHeading,
      "library-review": E.libraryMenu.reviewHeading,
      "library-profile": "Profil de rangement",
      "library-file": E.libraryMenu.fileHeading ?? "",
      "output-default": "Dossier par défaut",
      "output-exists": "Si le fichier existe",
      "detection-key": "Clé API TMDB",
      "detection-cache": "Cache",
      "detection-history": "Historique",
      "os-credentials": S.openSubtitlesMenu.credentials.heading,
      "os-quota": S.openSubtitlesMenu.quota.heading,
      "os-languages": S.openSubtitlesMenu.languages.heading,
      "discord-control": "Contrôle du bot",
      "discord-notif": S.discordMenu.notifHeading,
      ...Object.fromEntries(S.notificationsMenu.groups.map((g) => [g.id, g.label])),
      ...Object.fromEntries(N.formatMenu.groups.map((g) => [`format-${g.id}`, g.heading])),
      "naming-team": "Team",
    };
    return labels[name];
  };


  /** « Rechercher des mises à jour » : sans fenêtre, le menu reste ouvert pour voir le résultat ; `checkNow` ignore l'appel pendant une opération. */
  function checkForUpdates() {
    void about.checkNow();
  }

  /** Indice de raccourci d'une entrée de menu qui ouvre `windowId` (ex. « Ctrl+Maj+E »), ou `undefined`. Suit les réglages utilisateur. */
  const hintOf = (windowId: WindowId): string | undefined => {
    const id = shortcutForWindow(windowId);
    return (id && shortcutLabel(id)) || undefined;
  };

  // ── Fichier : ouvrir des fichiers / un dossier, même évènement que le clavier (ShortcutManager) : mêmes gardes ──
  const runShortcut = (id: string) => window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: id }));
  // Menu Encodage (maquette L1-11) : une icône par entrée ; les sous-menus de réglage rapide restent (valeur à droite).
  const ENCODING_ICONS: Partial<Record<string, typeof Folder>> = {
    "encoding-audio": Volume1, "encoding-verify": CircleCheck, output: Folder, library: HardDrive,
  };
  const ENCODING_LABELS: Partial<Record<string, string>> = { output: "Sortie" };

  // ── Fichier › Dossiers récents ▸ : mêmes dossiers que l'état vide de la file ; un clic rescanne le dossier
  //    (évènement `app:scan-folder`, même chemin que « Ouvrir un dossier… », voir ShortcutManager). ──
  const RECENT_FOLDERS_LABEL = "Dossiers récents";
  function rescanFolder(path: string) {
    void hide(false);
    window.dispatchEvent(new CustomEvent("app:scan-folder", { detail: path }));
  }

  // loadDirConfig() est rappelé après chaque sauvegarde des réglages (évènement émis par la fenêtre Chemins).
  $effect(() => {
    const onConfigSaved = () => encoder.loadDirConfig();
    window.addEventListener("rencodex:config-saved", onConfigSaved);
    return () => window.removeEventListener("rencodex:config-saved", onConfigSaved);
  });

  function trigger(id: MenuId): HTMLElement | null {
    return barEl?.querySelector<HTMLElement>(`[data-menu-trigger="${id}"]`) ?? null;
  }

  function show(id: MenuId) {
    const r = trigger(id)?.getBoundingClientRect();
    if (r) {
      openMenu = { id, x: r.left, y: r.bottom + 4 }; // 4 px entre le titre et son menu
      sub = null;
      S.menuNow = Date.now();
      if (id === "settings") {
        void S.refreshBackups();
        void S.refreshDiscordNotif();
        void detection.load();
        void detection.refreshStats();
        void openSubtitles.load(); // état relu (import, autre fenêtre) ; une saisie en cours dans la fenêtre n'est pas écrasée
        void S.bot.syncSaved(); // identifiants enregistrés relus (export / import, autre fenêtre) ; ignoré si la fenêtre Bot Discord est ouverte
        if (!ffmpegSetup.busy) void ffmpegSetup.refresh(); // état de FFmpeg (version, prêt) relu pour « FFmpeg ▸ »
      }
      if (id === "encoding") void cfg.load(); // chemins enregistrés et défaut relus avant d'ouvrir « Dossier de sortie ▸ »
      if (id === "help") void about.init(); // version lue avant l'ouverture de « À propos ▸ » (idempotent)
    }
  }

  /** Ferme le menu ; `restore` rend le focus à son titre (Échap, clic en dehors). */
  async function hide(restore: boolean) {
    const id = openMenu?.id;
    openMenu = null;
    sub = null;
    if (restore && id) {
      await tick();
      trigger(id)?.focus({ preventScroll: true });
    }
  }

  function pick(id: WindowId, anchor?: string) {
    openMenu = null; // sans rendre le focus : la fenêtre qui s'ouvre le prend
    sub = null;
    // `open` remplace une AUTRE fenêtre ouverte, et consulte la garde de la fenêtre remplacée / remontée (ex. token Discord
    // non enregistré). `help-tour` ferme d'abord la fenêtre ouverte (garde consultée) puis lance la visite.
    void windows.open(anchor ? { id, anchor } : { id });
  }

  /** Choisit le préréglage global (le mode d'attribution ne change pas) ; ferme le menu. */
  function pickPreset(id: string) {
    openMenu = null;
    sub = null;
    encoder.applyPreset(id);
  }

  /**
   * « Attribution automatique » : choisit le mode (exclusif) et ferme le menu. `setAssignMode` réapplique lui-même
   * les préréglages automatiques (`filesStore.reapplyAutoPresets`) : pas d'appel en double ici. Mode déjà actif : rien à rejouer.
   */
  function pickAssignMode(mode: AssignMode) {
    openMenu = null;
    sub = null;
    if (mode !== encoder.assignMode) encoder.setAssignMode(mode);
  }

  /** « Configurer les profils… / les règles… » : ferme le menu, ouvre les réglages d'attribution sur la section du mode actif. */
  function configureAutoAssign(anchor?: string) {
    openMenu = null; // sans rendre le focus : la fenêtre qui s'ouvre le prend
    sub = null;
    void openPresetsSection(windows, anchor);
  }

  /** « Importer un préréglage… » : dialogue natif sans fenêtre ; le menu se ferme (le dialogue prend le focus), l'aperçu des conflits et le retour suivent. */
  function importPreset() {
    if (transfer.busy) return;
    openMenu = null;
    sub = null;
    void importPresetFromFile();
  }

  /** « Créer un préréglage… » : ferme l'éventuel autre outil (garde consultée), ouvre la fenêtre de l'éditeur en création. */
  function createPreset() {
    openMenu = null; // sans rendre le focus : la fenêtre qui s'ouvre le prend
    sub = null;
    void openPresetCreator(windows, requestNewPreset);
  }

  function neighbour(id: MenuId, delta: number): MenuId {
    const i = BAR_MENUS.findIndex((m) => m.id === id);
    return BAR_MENUS[(i + delta + BAR_MENUS.length) % BAR_MENUS.length].id;
  }

  // Menu ouvert : bascule au survol d'un autre titre et aux flèches ← / → (phase de capture : <Menu> consomme les flèches).
  $effect(() => {
    if (!isOpen) return;
    const onMove = (e: PointerEvent) => {
      for (const m of BAR_MENUS) {
        const r = trigger(m.id)?.getBoundingClientRect();
        if (!r) continue;
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
          if (openMenu && openMenu.id !== m.id) show(m.id);
          return;
        }
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (!openMenu || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      // Dans le sous-menu (← revient à l'entrée) ou sur l'entrée qui l'ouvre (→ y entre) : <Menu> gère la flèche.
      const a = document.activeElement as HTMLElement | null;
      if (a?.closest(".menu-fly") || (e.key === "ArrowRight" && a?.dataset.sub)) return;
      e.preventDefault();
      e.stopPropagation();
      show(neighbour(openMenu.id, e.key === "ArrowRight" ? 1 : -1));
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("keydown", onKey, true);
    };
  });

  // Fil d'Ariane d'une fenêtre d'outils : le premier segment du titre demande l'ouverture du menu qui la porte.
  $effect(() => {
    const id = menuRequest.pending;
    if (!id) return;
    menuRequest.clear();
    show(id);
    trigger(id)?.focus();
  });

  // Menus fermés : ↓ ouvre, ← / → déplacent le focus d'un titre à l'autre.
  function onBarKeydown(e: KeyboardEvent) {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-menu-trigger]");
    if (!el || openMenu) return;
    const id = el.dataset.menuTrigger as MenuId;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      show(id);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      trigger(neighbour(id, e.key === "ArrowRight" ? 1 : -1))?.focus();
    }
  }

  // Écouteur posé en code : <nav> n'est pas un élément interactif (pas d'attribut onkeydown sans avertissement a11y).
  $effect(() => {
    const el = barEl;
    if (!el) return;
    el.addEventListener("keydown", onBarKeydown);
    return () => el.removeEventListener("keydown", onBarKeydown);
  });
</script>

<nav class="menubar" aria-label="Menus" bind:this={barEl}>
  {#each BAR_MENUS as m (m.id)}
    <Button
      variant="ghost"
      size="sm"
      class={activeMenu === m.id ? "menubar-trigger menubar-trigger--on" : "menubar-trigger"}
      data-menu-trigger={m.id}
      data-tour={m.dataTour}
      aria-haspopup="menu"
      aria-expanded={openMenu?.id === m.id}
      aria-current={activeMenu === m.id ? "page" : undefined}
      title={triggerTitle(m.id, m.label)}
      aria-label={m.id === "help" && updateAvailable ? `${m.label}, mise à jour disponible`
        : m.id === "settings" && S.discordAlert ? `${m.label}, bot Discord en erreur` : undefined}
      onclick={() => (openMenu?.id === m.id ? void hide(true) : show(m.id))}
    >{m.label}{#if m.id === "help" && updateAvailable}<span class="menubar-dot" aria-hidden="true"></span>{:else if m.id === "settings" && S.discordAlert}<span class="menubar-dot menubar-dot--danger" aria-hidden="true"></span>{/if}</Button>
  {/each}
</nav>

<!-- Entrée du sous-menu qui ouvre un sous-sous-menu (2ᵉ niveau) : libellé + valeur courante + chevron. -->
{#snippet subEntry(id: string, label: string, value?: string)}
  <MenuItem sub={id} expanded={sub2 === id} {value} reserve="check" onclick={() => (sub2 = id)}>
    <span class="preset-label">{label}</span>
  </MenuItem>
{/snippet}

{#if openMenu && def}
  {#key openMenu.id}
    <Menu x={openMenu.x} y={openMenu.y} anchor="element" label={def.label} onclose={() => void hide(true)} bind:sub bind:sub2 flyRole="menu" flyLabel={flyLabelOf(sub)} fly2Label={fly2LabelOf(sub2)}>
      {#if openMenu.id === "file"}
        <MenuItem disabled={encoder.encoding} hint={shortcutLabel("add-files") ?? undefined} onclick={() => { void hide(false); runShortcut("add-files"); }}>Ajouter des fichiers…</MenuItem>
        <MenuItem disabled={encoder.encoding} hint={shortcutLabel("scan-folder") ?? undefined} onclick={() => { void hide(false); runShortcut("scan-folder"); }}>Ajouter un dossier…</MenuItem>
        {#if recentFolders.list.length > 0}
          <MenuItem sub="recent-folders" expanded={sub === "recent-folders"} value={String(recentFolders.list.length)} onclick={() => (sub = "recent-folders")}>{RECENT_FOLDERS_LABEL}</MenuItem>
        {/if}
        <!-- « Vider la session » : action sur la file, donc ici (et non dans Aide) ; confirmée dans le menu. -->
        <MenuSeparator />
        <ClearSessionMenuItem onclose={() => { openMenu = null; sub = null; }} />
      {/if}
      {#if presetsSubEntries.length > 0}
        <MenuItem sub="presets" expanded={sub === "presets"} value={presetsValue} current={currentWindow === "encoding-presets"} onclick={() => (sub = "presets")}>
          <SlidersHorizontal class="ico-sm shrink-0" aria-hidden="true" />{PRESETS_SUBMENU_LABEL}
        </MenuItem>
        <!-- Maquette L1-11 : « Créer un préréglage… » directement dans le menu. -->
        <MenuItem hint={shortcutLabel("create-preset") ?? undefined} onclick={() => { void hide(false); runShortcut("create-preset"); }}>
          <Plus class="ico-sm shrink-0" aria-hidden="true" />Créer un préréglage…
        </MenuItem>
      {/if}
      <!-- Après « Presets ▸ », avant « Règles audio » : sous-menu de bascule rapide + « Configurer… » (ouvre ses réglages). -->
      {#if presetsSubEntries.length > 0}
        <MenuItem sub="auto-assign" expanded={sub === "auto-assign"} value={autoAssignValue} onclick={() => (sub = "auto-assign")}>
          <Layers class="ico-sm shrink-0" aria-hidden="true" />{AUTO_ASSIGN_LABEL}
        </MenuItem>
      {/if}
      {#each rows as row (row.kind === "submenu" ? row.sub : row.entry.windowId)}
        {#if row.entry.separatorBefore || (openMenu.id === "encoding" && row.kind === "submenu" && row.sub === "output")}<MenuSeparator />{/if}
        {#if row.kind === "submenu"}
          {@const RowIcon = openMenu.id === "encoding" ? ENCODING_ICONS[row.sub] : undefined}
          <MenuItem
            sub={row.sub}
            expanded={sub === row.sub}
            value={inlineValue(row.sub)}
            current={row.entry.windowId === currentWindow}
            onclick={() => (sub = row.sub)}
          >
            {#if row.sub === "discord"}<span class="menu-dot" style:background={S.discordMenu.dotColor} aria-hidden="true"></span>{/if}
            {#if RowIcon}<RowIcon class="ico-sm shrink-0" aria-hidden="true" />{/if}
            {(openMenu.id === "encoding" ? ENCODING_LABELS[row.sub] : undefined) ?? INLINE_SUBMENU_LABELS[row.sub]}
            {#if row.sub === "about" && updateAvailable}<span class="menu-update">Mise à jour{about.latestVersion ? ` v${about.latestVersion}` : ""}</span>{/if}
          </MenuItem>
        {:else}
          <MenuItem hint={hintOf(row.entry.windowId)} current={row.entry.windowId === currentWindow} onclick={() => pick(row.entry.windowId)}>{row.entry.label}</MenuItem>
        {/if}
      {/each}
      <!-- Encodage : bascules de la revue avant le lot, du lot en cours et de la synthèse de fin (mêmes réglages que Déroulement du lot) ; le menu reste ouvert. -->
      {#if openMenu.id === "encoding"}
        <!-- Maquette L1-11 : « Déroulement du lot », puis Lancer / Mettre en pause ; la bascule de la revue reste ici. -->
        <MenuItem hint={hintOf("encoding-batch")} current={currentWindow === "encoding-batch"} onclick={() => pick("encoding-batch")}>
          <ListVideo class="ico-sm shrink-0" aria-hidden="true" />Déroulement du lot
        </MenuItem>
        <MenuItem checked={encoder.startRecapAuto} checkbox
          title="Afficher la revue du lot (réglages, fichiers, destinations) avant chaque lancement ; décoché : le lot démarre directement"
          onclick={() => encoder.setStartRecapAuto(!encoder.startRecapAuto)}>
          <span class="preset-label">Revue avant l'encodage</span>
        </MenuItem>
        <MenuItem checked={encoder.batchRunAuto} checkbox
          title="Afficher le lot en cours à la place de la file au lancement ; décoché : la file reste affichée, le lot s'ouvre depuis la barre du bas"
          onclick={() => encoder.setBatchRunAuto(!encoder.batchRunAuto)}>
          <span class="preset-label">Lot en cours au lancement</span>
        </MenuItem>
        <MenuItem checked={encoder.batchSummaryAuto} checkbox
          title="Ouvrir la synthèse à la fin des lots de plusieurs fichiers, hors annulation ; décoché : bouton « Synthèse » du bandeau du bas"
          onclick={() => encoder.setBatchSummaryAuto(!encoder.batchSummaryAuto)}>
          <span class="preset-label">Synthèse à la fin du lot</span>
        </MenuItem>
        <MenuSeparator />
        <MenuItem disabled={encoder.encoding} hint={shortcutLabel("start-encoding") ?? undefined} onclick={() => { void hide(false); runShortcut("start-encoding"); }}>
          <Play class="ico-sm shrink-0" aria-hidden="true" />Lancer l'encodage
        </MenuItem>
        <MenuItem disabled={!encoder.encoding} hint={shortcutLabel("pause-resume") ?? undefined} onclick={() => { void hide(false); runShortcut("pause-resume"); }}>
          <Pause class="ico-sm shrink-0" aria-hidden="true" />{encoder.paused ? "Reprendre" : "Mettre en pause"}
        </MenuItem>
      {/if}

      {#snippet fly()}
        {#if sub === "recent-folders"}
          {#each recentFolders.list as f (f.path)}
            <MenuItem disabled={encoder.encoding} title={f.path} value="{f.count} fichier{f.count > 1 ? 's' : ''}" onclick={() => rescanFolder(f.path)}>
              <span class="preset-label">{E.shortPath(f.path)}</span>
            </MenuItem>
          {/each}
          <MenuSeparator />
          <MenuItem onclick={() => { for (const f of [...recentFolders.list]) recentFolders.forget(f.path); void hide(true); }}>
            <span class="preset-label">Vider la liste</span>
          </MenuItem>
        {:else if sub === "output"}
          {#each E.outputChoices as dir (dir)}
            <MenuItem checked={dir === encoder.outputDir} disabled={encoder.encoding} title={dir} onclick={() => { void hide(false); E.setOutputDir(dir); }}>
              <span class="preset-label">{E.shortPath(dir)}</span>
            </MenuItem>
          {/each}
          <MenuItem reserve="check" disabled={encoder.encoding} onclick={() => { void hide(false); void E.pickOutputDir(); }}><span class="preset-label">Parcourir…</span></MenuItem>
          <MenuSeparator />
          {@render subEntry("output-default", "Dossier par défaut", E.defaultDir ? E.dirName(E.defaultDir) : "Téléchargements")}
          {@render subEntry("output-exists", "Si le fichier existe", E.existsLabel)}
          <MenuSeparator />
          <MenuItem reserve="check" disabled={!encoder.outputDir} onclick={() => void (E.currentSaved ? cfg.removePreset(encoder.outputDir) : cfg.addPreset(encoder.outputDir))}>
            <span class="preset-label">{E.currentSaved ? "Retirer le dossier actuel des chemins" : "Enregistrer le dossier actuel dans les chemins"}</span>
          </MenuItem>
          <MenuItem reserve="check" hint={hintOf("settings-paths")} onclick={() => pick("settings-paths")}><span class="preset-label">Gérer les chemins…</span></MenuItem>
        {:else if sub === "auto-assign"}
          {#each autoAssign.radios as r (r.mode)}
            <MenuItem checked={r.checked} disabled={encoder.encoding} onclick={() => pickAssignMode(r.mode)}>
              <span class="preset-label">{r.label}</span>
            </MenuItem>
          {/each}
          <MenuSeparator />
          <MenuItem reserve="check" hint={shortcutLabel("open-auto-assign") ?? undefined} onclick={() => configureAutoAssign(autoAssign.configure?.anchor)}>
            <span class="preset-label">{autoAssign.configure?.label ?? "Configurer…"}</span>
          </MenuItem>
        {:else if sub === "encoding-audio"}
          {@render subEntry("audio-preset", E.audioMenu.presetHeading, E.audioMenu.value)}
          {@render subEntry("audio-bitrate", E.audioMenu.bitrateHeading, checkedLabel(E.audioMenu.bitrates))}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("encoding-audio")} onclick={() => pick("encoding-audio")}>
            <span class="preset-label">{E.audioMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "encoding-verify"}
          {#each E.verifyMenu.toggles as t (t.id)}
            <MenuItem checked={t.checked} checkbox onclick={() => E.toggleVerify(t.id, !t.checked)}><span class="preset-label">{t.label}</span></MenuItem>
          {/each}
          <MenuSeparator />
          {@render subEntry("verify-quality", E.verifyMenu.qualityHeading, checkedLabel(E.verifyMenu.qualityRadios))}
          {@render subEntry("verify-size", E.verifyMenu.sizeHeading, checkedLabel(E.verifyMenu.sizeRadios))}
          {@render subEntry("verify-source", E.verifyMenu.sourceHeading, checkedLabel(E.verifyMenu.sourceRadios))}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("encoding-verify")} onclick={() => pick("encoding-verify")}>
            <span class="preset-label">{E.verifyMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "library"}
          {#if E.showProfiles}
            {@render subEntry("library-profile", "Profil", E.activeProfileName)}
            <MenuSeparator />
          {/if}
          {#each E.libraryMenu.toggles as t (t.id)}
            <MenuItem checked={t.checked} checkbox onclick={() => E.toggleLibrary(t.id, !t.checked)}>
              <span class="preset-label">{t.label}</span>
            </MenuItem>
          {/each}
          <MenuItem readonly reserve="check"><span class="preset-label">{E.libraryMenu.rootLine}</span></MenuItem>
          <MenuItem reserve="check" onclick={() => void E.pickLibraryRoot()}><span class="preset-label">{E.libraryMenu.rootPickLabel}</span></MenuItem>
          <MenuSeparator />
          {@render subEntry("library-review", E.libraryMenu.reviewHeading, checkedLabel(E.libraryMenu.reviewRadios))}
          {#if E.libraryMenu.fileRadios}
            {@render subEntry("library-file", E.libraryMenu.fileHeading ?? "", checkedLabel(E.libraryMenu.fileRadios))}
          {/if}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-library")} onclick={() => pick("settings-library")}>
            <span class="preset-label">{E.libraryMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "notifications"}
          {#each S.notificationsMenu.groups as g (g.id)}
            <MenuItem sub={g.id} expanded={sub2 === g.id} value={g.value} reserve="check" onclick={() => (sub2 = g.id)}>
              <span class="preset-label">{g.label}</span>
            </MenuItem>
          {/each}
          <MenuItem sub={S.notificationsMenu.row.id} expanded={sub2 === S.notificationsMenu.row.id} value={S.notificationsMenu.row.value} reserve="check" onclick={() => (sub2 = S.notificationsMenu.row.id)}>
            <span class="preset-label">{S.notificationsMenu.row.label}</span>
          </MenuItem>
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-notifications")} onclick={() => pick("settings-notifications")}>
            <span class="preset-label">{S.notificationsMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "display"}
          {@render subEntry("display-mode", "Mode", THEME_MODES.find((m) => m.id === theme.mode)?.label)}
          {@render subEntry("display-theme", S.displayMenu.themeHeading, S.displayMenu.value)}
          <MenuItem checked={S.displayMenu.systemAccent.checked} checkbox onclick={() => appearance.setSystemAccent(!S.displayMenu.systemAccent.checked)}>
            <span class="preset-label">{S.displayMenu.systemAccent.label}</span>
          </MenuItem>
          <MenuSeparator />
          {@render subEntry("display-scale", S.displayMenu.uiScaleHeading, checkedLabel(S.displayMenu.uiScales))}
          {@render subEntry("display-font", S.displayMenu.fontScaleHeading, checkedLabel(S.displayMenu.fontScales))}
          {@render subEntry("display-density", S.displayMenu.densityHeading, checkedLabel(S.displayMenu.densities))}
          {@render subEntry("display-lines", S.displayMenu.listLinesHeading, checkedLabel(S.displayMenu.listLines))}
          {@render subEntry("display-radius", S.displayMenu.radiusHeading, S.displayMenu.radiusValue)}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-appearance")} onclick={() => pick("settings-appearance")}>
            <span class="preset-label">{S.displayMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "motion"}
          <!-- Paramètres › Animations ▸ : niveau puis vitesse, choisis sur place (le menu reste ouvert), puis la page. -->
          <MenuItem readonly reserve="check"><span class="preset-label">{S.displayMenu.motionHeading}</span></MenuItem>
          {#each S.displayMenu.motionLevels as r (r.id)}
            <MenuItem checked={r.checked} onclick={() => appearance.setMotion({ level: r.id as MotionLevel })}><span class="preset-label">{r.label}</span></MenuItem>
          {/each}
          <MenuSeparator />
          <MenuItem readonly reserve="check"><span class="preset-label">{S.displayMenu.motionSpeedHeading}</span></MenuItem>
          {#each S.displayMenu.motionSpeeds as r (r.id)}
            <MenuItem checked={r.checked} disabled={S.displayMenu.motionSpeedDisabled} onclick={() => appearance.setMotion({ speed: r.id as MotionSpeed })}><span class="preset-label">{r.label}</span></MenuItem>
          {/each}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-motion")} onclick={() => pick("settings-motion")}>
            <span class="preset-label">{S.displayMenu.motionManageLabel}</span>
          </MenuItem>
        {:else if sub === "naming-langtags"}
          {#each N.langTagsMenu.toggles as t (t.id)}
            <MenuItem checked={t.checked} checkbox title={t.label} onclick={() => N.toggleLangTagRule(t.id)}>
              <span class="preset-label">{t.label}</span>
            </MenuItem>
          {/each}
          {#if N.langTagsMenu.emptyLine}<MenuItem readonly reserve="check"><span class="preset-label">{N.langTagsMenu.emptyLine}</span></MenuItem>{/if}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("renaming-langtags")} onclick={() => pick("renaming-langtags")}>
            <span class="preset-label">{N.langTagsMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "ffmpeg"}
          <MenuItem readonly reserve="check"><span class="preset-label">{S.ffmpegMenu.statusLine}</span></MenuItem>
          <MenuItem reserve="check" disabled={S.ffmpegMenu.refresh.disabled} onclick={() => void ffmpegSetup.refresh()}>
            <span class="preset-label">{S.ffmpegMenu.refresh.label}</span>
          </MenuItem>
          <MenuSeparator />
          <MenuItem reserve="check" disabled={S.ffmpegMenu.checkUpdate.disabled} onclick={() => void ffmpegSetup.checkUpdate()}>
            <span class="preset-label">{S.ffmpegMenu.checkUpdate.label}</span>
          </MenuItem>
          {#if S.ffmpegMenu.updateLine}<MenuItem readonly reserve="check"><span class="preset-label">{S.ffmpegMenu.updateLine}</span></MenuItem>{/if}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-ffmpeg")} onclick={() => pick("settings-ffmpeg")}>
            <span class="preset-label">{S.ffmpegMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "naming-template"}
          <MenuItem readonly reserve="check"><span class="preset-label">{N.templateMenu.presetsHeading}</span></MenuItem>
          {#each N.templateMenu.presets as r (r.id)}
            <MenuItem checked={r.checked} onclick={() => { if (!r.checked) N.pickTemplatePreset(r.id); }}><span class="preset-label">{r.label}</span></MenuItem>
          {/each}
          <!-- Mise en forme et team : en second niveau du même sous-menu (une seule entrée vers la page « Nom de sortie »). -->
          <MenuSeparator />
          <MenuItem readonly reserve="check"><span class="preset-label">Mise en forme</span></MenuItem>
          {#each N.formatMenu.groups as g (g.id)}
            {@render subEntry(`format-${g.id}`, g.heading, checkedLabel(g.radios))}
          {/each}
          {@render subEntry("naming-team", "Team", N.teamMenu.value)}
          <MenuSeparator />
          <MenuItem reserve="check" onclick={() => void N.copyTemplates()}><span class="preset-label">{N.templateMenu.copyLabel}</span></MenuItem>
          <MenuItem reserve="check" hint={hintOf("renaming-template")} onclick={() => pick("renaming-template")}>
            <span class="preset-label">{N.templateMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "naming-preview"}
          <MenuItem aria-disabled={N.previewMenu.copy.disabled} reserve="check" onclick={() => void N.copyGeneratedNames()}>
            <span class="preset-label">{N.previewMenu.copy.label}</span>
          </MenuItem>
          {#if N.previewMenu.nameLine}<MenuItem readonly reserve="check"><span class="preset-label">{N.previewMenu.nameLine}</span></MenuItem>{/if}
          <MenuItem aria-disabled={N.previewMenu.regenerate.disabled} reserve="check" onclick={N.regenerateNames}>
            <span class="preset-label">{N.previewMenu.regenerate.label}</span>
          </MenuItem>
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("renaming-preview")} onclick={() => pick("renaming-preview")}>
            <span class="preset-label">{N.previewMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "detection"}
          <MenuItem readonly reserve="check"><span class="preset-label">{S.detectionMenu.statusLine}</span></MenuItem>
          <MenuItem checked={S.detectionMenu.toggle.checked} checkbox aria-disabled={S.detectionMenu.toggle.disabled}
            onclick={() => { if (!S.detectionMenu.toggle.disabled) void detection.setEnabled(!S.detectionMenu.toggle.checked); }}>
            <span class="preset-label">{S.detectionMenu.toggle.label}</span>
          </MenuItem>
          <MenuItem checked={S.detectionMenu.cacheToggle.checked} checkbox aria-disabled={S.detectionMenu.cacheToggle.disabled}
            onclick={() => { if (!S.detectionMenu.cacheToggle.disabled) void detection.setUseCacheWhenDisabled(!S.detectionMenu.cacheToggle.checked); }}>
            <span class="preset-label">{S.detectionMenu.cacheToggle.label}</span>
          </MenuItem>
          <MenuSeparator />
          {@render subEntry("detection-key", "Clé API TMDB")}
          {@render subEntry("detection-cache", "Cache")}
          {@render subEntry("detection-history", "Historique")}
          <MenuSeparator />
          <MenuItem reserve="check" aria-disabled={S.detectionMenu.report.disabled} onclick={() => void S.copyDetectionReport()}>
            <span class="preset-label">{S.detectionMenu.report.label}</span>
          </MenuItem>
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-detection")} onclick={() => pick("settings-detection")}>
            <span class="preset-label">{S.detectionMenu.openLabel}</span>
          </MenuItem>
        {:else if sub === "opensubtitles"}
          <MenuItem readonly reserve="check"><span class="preset-label">{S.openSubtitlesMenu.statusLine}</span></MenuItem>
          <MenuItem checked={S.openSubtitlesMenu.toggle.checked} checkbox aria-disabled={S.openSubtitlesMenu.toggle.disabled}
            onclick={() => { if (!S.openSubtitlesMenu.toggle.disabled) void openSubtitles.setEnabledNow(!S.openSubtitlesMenu.toggle.checked); }}>
            <span class="preset-label">{S.openSubtitlesMenu.toggle.label}</span>
          </MenuItem>
          <MenuSeparator />
          {@render subEntry("os-credentials", S.openSubtitlesMenu.credentials.heading, S.openSubtitlesMenu.credentials.value)}
          {@render subEntry("os-quota", S.openSubtitlesMenu.quota.heading, S.openSubtitlesMenu.quota.value)}
          {@render subEntry("os-languages", S.openSubtitlesMenu.languages.heading, S.openSubtitlesMenu.languages.value)}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-opensubtitles")} onclick={() => pick("settings-opensubtitles")}>
            <span class="preset-label">{S.openSubtitlesMenu.openLabel}</span>
          </MenuItem>
        {:else if sub === "discord"}
          <MenuItem readonly reserve="check"><span class="preset-label">{S.discordMenu.infoLine}</span></MenuItem>
          {#if S.discordMenu.eventLine}<MenuItem readonly reserve="check"><span class="preset-label">{S.discordMenu.eventLine}</span></MenuItem>{/if}
          {@render subEntry("discord-control", "Contrôle du bot")}
          {@render subEntry("discord-notif", S.discordMenu.notifHeading, `${S.discordMenu.notifications.filter((n) => n.checked).length}/${S.discordMenu.notifications.length}`)}
          <MenuSeparator />
          <MenuItem reserve="check" aria-disabled={S.discordMenu.test.disabled} onclick={() => void S.testDiscord()}>
            <span class="preset-label">{S.discordMenu.test.label}</span>
          </MenuItem>
          {#if S.discordMenu.testResult}
            <MenuItem readonly reserve="check" class={`menu-result menu-result--${S.discordMenu.testResult.tone}`}><span class="preset-label">{S.discordMenu.testResult.text}</span></MenuItem>
          {/if}
          {#if S.discordMenu.copyError}
            <MenuItem reserve="check" onclick={() => void S.bot.copyError()}><span class="preset-label">{S.discordMenu.copyError.label}</span></MenuItem>
          {/if}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-discord")} onclick={() => pick("settings-discord")}>
            <span class="preset-label">{S.discordMenu.openLabel}</span>
          </MenuItem>
        {:else if sub === "backups"}
          <MenuItem aria-disabled={S.backupsMenu.create.disabled} onclick={() => void S.backupNow()}>
            <span class="preset-label">{S.backupsMenu.create.label}</span>
          </MenuItem>
          <MenuItem readonly><span class="preset-label">{S.backupsMenu.lastLine}</span></MenuItem>
          <MenuSeparator />
          <MenuItem aria-disabled={S.backupsMenu.exportConfig.disabled} onclick={() => S.runTransfer("export")}>
            <span class="preset-label">{S.backupsMenu.exportConfig.label}</span>
          </MenuItem>
          <MenuItem aria-disabled={S.backupsMenu.exportWithPaths.disabled} onclick={() => S.runTransfer("export-paths")}>
            <span class="preset-label">{S.backupsMenu.exportWithPaths.label}</span>
          </MenuItem>
          <MenuItem aria-disabled={S.backupsMenu.importConfig.disabled} onclick={() => S.runTransfer("import")}>
            <span class="preset-label">{S.backupsMenu.importConfig.label}</span>
          </MenuItem>
          <MenuSeparator />
          <MenuItem hint={hintOf("settings-backups")} onclick={() => pick("settings-backups")}>
            <span class="preset-label">{S.backupsMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "about"}
          <MenuItem readonly><span class="preset-label">{aboutMenu.versionLine}</span></MenuItem>
          <MenuItem aria-disabled={aboutMenu.check.disabled} onclick={checkForUpdates}>
            <span class="preset-label">{aboutMenu.check.label}</span>
          </MenuItem>
          {#if aboutMenu.result}
            <MenuItem readonly class={`menu-result menu-result--${aboutMenu.result.tone}`}><span class="preset-label">{aboutMenu.result.text}</span></MenuItem>
          {/if}
          {#if aboutMenu.update}
            <MenuItem onclick={() => pick("help-about")}><span class="preset-label">{aboutMenu.update.label}</span></MenuItem>
          {/if}
          <MenuSeparator />
          <MenuItem hint={hintOf("help-about")} onclick={() => pick("help-about")}>
            <span class="preset-label">{aboutMenu.openLabel}</span>
          </MenuItem>
        {:else}
          <!-- Colonnes : coche + icône. Pas de infobulle ni de raccourci qui n'est pas celui de l'entrée (M4). -->
          {#each presetItems as p (p.id)}
            {@const PIcon = presetIconByKey(p.iconKey)?.component}
            {#if p.readOnly}
              <MenuItem readonly checked={true} reserve="icon"><span class="preset-label">{p.label}</span></MenuItem>
              <MenuSeparator />
            {:else}
              <MenuItem checked={p.active} reserve={PIcon ? undefined : "icon"} disabled={encoder.encoding} onclick={() => pickPreset(p.id)}>
                {#if PIcon}<PIcon class="ico-sm shrink-0" />{/if}
                <span class="preset-label">{p.label}</span>
              </MenuItem>
            {/if}
          {/each}
          <MenuSeparator />
          <MenuItem reserve="check" disabled={encoder.encoding} hint={shortcutLabel("create-preset") ?? undefined} onclick={createPreset}>
            <Plus class="ico-sm shrink-0" />
            <span class="preset-label">Créer un préréglage…</span>
          </MenuItem>
          <MenuItem reserve="check" aria-disabled={transfer.busy} onclick={importPreset}>
            <Download class="ico-sm shrink-0" />
            <span class="preset-label">Importer un préréglage…</span>
          </MenuItem>
          <MenuSeparator />
          {#each presetsSubEntries as entry (entry.windowId)}
            <MenuItem reserve="both" hint={hintOf(entry.windowId)} onclick={() => pick(entry.windowId)}><span class="preset-label">{entry.label}</span></MenuItem>
          {/each}
        {/if}
      {/snippet}

      <!-- 2ᵉ niveau : Notifications › Application / Windows / Alertes codec (cases) et Alerte dans le tableau (radios). -->
      {#snippet fly2()}
        {#if sub === "notifications"}
          {#each S.notificationsMenu.groups as g (g.id)}
            {#if sub2 === g.id}
              {#each g.toggles as t (t.id)}
                <MenuItem checked={t.checked} checkbox onclick={() => S.toggleNotification(t.id, !t.checked)}>
                  <span class="preset-label">{t.label}</span>
                </MenuItem>
              {/each}
            {/if}
          {/each}
          {#if sub2 === S.notificationsMenu.row.id}
            {#each S.notificationsMenu.row.radios as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => appearance.setCodecAlert({ row: r.id as CodecAlertRow })}>
                <span class="preset-label">{r.label}</span>
              </MenuItem>
            {/each}
          {/if}
        {:else if sub === "display"}
          {#if sub2 === "display-mode"}
            {#each THEME_MODES as m (m.id)}
              <MenuItem checked={theme.mode === m.id} onclick={() => theme.setMode(m.id as ThemeMode)}><span class="preset-label">{m.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "display-theme"}
            {#each S.displayMenu.themes as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => S.pickTheme(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
            {#if S.displayMenu.moreLabel}<MenuItem readonly reserve="check"><span class="preset-label">{S.displayMenu.moreLabel}</span></MenuItem>{/if}
          {:else if sub2 === "display-density"}
            {#each S.displayMenu.densities as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => appearance.setDensity(r.id as Density)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "display-scale"}
            {#each S.displayMenu.uiScales as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => appearance.setUiScale(Number(r.id))}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "display-font"}
            {#each S.displayMenu.fontScales as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => appearance.setFontScale(r.id as FontScale)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "display-lines"}
            {#each S.displayMenu.listLines as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => appearance.setListLines(r.id as ListLines)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "display-radius"}
            {#each S.displayMenu.radii as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => appearance.setRadius(Number(r.id))}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {/if}
        {:else if sub === "naming-template"}
          {#each N.formatMenu.groups as g (g.id)}
            {#if sub2 === `format-${g.id}`}
              {#each g.radios as r (r.id)}
                <MenuItem checked={r.checked} onclick={() => N.pickFormat(g.id, r.id)}><span class="preset-label">{r.label}</span></MenuItem>
              {/each}
            {/if}
          {/each}
          {#if sub2 === "naming-team"}
            <MenuItem checked={N.teamMenu.none.checked} onclick={() => N.pickTeam(N.teamMenu.none.id)}><span class="preset-label">{N.teamMenu.none.label}</span></MenuItem>
            {#if N.teamMenu.recentHeading}
              <MenuItem readonly reserve="check"><span class="preset-label">{N.teamMenu.recentHeading}</span></MenuItem>
              {#each N.teamMenu.teams as t (t.id)}
                <MenuItem checked={t.checked} onclick={() => N.pickTeam(t.id)}><span class="preset-label">{t.label}</span></MenuItem>
              {/each}
            {/if}
            <MenuSeparator />
            <MenuItem reserve="check" onclick={() => pick("renaming-template", "Team")}>
              <span class="preset-label">{N.teamMenu.manageLabel}</span>
            </MenuItem>
          {/if}
        {:else if sub === "encoding-audio"}
          {#if sub2 === "audio-preset"}
            {#each E.audioMenu.presets as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => E.pickAudioPreset(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
            {#if E.audioMenu.customLine}<MenuItem readonly checked={true}><span class="preset-label">{E.audioMenu.customLine}</span></MenuItem>{/if}
          {:else if sub2 === "audio-bitrate"}
            {#each E.audioMenu.bitrates as r (r.id)}
              <MenuItem checked={r.checked} aria-disabled={E.audioMenu.bitrateDisabled} onclick={() => E.pickBitrate(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {/if}
        {:else if sub === "output"}
          {#if sub2 === "output-default"}
            <MenuItem checked={!E.defaultDir} onclick={() => void cfg.setDefaultOutputPreset(null)}><span class="preset-label">Téléchargements</span></MenuItem>
            {#each E.defaultChoices as dir (dir)}
              <MenuItem checked={dir === E.defaultDir} title={dir} onclick={() => void cfg.setDefaultOutputPreset(dir)}><span class="preset-label">{E.shortPath(dir)}</span></MenuItem>
            {/each}
          {:else if sub2 === "output-exists"}
            {#each E.EXISTS_OPTIONS as o (o.id)}
              <MenuItem checked={o.id === encoder.onOutputExists} onclick={() => encoder.setOnOutputExists(o.id)}><span class="preset-label">{o.label}</span></MenuItem>
            {/each}
          {/if}
        {:else if sub === "encoding-verify"}
          {#if sub2 === "verify-quality"}
            {#each E.verifyMenu.qualityRadios as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => E.pickQuality(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
            {#if E.verifyMenu.qualityNote}<MenuItem readonly reserve="check"><span class="preset-label">{E.verifyMenu.qualityNote}</span></MenuItem>{/if}
          {:else if sub2 === "verify-size"}
            {#each E.verifyMenu.sizeRadios as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => E.pickSizeGuard(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "verify-source"}
            {#each E.verifyMenu.sourceRadios as r (r.id)}
              <MenuItem checked={r.checked} aria-disabled={E.verifyMenu.sourceDisabled} onclick={() => E.pickSourceAction(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
            {#if E.verifyMenu.sourceLine}<MenuItem readonly reserve="check"><span class="preset-label">{E.verifyMenu.sourceLine}</span></MenuItem>{/if}
          {/if}
        {:else if sub === "library"}
          {#if sub2 === "library-profile"}
            {#each E.libraryProfiles.items as p (p.id)}
              <MenuItem checked={p.id === E.libraryProfiles.active} aria-disabled={!!profileSwitchBlocked()} onclick={() => E.pickLibraryProfile(p.id)}>
                <span class="preset-label">{p.name}</span>
              </MenuItem>
            {/each}
            {#if profileSwitchBlocked()}<MenuItem readonly reserve="check"><span class="preset-label">{profileSwitchBlocked()}</span></MenuItem>{/if}
          {:else if sub2 === "library-review"}
            {#each E.libraryMenu.reviewRadios as r (r.id)}
              <MenuItem checked={r.checked} aria-disabled={E.libraryMenu.detailsDisabled} onclick={() => E.pickLibrary({ review: r.id })}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "library-file" && E.libraryMenu.fileRadios}
            {#each E.libraryMenu.fileRadios as r (r.id)}
              <MenuItem checked={r.checked} aria-disabled={!!E.libraryMenu.fileLine?.startsWith("Plus modifiable")} onclick={() => E.pickLibraryFileMode(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
            {#if E.libraryMenu.fileLine}<MenuItem readonly reserve="check"><span class="preset-label">{E.libraryMenu.fileLine}</span></MenuItem>{/if}
          {/if}
        {:else if sub === "detection"}
          {#if sub2 === "detection-key"}
            <MenuItem readonly reserve="check"><span class="preset-label">{S.detectionMenu.keyLine}</span></MenuItem>
            <MenuItem reserve="check" onclick={() => pick("settings-detection", S.detectionMenu.keyAnchor)}>
              <span class="preset-label">{S.detectionMenu.keyEdit.label}</span>
            </MenuItem>
            <MenuItem reserve="check" aria-disabled={S.detectionMenu.test.disabled} onclick={() => { if (!S.detectionMenu.test.disabled) void detection.testConnection(); }}>
              <span class="preset-label">{S.detectionMenu.test.label}</span>
            </MenuItem>
            {#if S.detectionMenu.testResult}
              <MenuItem readonly reserve="check" class={`menu-result menu-result--${S.detectionMenu.testResult.tone}`}><span class="preset-label">{S.detectionMenu.testResult.text}</span></MenuItem>
            {/if}
            <MenuItem reserve="check" aria-disabled={S.detectionMenu.removeKey.disabled} onclick={() => { if (!S.detectionMenu.removeKey.disabled) void detection.removeKey(); }}>
              <span class="preset-label">{S.detectionMenu.removeKey.label}</span>
            </MenuItem>
          {:else if sub2 === "detection-cache"}
            <MenuItem readonly reserve="check"><span class="preset-label">{S.detectionMenu.cacheLine}</span></MenuItem>
            <MenuItem reserve="check" aria-disabled={S.detectionMenu.clearCache.disabled} onclick={() => { if (!S.detectionMenu.clearCache.disabled) void detection.clearCache(); }}>
              <span class="preset-label">{S.detectionMenu.clearCache.label}</span>
            </MenuItem>
          {:else if sub2 === "detection-history"}
            <MenuItem readonly reserve="check"><span class="preset-label">{S.detectionMenu.historyLine}</span></MenuItem>
            <MenuItem reserve="check" aria-disabled={S.detectionMenu.clearHistory.disabled} onclick={() => { if (!S.detectionMenu.clearHistory.disabled) detectionHistory.clear(); }}>
              <span class="preset-label">{S.detectionMenu.clearHistory.label}</span>
            </MenuItem>
          {/if}
        {:else if sub === "opensubtitles"}
          {#if sub2 === "os-credentials"}
            <MenuItem readonly reserve="check"><span class="preset-label">{S.openSubtitlesMenu.credentials.keyLine}</span></MenuItem>
            <MenuItem readonly reserve="check"><span class="preset-label">{S.openSubtitlesMenu.credentials.userLine}</span></MenuItem>
            <MenuItem readonly reserve="check"><span class="preset-label">{S.openSubtitlesMenu.credentials.passLine}</span></MenuItem>
            <MenuSeparator />
            <MenuItem reserve="check" onclick={() => pick("settings-opensubtitles", S.openSubtitlesMenu.anchors.credentials)}>
              <span class="preset-label">{S.openSubtitlesMenu.credentials.edit.label}</span>
            </MenuItem>
            <MenuItem reserve="check" aria-disabled={S.openSubtitlesMenu.credentials.test.disabled} onclick={() => { if (!S.openSubtitlesMenu.credentials.test.disabled) void openSubtitles.testConnection(); }}>
              <span class="preset-label">{S.openSubtitlesMenu.credentials.test.label}</span>
            </MenuItem>
            {#if S.openSubtitlesMenu.credentials.testResult}
              <MenuItem readonly reserve="check" class={`menu-result menu-result--${S.openSubtitlesMenu.credentials.testResult.tone}`}><span class="preset-label">{S.openSubtitlesMenu.credentials.testResult.text}</span></MenuItem>
            {/if}
          {:else if sub2 === "os-quota"}
            <MenuItem readonly reserve="check"><span class="preset-label">{S.openSubtitlesMenu.quota.line}</span></MenuItem>
            {#if S.openSubtitlesMenu.quota.resetLine}<MenuItem readonly reserve="check"><span class="preset-label">{S.openSubtitlesMenu.quota.resetLine}</span></MenuItem>{/if}
            {#if S.openSubtitlesMenu.quota.errorLine}<MenuItem readonly reserve="check" class="menu-result menu-result--danger"><span class="preset-label">{S.openSubtitlesMenu.quota.errorLine}</span></MenuItem>{/if}
            <MenuItem reserve="check" aria-disabled={S.openSubtitlesMenu.quota.refresh.disabled} onclick={() => { if (!S.openSubtitlesMenu.quota.refresh.disabled) void openSubtitles.refreshQuota(); }}>
              <span class="preset-label">{S.openSubtitlesMenu.quota.refresh.label}</span>
            </MenuItem>
          {:else if sub2 === "os-languages"}
            {#each S.openSubtitlesMenu.languages.rows as l (l.id)}
              <MenuItem checked={l.checked} checkbox aria-disabled={l.disabled} onclick={() => { if (!l.disabled) void openSubtitles.toggleLanguageNow(l.id); }}>
                <span class="preset-label">{l.label}</span>
              </MenuItem>
            {/each}
            <MenuSeparator />
            <MenuItem readonly reserve="check"><span class="preset-label">{S.openSubtitlesMenu.languages.orderLine}</span></MenuItem>
            <MenuItem reserve="check" onclick={() => pick("settings-opensubtitles", S.openSubtitlesMenu.anchors.languages)}>
              <span class="preset-label">Changer l'ordre…</span>
            </MenuItem>
          {/if}
        {:else if sub === "discord"}
          {#if sub2 === "discord-control"}
            <MenuItem aria-disabled={S.discordMenu.start.disabled} onclick={() => S.runBot("start")}><span class="preset-label">{S.discordMenu.start.label}</span></MenuItem>
            <MenuItem aria-disabled={S.discordMenu.stop.disabled} onclick={() => S.runBot("stop")}><span class="preset-label">{S.discordMenu.stop.label}</span></MenuItem>
            <MenuItem aria-disabled={S.discordMenu.restart.disabled} onclick={() => S.runBot("restart")}><span class="preset-label">{S.discordMenu.restart.label}</span></MenuItem>
          {:else if sub2 === "discord-notif"}
            {#each S.discordMenu.notifications as n (n.id)}
              <MenuItem checked={n.checked} checkbox aria-disabled={n.disabled} onclick={() => void S.toggleDiscordNotif(n.id, !n.checked)}>
                <span class="preset-label">{n.label}</span>
              </MenuItem>
            {/each}
            {#if S.discordMenu.notifLockedLine}
              <MenuItem readonly reserve="check"><span class="preset-label">{S.discordMenu.notifLockedLine}</span></MenuItem>
            {/if}
          {/if}
        {/if}
      {/snippet}
    </Menu>
  {/key}
{/if}

<style>
  .menubar { display: flex; align-items: center; align-self: center; gap: 2px; }
  /* Titres de menu : discrets, sans cadre (style barre de menus Windows 11) ; le bouton ghost fournit survol et focus. */
  .menubar :global(.menubar-trigger) {
    min-height: 28px;
    padding: 0 10px;
    border-color: transparent;
    border-radius: var(--r-ctl);
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    white-space: nowrap;
  }
  .menubar-dot {
    display: inline-block;
    width: 6px;
    height: 6px;
    margin-left: 6px;
    border-radius: 50%;
    background: var(--color-accent);
    vertical-align: middle;
  }
  .menubar-dot--danger { background: var(--color-danger); }
  /* Point d'état du bot, devant « Bot Discord ▸ » (portée globale : le menu est rendu hors de ce composant). */
  :global(.menu-dot) { display: inline-block; width: 8px; height: 8px; margin-right: -2px; border-radius: 50%; flex-shrink: 0; }
  /* Pastille dans une entrée de <Menu> (portée globale : le menu est rendu hors de ce composant). */
  :global(.menu-update) {
    margin-left: auto;
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--color-accent-fill);
    color: var(--color-on-accent);
    font-size: var(--fs-2xs);
    font-weight: 700;
    white-space: nowrap;
  }
  /* Sous-menu Presets : libellé tronqué si trop long (la coche et l'icône ont leur colonne dans <MenuItem>). */
  :global(.menu-fly .preset-label) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Action déjà en cours : atténuée comme une entrée désactivée, mais restée focalisable (le clavier du menu continue de répondre). */
  :global(.menu-fly .menu-item[aria-disabled="true"]) { color: var(--color-text-disabled); }
  :global(.menu-fly .menu-item.menu-result--success:disabled) { color: var(--color-success); }
  :global(.menu-fly .menu-item.menu-result--warning:disabled) { color: var(--color-warning); }
  :global(.menu-fly .menu-item.menu-result--danger:disabled) { color: var(--color-danger); }
  .menubar :global(.menubar-trigger:hover),
  .menubar :global(.menubar-trigger[aria-expanded="true"]) {
    background: color-mix(in srgb, var(--color-text) 8%, transparent);
    color: var(--color-text);
  }
  /* Menu de l'espace affiché : texte plein et trait d'accent court sous le titre (pendant horizontal du liseré du rail). */
  .menubar :global(.menubar-trigger--on) { position: relative; color: var(--color-text); }
  .menubar :global(.menubar-trigger--on::after) {
    content: "";
    position: absolute;
    left: 50%;
    bottom: 1px;
    width: var(--sp-6);
    height: 3px;
    border-radius: 2px;
    background: var(--color-accent);
    translate: -50% 0;
  }
</style>

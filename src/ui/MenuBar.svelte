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
  Contenu des sous-menus : ui/menubar/EncodingFlyouts, SettingsFlyouts et NamingFlyouts (présentation) ; leur état : ui/menubar/*Menus.svelte.ts.
-->
<script lang="ts">
  import { tick } from "svelte";
  import { CircleCheck, Folder, HardDrive, Layers, ListVideo, Pause, Play, Plus, SlidersHorizontal, Volume1 } from "@lucide/svelte";
  import { Button, Menu, MenuItem, MenuSeparator } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { settingsConfig as cfg } from "#lib/stores/app/settingsConfig.svelte";
  import { menuRequest } from "#lib/stores/app/menuRequest.svelte";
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
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { recentTeams } from "#lib/stores/app/recentTeams.svelte";
  import { recentFolders } from "#lib/stores/app/recentFolders.svelte";
  import ClearSessionMenuItem from "./menus/ClearSessionMenuItem.svelte";
  import { transfer } from "#lib/actions/configTransfer.svelte";
  import { importPresetFromFile } from "#lib/actions/presetTransfer.svelte";
  import { detectionSettings as detection } from "#lib/stores/prefs/detectionSettings.svelte";
  import { openSubtitlesSettings as openSubtitles } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
  import { ffmpegSetup } from "#lib/stores/app/ffmpegSetup.svelte";
  import { INLINE_SUBMENU_LABELS, PRESETS_SUBMENU_LABEL, submenuEntries, type InlineSubmenuId, type MenuId, type WindowId } from "#lib/stores/app/windowsModel";
  import { BAR_MENUS, quickMenuRows } from "#lib/stores/app/quickMenus";
  import { SettingsMenus } from "./menubar/settingsMenus.svelte";
  import { EncodingMenus } from "./menubar/encodingMenus.svelte";
  import { NamingMenus } from "./menubar/namingMenus.svelte";
  import EncodingFlyouts from "./menubar/EncodingFlyouts.svelte";
  import SettingsFlyouts from "./menubar/SettingsFlyouts.svelte";
  import NamingFlyouts from "./menubar/NamingFlyouts.svelte";

  let openMenu = $state<{ id: MenuId; x: number; y: number } | null>(null);
  let barEl = $state<HTMLElement | null>(null);
  const isOpen = $derived(openMenu !== null);
  /** Nouvelle version disponible : point sur « Aide » et pastille sur « À propos » (plus de notification). */
  const updateAvailable = $derived(about.status === "available");
  const def = $derived(openMenu ? BAR_MENUS.find((m) => m.id === openMenu!.id) ?? null : null);

  // ── Rôle des menus face au rail : accès DIRECT à une section précise. Le menu de l'espace affiché porte le même
  //    repère que l'icône du rail, la section affichée est marquée dans le menu, et l'infobulle du titre donne le
  //    raccourci de l'espace (le même que celui du rail). ──
  const SPACE_MENU: Record<SpaceId, MenuId> = { presets: "encoding", naming: "renaming", releases: "releases", stats: "stats", settings: "settings", help: "help" };
  const MENU_SHORTCUT: Partial<Record<MenuId, ShortcutId>> = {
    encoding: "goto-presets", renaming: "goto-renaming", releases: "goto-releases", stats: "goto-stats", settings: "goto-settings", help: "open-help",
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
  // Familles de sous-menus (contenu dans ui/menubar/*Flyouts.svelte) ; tout autre sous-menu relève d'Encodage.
  const SETTINGS_SUBS = new Set(["notifications", "display", "motion", "ffmpeg", "detection", "opensubtitles", "discord", "backups", "about"]);
  const NAMING_SUBS = new Set(["naming-langtags", "naming-template", "naming-preview"]);
  const onsub2 = (id: string) => (sub2 = id);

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

<!-- Contenu des sous-menus (niveau 1) et sous-sous-menus (niveau 2), par famille : Paramètres / Aide, Nommage, sinon
     Encodage (dont Presets ▸, le sous-menu par défaut). -->
{#snippet flyouts(level: 1 | 2)}
  {#if sub !== null && SETTINGS_SUBS.has(sub)}
    <SettingsFlyouts {level} {sub} {sub2} {onsub2} {pick} {hintOf} {S} {aboutMenu} />
  {:else if sub !== null && NAMING_SUBS.has(sub)}
    <NamingFlyouts {level} {sub} {sub2} {onsub2} {pick} {hintOf} {N} />
  {:else}
    <EncodingFlyouts {level} {sub} {sub2} {onsub2} {pick} {hintOf} {E}
      {presetItems} {presetsSubEntries} {autoAssign}
      {hide} {rescanFolder} {pickPreset} {pickAssignMode} {configureAutoAssign} {createPreset} {importPreset} />
  {/if}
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
          title="Ouvrir la synthèse à la fin des lots de plusieurs fichiers, hors annulation ; décoché : bouton « Voir le bilan » de la barre du bas"
          onclick={() => encoder.setBatchSummaryAuto(!encoder.batchSummaryAuto)}>
          <span class="preset-label">Synthèse à la fin du lot</span>
        </MenuItem>
        <MenuSeparator />
        <MenuItem disabled={encoder.encoding} hint={shortcutLabel("start-encoding") ?? undefined} onclick={() => { void hide(false); runShortcut("start-encoding"); }}>
          <Play class="ico-sm shrink-0" aria-hidden="true" />{encoder.startRecapAuto ? "Vérifier et lancer…" : "Lancer l'encodage"}
        </MenuItem>
        <MenuItem disabled={!encoder.encoding} hint={shortcutLabel("pause-resume") ?? undefined} onclick={() => { void hide(false); runShortcut("pause-resume"); }}>
          <Pause class="ico-sm shrink-0" aria-hidden="true" />{encoder.paused ? "Reprendre" : "Mettre en pause"}
        </MenuItem>
      {/if}

      {#snippet fly()}
        {@render flyouts(1)}
      {/snippet}
      {#snippet fly2()}
        {@render flyouts(2)}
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

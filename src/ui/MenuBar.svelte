<!--
  MenuBar.svelte — barre de menus (Encodage · Nommage · Statistiques · Paramètres · Aide), dans la barre de titre.

  Chaque entrée porte le `WindowId` d'UNE section (une fenêtre = une section, voir windowsModel.ts) et l'ouvre via
  windows.open ; « Visite guidée » (`help-tour`) lance la visite, aussi via windows.open. Les menus sont des <Menu>
  du design system ; ce composant ajoute le comportement d'une barre de menus Windows :
    - un menu ouvert : le survol d'un autre titre bascule dessus, ← / → aussi ;
    - ↓ sur un titre ouvre son menu ; ← / → déplacent le focus entre titres (menus fermés) ;
    - Échap / clic en dehors referme et rend le focus au titre.
  Encodage › « Presets ▸ » : sous-menu latéral du <Menu> (flip à gauche si la place manque, largeur auto) listant les presets
  (coche sur l'actif, icône, binding de Ctrl+P sur l'entrée active), puis « Créer un preset… », « Attribution automatique ▸ » (2e niveau : 3 radios exclusifs calqués sur
  `encoder.assignMode`, + « Configurer… » vers la section Préréglages du mode actif) et « Liste des presets… ».
  Le fond du <Menu> couvre la barre : le survol est donc détecté par position (pointermove), pas par les boutons.
-->
<script lang="ts">
  import { tick } from "svelte";
  import { Check, ChevronRight, Plus, Sparkles } from "@lucide/svelte";
  import { Button, Menu, MenuItem, MenuSeparator } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { presetIconByKey } from "#lib/stores/encoding/presetIcons";
  import { shortcutLabel } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { AUTO_ASSIGN_LABEL, buildAutoAssignMenu, buildPresetMenuItems, type AssignMode } from "#lib/stores/app/presetsMenuModel";
  import { openPresetCreator, openPresetsSection } from "#lib/stores/app/presetsCreate";
  import { autoAssignUi } from "#lib/stores/app/autoAssignUi.svelte";
  import { requestNewPreset } from "#lib/stores/app/presetsEditor.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { about } from "#lib/stores/app/about.svelte";
  import { MENUS, PRESETS_SUBMENU_LABEL, submenuEntries, topEntries, type MenuId, type WindowId } from "#lib/stores/app/windowsModel";

  let openMenu = $state<{ id: MenuId; x: number; y: number } | null>(null);
  let barEl = $state<HTMLElement | null>(null);
  const isOpen = $derived(openMenu !== null);
  /** Nouvelle version disponible : point sur « Aide » et pastille sur « À propos » (plus de notification). */
  const updateAvailable = $derived(about.status === "available");
  const def = $derived(openMenu ? MENUS.find((m) => m.id === openMenu!.id) ?? null : null);
  /** Sous-menu latéral ouvert (nom de l'entrée parente, `bind:sub` de <Menu>). */
  let sub = $state<string | null>(null);
  /** Sous-sous-menu ouvert (`bind:sub2` de <Menu>) : « Attribution automatique ». */
  let sub2 = $state<string | null>(null);
  /** Sous-menu « Presets » : seulement dans le menu qui porte des entrées `parent: "presets"` (Encodage). */
  const presetsSubEntries = $derived(def ? submenuEntries(def, "presets") : []);
  const presetItems = $derived(
    buildPresetMenuItems(encoder.allEncodePresets(), encoder.activePresetId, encoder.assignMode, shortcutLabel("cycle-preset")),
  );

  const autoAssign = $derived(buildAutoAssignMenu(encoder.assignMode));

  /** Survol d'une autre entrée du sous-menu Presets : le sous-sous-menu se referme. */
  function hideSub2() {
    sub2 = null;
  }

  function trigger(id: MenuId): HTMLElement | null {
    return barEl?.querySelector<HTMLElement>(`[data-menu-trigger="${id}"]`) ?? null;
  }

  function show(id: MenuId) {
    const r = trigger(id)?.getBoundingClientRect();
    if (r) {
      openMenu = { id, x: r.left, y: r.bottom + 2 };
      sub = null;
      sub2 = null;
    }
  }

  /** Ferme le menu ; `restore` rend le focus à son titre (Échap, clic en dehors). */
  async function hide(restore: boolean) {
    const id = openMenu?.id;
    openMenu = null;
    sub = null;
    sub2 = null;
    if (restore && id) {
      await tick();
      trigger(id)?.focus({ preventScroll: true });
    }
  }

  function pick(id: WindowId) {
    openMenu = null; // sans rendre le focus : la fenêtre qui s'ouvre le prend
    sub = null;
    sub2 = null;
    // `open` refuse si une AUTRE fenêtre est ouverte, et consulte la garde de la fenêtre remontée (ex. token Discord
    // non enregistré). `help-tour` ferme d'abord la fenêtre ouverte (garde consultée) puis lance la visite.
    void windows.open({ id });
  }

  /** Choisir un preset fixe quitte les modes automatiques (comme l'ancien sélecteur de la barre d'outils) ; ferme le menu. */
  function pickPreset(id: string) {
    openMenu = null;
    sub = null;
    encoder.applyPreset(id);
    encoder.setAssignMode("none");
  }

  /**
   * « Attribution automatique » : choisit le mode (exclusif) et ferme le menu. `setAssignMode` réapplique lui-même
   * les presets automatiques (`filesStore.reapplyAutoPresets`) : pas d'appel en double ici. Mode déjà actif : rien à rejouer.
   */
  function pickAssignMode(mode: AssignMode) {
    openMenu = null;
    sub = null;
    sub2 = null;
    if (mode !== encoder.assignMode) encoder.setAssignMode(mode);
  }

  /** « Configurer les profils… / les règles… » : ferme le menu, ouvre Préréglages sur la section du mode actif. */
  function configureAutoAssign(anchor: string) {
    openMenu = null; // sans rendre le focus : la fenêtre qui s'ouvre le prend
    sub = null;
    sub2 = null;
    void openPresetsSection(windows, anchor);
  }

  /** « Attribution automatique… » : ferme le menu, ouvre la modale d'accès détaillé (le sous-menu reste la bascule rapide). */
  function openAutoAssignModal() {
    openMenu = null; // sans rendre le focus : la modale le prend
    sub = null;
    sub2 = null;
    autoAssignUi.open();
  }

  /** « Créer un preset… » : ferme l'éventuel autre outil (garde consultée), ouvre Préréglages avec l'éditeur en création. */
  function createPreset() {
    openMenu = null; // sans rendre le focus : la fenêtre qui s'ouvre le prend
    sub = null;
    void openPresetCreator(windows, requestNewPreset);
  }

  function neighbour(id: MenuId, delta: number): MenuId {
    const i = MENUS.findIndex((m) => m.id === id);
    return MENUS[(i + delta + MENUS.length) % MENUS.length].id;
  }

  // Menu ouvert : bascule au survol d'un autre titre et aux flèches ← / → (phase de capture : <Menu> consomme les flèches).
  $effect(() => {
    if (!isOpen) return;
    const onMove = (e: PointerEvent) => {
      for (const m of MENUS) {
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
  {#each MENUS as m (m.id)}
    <Button
      variant="ghost"
      size="sm"
      class="menubar-trigger"
      data-menu-trigger={m.id}
      data-tour={m.dataTour}
      aria-haspopup="menu"
      aria-expanded={openMenu?.id === m.id}
      aria-label={m.id === "help" && updateAvailable ? `${m.label}, mise à jour disponible` : undefined}
      onclick={() => (openMenu?.id === m.id ? void hide(true) : show(m.id))}
    >{m.label}{#if m.id === "help" && updateAvailable}<span class="menubar-dot" aria-hidden="true"></span>{/if}</Button>
  {/each}
</nav>

{#if openMenu && def}
  {#key openMenu.id}
    <Menu x={openMenu.x} y={openMenu.y} label={def.label} onclose={() => void hide(true)} bind:sub bind:sub2 flyRole="menu" flyLabel={PRESETS_SUBMENU_LABEL} fly2Role="menu" fly2Label={AUTO_ASSIGN_LABEL}>
      {#if presetsSubEntries.length > 0}
        <MenuItem sub="presets" expanded={sub === "presets"} onpointerenter={() => (sub = "presets")} onclick={() => (sub = sub === "presets" ? null : "presets")}>
          {PRESETS_SUBMENU_LABEL}
          <ChevronRight class="w-3 h-3 shrink-0 ml-auto" />
        </MenuItem>
      {/if}
      <!-- Après « Presets ▸ », avant « Règles audio » : seulement dans le menu qui porte le sous-menu Presets (Encodage). -->
      {#if presetsSubEntries.length > 0}
        <MenuItem onpointerenter={() => (sub = null)} onclick={openAutoAssignModal}>
          <Sparkles class="w-3.5 h-3.5 shrink-0" />
          {AUTO_ASSIGN_LABEL}…
        </MenuItem>
      {/if}
      {#each topEntries(def) as entry (entry.windowId)}
        <MenuItem onpointerenter={() => (sub = null)} onclick={() => pick(entry.windowId)}>
          {entry.label}
          {#if entry.windowId === "help-about" && updateAvailable}<span class="menu-update">Mise à jour{about.latestVersion ? ` v${about.latestVersion}` : ""}</span>{/if}
        </MenuItem>
      {/each}

      {#snippet fly()}
        {#each presetItems as p (p.id)}
          {@const PIcon = presetIconByKey(p.iconKey)?.component}
          <MenuItem
            aria-label={p.active ? `${p.label}, preset actif` : undefined}
            disabled={encoder.encoding}
            hint={p.hint ?? undefined}
            title={p.label}
            onpointerenter={hideSub2}
            onclick={() => pickPreset(p.id)}
          >
            <span class="preset-check" aria-hidden="true">{#if p.active}<Check class="w-3.5 h-3.5" />{/if}</span>
            {#if PIcon}<PIcon class="w-3.5 h-3.5 shrink-0" />{/if}
            <span class="preset-label">{p.label}</span>
          </MenuItem>
        {/each}
        <MenuSeparator />
        <MenuItem disabled={encoder.encoding} onpointerenter={hideSub2} onclick={createPreset}>
          <span class="preset-check" aria-hidden="true"></span>
          <Plus class="w-3.5 h-3.5 shrink-0" />
          <span class="preset-label">Créer un preset…</span>
        </MenuItem>
        <MenuItem sub="auto-assign" expanded={sub2 === "auto-assign"} onpointerenter={() => (sub2 = "auto-assign")} onclick={() => (sub2 = sub2 === "auto-assign" ? null : "auto-assign")}>
          <span class="preset-check" aria-hidden="true"></span>
          <Sparkles class="w-3.5 h-3.5 shrink-0" />
          <span class="preset-label">{AUTO_ASSIGN_LABEL}</span>
          <ChevronRight class="w-3 h-3 shrink-0 ml-auto" />
        </MenuItem>
        <MenuSeparator />
        {#each presetsSubEntries as entry (entry.windowId)}
          <MenuItem onpointerenter={hideSub2} onclick={() => pick(entry.windowId)}>{entry.label}</MenuItem>
        {/each}
      {/snippet}

      {#snippet fly2()}
        {#each autoAssign.radios as r (r.mode)}
          <MenuItem checked={r.checked} disabled={encoder.encoding} onclick={() => pickAssignMode(r.mode)}>
            <span class="preset-check" aria-hidden="true">{#if r.checked}<Check class="w-3.5 h-3.5" />{/if}</span>
            <span class="preset-label">{r.label}</span>
          </MenuItem>
        {/each}
        {#if autoAssign.configure}
          {@const cfg = autoAssign.configure}
          <MenuSeparator />
          <MenuItem onclick={() => configureAutoAssign(cfg.anchor)}>
            <span class="preset-check" aria-hidden="true"></span>
            <span class="preset-label">{cfg.label}</span>
          </MenuItem>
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
    border-radius: var(--r-card);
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
  /* Pastille dans une entrée de <Menu> (portée globale : le menu est rendu hors de ce composant). */
  :global(.menu-update) {
    margin-left: auto;
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--color-accent);
    color: var(--color-on-accent);
    font-size: var(--fs-2xs);
    font-weight: 700;
    white-space: nowrap;
  }
  /* Sous-menu Presets : colonne de coche à largeur fixe (les libellés restent alignés), libellé tronqué si trop long. */
  :global(.menu-fly .preset-check) { display: inline-flex; width: 14px; flex-shrink: 0; color: var(--color-accent); }
  :global(.menu-fly .preset-label) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .menubar :global(.menubar-trigger:hover),
  .menubar :global(.menubar-trigger[aria-expanded="true"]) {
    background: color-mix(in srgb, var(--color-text) 8%, transparent);
    color: var(--color-text);
  }
</style>

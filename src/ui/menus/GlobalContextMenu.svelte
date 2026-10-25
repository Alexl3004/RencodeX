<!--
  GlobalContextMenu.svelte
  Menu clic droit global de l'application (dev et build). Remplace le menu natif de WebView2
  (Précédent / Actualiser / Imprimer…). Contextuel :
   • champ de saisie  → Couper / Copier / Coller / Tout sélectionner
   • texte sélectionné → Copier
   • toujours         → actions de l'app (ajouter, encoder, presets, attribution automatique…)
  Les zones qui ont leur propre menu (lignes du tableau, modales) appellent
  preventDefault() avant : on ne les écrase pas.
  Chaque entrée porte une icône (colonne cohérente) ; « Presets ▸ » et « Attribution automatique ▸ » (mêmes modèles
  que la barre de menus) s'ouvrent au survol après 200 ms (<Menu>), au clic tout de suite.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { appLog } from "#lib/stores/app/appLog";
  import { presetIconByKey } from "#lib/stores/encoding/presetIcons";
  import { shortcutLabel } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { AUTO_ASSIGN_LABEL, AUTO_ASSIGN_VALUE, buildAutoAssignMenu, buildPresetMenuItems, presetsEntryValue, type AssignMode } from "#lib/stores/app/presetsMenuModel";
  import { openPresetCreator, openPresetsSection } from "#lib/stores/app/presetsCreate";
  import { requestNewPreset } from "#lib/stores/app/presetsEditor.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { MENUS, PRESETS_SUBMENU_LABEL, submenuEntries, type WindowId } from "#lib/stores/app/windowsModel";
  import { isEditableTarget } from "#lib/nativeGuard";
  import type { ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import ShortcutKbd from "#components/ShortcutKbd.svelte";
  import { Menu, MenuItem, MenuSeparator } from "#components/base";
  import {
    Scissors, Copy, ClipboardPaste, TextSelect, FilePlus2, FolderSearch, Play, Pause,
    Search, Keyboard, SlidersHorizontal, Sparkles, Plus, Trash2, FileDown,
  } from "@lucide/svelte";

  type Target = { x: number; y: number; el: HTMLElement | null; selection: string };

  let menu = $state<Target | null>(null);
  /** Sous-menu ouvert (« presets » ou « auto-assign »). */
  let sub = $state<string | null>(null);

  const editable = $derived(menu?.el && isEditableTarget(menu.el) ? (menu.el as HTMLInputElement | HTMLTextAreaElement) : null);
  const readOnly = $derived(!!editable && ("readOnly" in editable ? editable.readOnly : false));
  const hasSelection = $derived(!!menu?.selection);

  // Presets / attribution automatique : mêmes modèles que MenuBar (coche sur l'actif, « Personnalisé » si modifié à la main).
  const presetItems = $derived(
    buildPresetMenuItems(encoder.allEncodePresets(), encoder.activePresetId, encoder.assignMode, null),
  );
  const presetsValue = $derived(presetsEntryValue(presetItems) ?? undefined);
  const autoAssign = $derived(buildAutoAssignMenu(encoder.assignMode));
  const presetsListEntries = submenuEntries(MENUS.find((m) => m.id === "encoding")!, "presets");

  const busy = $derived(encoder.encoding || encoder.extractingSubs);

  // ── Ouverture / fermeture ─────────────────────────────────────────────────
  function selectionOf(el: HTMLElement | null): string {
    if (el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) {
      const { selectionStart: s, selectionEnd: e } = el;
      return s != null && e != null && e > s ? el.value.slice(s, e) : "";
    }
    return window.getSelection()?.toString() ?? "";
  }

  function onContextMenu(e: MouseEvent) {
    // Les menus propres à une zone (lignes, modales) ont déjà pris l'événement.
    const handled = e.defaultPrevented;
    // Jamais de menu natif du navigateur.
    e.preventDefault();
    if (handled) return;
    const t = e.target as HTMLElement | null;
    if (t?.closest("[data-menu-root]")) return;

    // Touche « Menu » / Maj+F10 : pas de coordonnées → centre de l'élément ciblé.
    let x = e.clientX, y = e.clientY;
    if (x === 0 && y === 0 && t) {
      const r = t.getBoundingClientRect();
      x = r.left + Math.min(r.width / 2, 40);
      y = r.top + Math.min(r.height / 2, 20);
    }
    sub = null;
    menu = { x, y, el: t, selection: selectionOf(t) };
  }

  function close() { menu = null; sub = null; }

  onMount(() => {
    document.addEventListener("contextmenu", onContextMenu);
    return () => document.removeEventListener("contextmenu", onContextMenu);
  });

  // ── Édition ───────────────────────────────────────────────────────────────
  function doCopy() {
    const el = menu?.el, text = menu?.selection ?? "";
    close();
    if (el && isEditableTarget(el)) { el.focus(); document.execCommand("copy"); return; }
    if (text) navigator.clipboard?.writeText(text).catch(() => document.execCommand("copy"));
  }
  function doCut() {
    const el = menu?.el;
    close();
    if (el) { el.focus(); document.execCommand("cut"); }
  }
  async function doPaste() {
    const el = menu?.el;
    close();
    if (!el) return;
    try {
      const text = await navigator.clipboard.readText();
      el.focus();
      if (text) document.execCommand("insertText", false, text);
    } catch {
      appLog("Collage indisponible ici — utilisez Ctrl+V", "warn");
    }
  }
  function doSelectAll() {
    const el = menu?.el;
    close();
    if (el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) { el.focus(); el.select(); }
    else document.execCommand("selectAll");
  }

  // ── Actions de l'app : ShortcutManager les exécute (mêmes gardes que le clavier) ──
  function run(id: ShortcutId | "focus-search") {
    close();
    window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: id }));
  }
  function pickPreset(id: string) {
    close();
    encoder.applyPreset(id);
    encoder.setAssignMode("none"); // un preset fixe quitte les modes automatiques (comme la barre de menus)
  }
  function pickAssignMode(mode: AssignMode) {
    close();
    if (mode !== encoder.assignMode) encoder.setAssignMode(mode);
  }
  function configureAutoAssign(anchor?: string) {
    close();
    void openPresetsSection(windows, anchor);
  }
  function createPreset() {
    close();
    void openPresetCreator(windows, requestNewPreset);
  }
  function openWindow(id: WindowId) {
    close();
    void windows.open({ id });
  }

  const hasFiles = $derived(encoder.files.length > 0);
</script>

{#if menu}
  <Menu x={menu.x} y={menu.y} onclose={close} bind:sub initialFocus="menu" flyRole="menu" flyLabel={sub === "auto-assign" ? AUTO_ASSIGN_LABEL : PRESETS_SUBMENU_LABEL}>
    {#if editable && !readOnly}
      <MenuItem hint="Ctrl+X" disabled={!hasSelection} onclick={doCut}>
        <Scissors class="w-3.5 h-3.5 shrink-0" /> Couper
      </MenuItem>
    {/if}
    {#if hasSelection}
      <MenuItem hint="Ctrl+C" onclick={doCopy}>
        <Copy class="w-3.5 h-3.5 shrink-0" /> Copier
      </MenuItem>
    {/if}
    {#if editable && !readOnly}
      <MenuItem hint="Ctrl+V" onclick={doPaste}>
        <ClipboardPaste class="w-3.5 h-3.5 shrink-0" /> Coller
      </MenuItem>
    {/if}
    {#if editable}
      <MenuItem hint="Ctrl+A" onclick={doSelectAll}>
        <TextSelect class="w-3.5 h-3.5 shrink-0" /> Tout sélectionner
      </MenuItem>
    {/if}
    {#if editable || hasSelection}
      <MenuSeparator />
    {/if}

    <MenuItem disabled={encoder.encoding} onclick={() => run("add-files")}>
      <FilePlus2 class="w-3.5 h-3.5 shrink-0" /> Ajouter des fichiers… <ShortcutKbd id="add-files" />
    </MenuItem>
    <MenuItem disabled={encoder.encoding} onclick={() => run("scan-folder")}>
      <FolderSearch class="w-3.5 h-3.5 shrink-0" /> Scanner un dossier… <ShortcutKbd id="scan-folder" />
    </MenuItem>

    <MenuSeparator />

    {#if encoder.encoding}
      <MenuItem onclick={() => run("pause-resume")}>
        {#if encoder.paused}<Play class="w-3.5 h-3.5 shrink-0" /> Reprendre l'encodage{:else}<Pause class="w-3.5 h-3.5 shrink-0" /> Mettre en pause{/if}
        <ShortcutKbd id="pause-resume" />
      </MenuItem>
    {:else}
      <MenuItem disabled={!hasFiles || encoder.extractingSubs} onclick={() => run("start-encoding")}>
        <Play class="w-3.5 h-3.5 shrink-0" /> Lancer l'encodage <ShortcutKbd id="start-encoding" />
      </MenuItem>
    {/if}
    <MenuItem disabled={encoder.encoding || (!hasFiles && !encoder.extractingSubs)} onclick={() => run("extract-subs")}>
      <FileDown class="w-3.5 h-3.5 shrink-0" />
      {encoder.extractingSubs ? "Afficher l'extraction" : "Extraire les sous-titres…"}
      <ShortcutKbd id="extract-subs" />
    </MenuItem>
    <MenuItem onclick={() => run("focus-search")}>
      <Search class="w-3.5 h-3.5 shrink-0" /> Rechercher <ShortcutKbd id="focus-search" />
    </MenuItem>

    <MenuSeparator />

    <MenuItem sub="presets" expanded={sub === "presets"} value={presetsValue} onclick={() => (sub = "presets")}>
      <SlidersHorizontal class="w-3.5 h-3.5 shrink-0" /> {PRESETS_SUBMENU_LABEL}
    </MenuItem>
    <MenuItem sub="auto-assign" expanded={sub === "auto-assign"} value={AUTO_ASSIGN_VALUE[encoder.assignMode]} onclick={() => (sub = "auto-assign")}>
      <Sparkles class="w-3.5 h-3.5 shrink-0" /> {AUTO_ASSIGN_LABEL}
    </MenuItem>
    <MenuItem onclick={() => run("command-palette")}>
      <Keyboard class="w-3.5 h-3.5 shrink-0" /> Palette de commandes <ShortcutKbd id="command-palette" />
    </MenuItem>

    {#if hasFiles}
      <MenuSeparator />
      <MenuItem danger disabled={busy} onclick={() => run("clear-session")}>
        <Trash2 class="w-3.5 h-3.5 shrink-0" /> Vider la session <ShortcutKbd id="clear-session" />
      </MenuItem>
    {/if}

    {#snippet fly()}
      {#if sub === "auto-assign"}
        {#each autoAssign.radios as r (r.mode)}
          <MenuItem checked={r.checked} disabled={encoder.encoding} onclick={() => pickAssignMode(r.mode)}>{r.label}</MenuItem>
        {/each}
        {#if autoAssign.configure}
          <MenuSeparator />
          <MenuItem reserve="check" onclick={() => configureAutoAssign(autoAssign.configure?.anchor)}>{autoAssign.configure.label}</MenuItem>
        {/if}
      {:else}
        {#each presetItems as p (p.id)}
          {@const PIcon = presetIconByKey(p.iconKey)?.component}
          {#if p.readOnly}
            <MenuItem readonly checked={true} reserve="icon">{p.label}</MenuItem>
            <MenuSeparator />
          {:else}
            <MenuItem checked={p.active} reserve={PIcon ? undefined : "icon"} disabled={encoder.encoding} onclick={() => pickPreset(p.id)}>
              {#if PIcon}<PIcon class="w-3.5 h-3.5 shrink-0" />{/if}{p.label}
            </MenuItem>
          {/if}
        {/each}
        <MenuSeparator />
        <MenuItem reserve="check" disabled={encoder.encoding} hint={shortcutLabel("create-preset") ?? undefined} onclick={createPreset}>
          <Plus class="w-3.5 h-3.5 shrink-0" /> Créer un preset…
        </MenuItem>
        {#each presetsListEntries as entry (entry.windowId)}
          <MenuItem reserve="both" onclick={() => openWindow(entry.windowId)}>{entry.label}</MenuItem>
        {/each}
      {/if}
    {/snippet}
  </Menu>
{/if}

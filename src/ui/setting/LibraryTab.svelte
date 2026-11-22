<!--
  LibraryTab — Encodage › Rangement : tri automatique du fichier ENCODÉ.
  Même principe que la liste des préréglages : la liste des TYPES DE CONTENU (intégrés + personnalisés). Double-clic (ou Entrée,
  ou « Modifier » du menu contextuel) = configuration de ce type (LibraryTypeEditor : dossier de rangement, schéma, règles).
  Chaque type est indépendant des autres ; seuls quelques réglages communs (cas particuliers, contrôle) sont sous la liste.
-->
<script lang="ts">
  import { LIBRARY_HELP } from "#lib/ui/settingsHelp";
  import { ask } from "@tauri-apps/plugin-dialog";
  import { ChevronDown, ChevronUp, Download, FolderOpen, Pencil, Plus, Power, RotateCcw, Trash2, Upload } from "@lucide/svelte";
  import { Badge, Button, Field, Menu, MenuItem, MenuSeparator, Note, SettingColumn, SettingGroup, SettingPage, SettingRow, Switch, Select } from "#components/base";
  import { fromSegments } from "#lib/ui/selectModel";
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { LibraryExistsPolicy, LibraryReviewMode, LibraryTypeRef, NoSeasonPolicy, TitleSource } from "#lib/stores/types";
  import {
    EXISTS_OPTIONS, LIBRARY_CUSTOM_TYPES_MAX, LIBRARY_LAYOUTS, NO_SEASON_OPTIONS, REVIEW_OPTIONS, defaultLibrarySortConfig,
    isDefaultLibrarySortConfig, libraryTypeEntries, validateLibraryTypeName, type LibraryLayoutId, type LibraryTypeEntry,
  } from "#lib/stores/encoding/librarySort";
  import {
    TITLE_SOURCE_CHOICES, addCustomType, asksAboutSeason, detectTypeLayout, moveCustomType, removalSummary, removeCustomType,
    rootProblem, withTypeEnabled,
  } from "#lib/stores/app/libraryWizardModel";
  import { exportLibraryType, importLibraryType } from "#lib/actions/libraryTypeTransfer.svelte";
  import LibraryTypeEditor from "./LibraryTypeEditor.svelte";

  let cfg = $derived(encoder.librarySort);
  let entries = $derived(libraryTypeEntries(cfg));
  let rootMsg = $derived(cfg.root.trim() ? rootProblem(cfg) : null);

  /** Type en cours de configuration (`null` = la liste). */
  let editing = $state<LibraryTypeRef | null>(null);
  let selected = $state<LibraryTypeRef | null>(null);
  let menu = $state<{ x: number; y: number; entry: LibraryTypeEntry } | null>(null);

  // ── Affichage d'une ligne ────────────────────────────────────────────────
  const NONE = "—";
  function layoutLabel(ref: LibraryTypeRef): string {
    const id = detectTypeLayout(cfg, ref);
    return id === "custom" ? "Personnalisé" : (LIBRARY_LAYOUTS.find((l) => l.id === id)?.label ?? id);
  }
  /** Dossier racine effectif (propre au type, sinon commun) et origine. */
  function folderOf(e: LibraryTypeEntry): { path: string; own: boolean } {
    const own = e.rule.root.trim();
    return own ? { path: own, own: true } : { path: cfg.root.trim(), own: false };
  }
  const rulesOf = (e: LibraryTypeEntry) => cfg.custom_types.find((t) => t.id === e.ref)?.rules.length ?? 0;

  // ── Actions ──────────────────────────────────────────────────────────────
  const edit = (e: LibraryTypeEntry) => { menu = null; selected = e.ref; editing = e.ref; };
  function exportRow(e: LibraryTypeEntry) { menu = null; void exportLibraryType(e.ref); }
  async function importType() { const ref = await importLibraryType(); if (ref) selected = ref; }
  function toggle(e: LibraryTypeEntry, on: boolean) { menu = null; encoder.setLibrarySort(withTypeEnabled(cfg, e.ref, on)); }
  function move(e: LibraryTypeEntry, delta: -1 | 1) {
    menu = null;
    if (!e.builtin) encoder.setLibrarySort(moveCustomType(cfg, e.ref as `ct_${string}`, delta));
  }
  async function remove(e: LibraryTypeEntry) {
    menu = null;
    const rm = removalSummary(cfg, e.ref as `ct_${string}`);
    if (!rm) return;
    const ok = await ask(rm.message, { title: `Supprimer « ${rm.name} » ?`, kind: "warning", okLabel: "Supprimer", cancelLabel: "Annuler" });
    if (ok) encoder.setLibrarySort(removeCustomType(cfg, e.ref as `ct_${string}`));
  }
  function onRowKey(ev: KeyboardEvent, e: LibraryTypeEntry) {
    if (ev.target !== ev.currentTarget) return;
    if (ev.key === "Enter") { ev.preventDefault(); edit(e); }
    else if (ev.key === " ") { ev.preventDefault(); selected = e.ref; }
    else if (ev.key === "ContextMenu" || (ev.key === "F10" && ev.shiftKey)) {
      ev.preventDefault();
      const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
      menu = { x: r.left + 24, y: r.bottom, entry: e };
    }
  }

  // ── Nouveau type ─────────────────────────────────────────────────────────
  let creating = $state(false);
  let newName = $state("");
  let newLayout = $state<LibraryLayoutId>("by_category");
  let newError = $state<string | null>(null);
  let newProblem = $derived.by(() => {
    if (!newName.trim()) return null;
    const v = validateLibraryTypeName(newName, cfg.custom_types);
    return v.ok ? null : v.message;
  });
  function submitCreate() {
    const r = addCustomType(cfg, newName, newLayout);
    if (!r.ok) { newError = r.message; return; }
    encoder.setLibrarySort(r.config);
    creating = false; newName = ""; newError = null;
    selected = r.id; editing = r.id; // on enchaîne sur sa configuration
  }

  async function browseRoot() {
    try {
      const dialog = await import("@tauri-apps/plugin-dialog");
      const dir = await dialog.open({ directory: true, defaultPath: cfg.root.trim() || undefined });
      if (dir && typeof dir === "string") encoder.patchLibrarySort({ root: dir });
    } catch (e) {
      console.warn("[library] sélection de dossier impossible", e);
    }
  }
  async function resetAll() {
    const ok = await ask("Tri désactivé, racines vides, types personnalisés supprimés.", {
      title: "Réinitialiser la bibliothèque ?", kind: "warning", okLabel: "Réinitialiser", cancelLabel: "Annuler",
    });
    if (ok) { encoder.setLibrarySort(defaultLibrarySortConfig()); editing = null; selected = null; }
  }
</script>

{#if editing}
  <!-- Éditeur d'un type : page qui défile seule (la fenêtre est une page « desktop » sans défilement). -->
  <div class="lib-editor">
    {#key editing}
      <LibraryTypeEditor typeRef={editing} onclose={() => (editing = null)} />
    {/key}
  </div>
{:else}
  <!-- Page à navigation : une section à la fois (activation, types, cas particuliers, contrôle, réinitialisation). -->
  <SettingPage title="Rangement" nav>
    <SettingColumn>
    <SettingGroup title="Activation" description="Le fichier encodé est rangé dans votre bibliothèque selon son type, son titre et sa saison. Désactivé : il reste dans le dossier de sortie.">
      <SettingRow title="Trier automatiquement les fichiers encodés" description="Seul le dossier change : le nom du fichier vient du Nommage.">
        <Switch checked={cfg.enabled} label="Trier automatiquement les fichiers encodés" onchange={(v) => encoder.patchLibrarySort({ enabled: v })} />
      </SettingRow>
      <SettingRow title="Racine commune" help={LIBRARY_HELP.root} description="Utilisée par les types qui n'ont pas leur propre dossier." stacked>
        <div class="path">
          <Field size="sm" mono class="flex-1 min-w-0" value={cfg.root} placeholder="D:\Médias" spellcheck="false" invalid={rootMsg !== null}
            aria-label="Racine commune de la bibliothèque" oninput={(e) => encoder.patchLibrarySort({ root: (e.target as HTMLInputElement).value })} />
          <Button variant="secondary" size="sm" aria-label="Parcourir" title="Parcourir" onclick={browseRoot}><FolderOpen class="ico" /></Button>
        </div>
        {#if rootMsg}<Note tone="warn">{rootMsg}</Note>{/if}
      </SettingRow>
    </SettingGroup>

    <SettingGroup title="Types de contenu" description="Double-clic sur un type pour configurer son dossier de rangement. Chaque type est indépendant.">
      <div class="table-wrap">
        <table class="pl-table">
          <caption class="sr-only">Types de contenu. Entrée : configurer. Touche Menu : actions.</caption>
          <thead>
            <tr>
              <th scope="col" class="c-on">Rangé</th>
              <th scope="col">Type</th>
              <th scope="col">Rangement</th>
              <th scope="col">Dossier</th>
              <th scope="col" class="c-num">Règles</th>
            </tr>
          </thead>
          <tbody>
            {#each entries as e (e.ref)}
              {@const f = folderOf(e)}
              <tr
                class:row-active={selected === e.ref}
                class:row-off={!e.rule.enabled}
                tabindex="0"
                aria-current={selected === e.ref ? "true" : undefined}
                title="Double-clic : configurer ce type"
                onclick={() => (selected = e.ref)}
                ondblclick={() => edit(e)}
                oncontextmenu={(ev) => { ev.preventDefault(); selected = e.ref; menu = { x: ev.clientX, y: ev.clientY, entry: e }; }}
                onkeydown={(ev) => onRowKey(ev, e)}
              >
                <td class="c-on" onclick={(ev) => ev.stopPropagation()} ondblclick={(ev) => ev.stopPropagation()}>
                  <Switch checked={e.rule.enabled} label={`Ranger : ${e.label}`} onchange={(v) => toggle(e, v)} />
                </td>
                <td class="c-name">
                  <span class="name">{e.label}</span>
                  {#if !e.builtin}<Badge tone="muted">personnalisé</Badge>{/if}
                </td>
                <td>{e.rule.enabled ? layoutLabel(e.ref) : NONE}</td>
                <td class="c-path" title={f.path}>
                  {#if !e.rule.enabled}{NONE}
                  {:else if !f.path}<Badge tone="warn">Aucun dossier</Badge>
                  {:else}<span class="mono">{f.path}</span>{#if f.own}<Badge tone="on">propre</Badge>{/if}{/if}
                </td>
                <td class="c-num">{#if e.builtin}{NONE}{:else if rulesOf(e)}{rulesOf(e)}{:else}<span class="muted">manuel</span>{/if}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>

      {#if creating}
        <div class="create">
          <Field size="sm" class="w-full" value={newName} placeholder="Nom du type, ex. Documentaire" spellcheck="false" maxlength={40}
            invalid={!!newProblem || !!newError} aria-label="Nom du nouveau type"
            oninput={(e) => { newName = (e.target as HTMLInputElement).value; newError = null; }}
            onkeydown={(e: KeyboardEvent) => { if (e.key === "Enter" && newName.trim() && !newProblem) submitCreate(); if (e.key === "Escape") creating = false; }} />
          {#if newProblem || newError}<Note tone="warn">{newProblem ?? newError}</Note>{/if}
          <Select size="sm" class="w-48" options={fromSegments(LIBRARY_LAYOUTS.map((l) => ({ id: l.id, label: l.label })))} value={newLayout} aria-label="Schéma de départ"
            onchange={(id) => (newLayout = id as LibraryLayoutId)} />
          <div class="actions">
            <Button variant="primary" size="sm" disabled={!newName.trim() || !!newProblem} onclick={submitCreate}><Plus class="ico" /> Créer et configurer</Button>
            <Button variant="ghost" size="sm" onclick={() => (creating = false)}>Annuler</Button>
          </div>
        </div>
      {:else}
        <div class="actions">
          <Button variant="primary" size="sm" disabled={cfg.custom_types.length >= LIBRARY_CUSTOM_TYPES_MAX}
            onclick={() => { creating = true; newName = ""; newError = null; }}><Plus class="ico" /> Créer un type…</Button>
          <Button variant="secondary" size="sm" onclick={() => void importType()}><Download class="ico" /> Importer un type…</Button>
          <Button variant="secondary" size="sm" disabled={!selected} onclick={() => { const e = entries.find((x) => x.ref === selected); if (e) edit(e); }}>
            <Pencil class="ico" /> Configurer
          </Button>
        </div>
      {/if}
    </SettingGroup>

    </SettingColumn>
    <SettingColumn>
        <SettingGroup title="Cas particuliers">
          {#if asksAboutSeason(cfg)}
            <SettingRow title="Si la saison est introuvable" help={LIBRARY_HELP.noSeason} description="Par exemple un épisode absolu (EP1180) sans numéro de saison.">
              <Select size="sm" class="w-48" options={fromSegments(NO_SEASON_OPTIONS)} value={cfg.no_season} aria-label="Saison introuvable" onchange={(id) => encoder.patchLibrarySort({ no_season: id as NoSeasonPolicy })} />
            </SettingRow>
          {/if}
          <SettingRow title="Si le fichier existe déjà" help={LIBRARY_HELP.ifExists}>
            <Select size="sm" class="w-48" options={fromSegments(EXISTS_OPTIONS)} value={cfg.if_exists} aria-label="Fichier déjà présent" onchange={(id) => encoder.patchLibrarySort({ if_exists: id as LibraryExistsPolicy })} />
          </SettingRow>
          <SettingRow title="Source du titre" help={LIBRARY_HELP.titleSource} description="D'où vient le nom du dossier du film ou de la série.">
            <Select size="sm" class="w-48" options={fromSegments(TITLE_SOURCE_CHOICES)} value={cfg.title_source} aria-label="Source du titre" onchange={(id) => encoder.patchLibrarySort({ title_source: id as TitleSource })} />
          </SettingRow>
        </SettingGroup>
        <SettingGroup title="Contrôle avant déplacement">
          <SettingRow title="Valider les déplacements" help={LIBRARY_HELP.review}>
            <Select size="sm" class="w-48" options={fromSegments(REVIEW_OPTIONS)} value={cfg.review} aria-label="Validation des déplacements" onchange={(id) => encoder.patchLibrarySort({ review: id as LibraryReviewMode })} />
          </SettingRow>
          <SettingRow title="Réutiliser un dossier de titre déjà présent" help={LIBRARY_HELP.mergeVariants} description="« dark », « Dark » et « Dark (2017) » vont dans le même dossier s'il existe.">
            <Switch checked={cfg.merge_variants} label="Réutiliser un dossier de titre déjà présent" onchange={(v) => encoder.patchLibrarySort({ merge_variants: v })} />
          </SettingRow>
          <SettingRow title="Trier seulement si la vérification est OK" help={LIBRARY_HELP.onlyIfVerified} description="Un échec de vérification bloque toujours le tri ; l'avertissement le bloque aussi si coché.">
            <Switch checked={cfg.only_if_verified} label="Trier seulement si la vérification est OK" onchange={(v) => encoder.patchLibrarySort({ only_if_verified: v })} />
          </SettingRow>
        </SettingGroup>
        <SettingGroup title="Réinitialiser">
          <SettingRow title="Rétablir les réglages par défaut de la bibliothèque" description="Tri désactivé, racines vides, types personnalisés supprimés.">
            <Button variant="secondary" size="sm" disabled={isDefaultLibrarySortConfig(cfg)} onclick={resetAll}><RotateCcw class="ico" /> Réinitialiser</Button>
          </SettingRow>
        </SettingGroup>
    </SettingColumn>
  </SettingPage>
{/if}

{#if menu}
  {@const e = menu.entry}
  {@const idx = cfg.custom_types.findIndex((t) => t.id === e.ref)}
  <Menu x={menu.x} y={menu.y} label={`Actions pour ${e.label}`} onclose={() => (menu = null)}>
    <MenuItem onclick={() => edit(e)}><Pencil class="ico-sm" /> Configurer…</MenuItem>
    <MenuItem onclick={() => exportRow(e)}><Upload class="ico-sm" /> Exporter…</MenuItem>
    <MenuItem onclick={() => toggle(e, !e.rule.enabled)}><Power class="ico-sm" /> {e.rule.enabled ? "Ne plus ranger" : "Ranger ce type"}</MenuItem>
    {#if !e.builtin}
      <MenuSeparator />
      <MenuItem disabled={idx <= 0} onclick={() => move(e, -1)}><ChevronUp class="ico-sm" /> Priorité plus haute</MenuItem>
      <MenuItem disabled={idx >= cfg.custom_types.length - 1} onclick={() => move(e, 1)}><ChevronDown class="ico-sm" /> Priorité plus basse</MenuItem>
      <MenuSeparator />
      <MenuItem danger onclick={() => remove(e)}><Trash2 class="ico-sm" /> Supprimer…</MenuItem>
    {/if}
  </Menu>
{/if}

<style>
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .path { display: flex; align-items: center; gap: 6px; }
  .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: var(--sp-3, 10px); }
  .create { display: flex; flex-direction: column; gap: var(--sp-3, 8px); margin-top: var(--sp-3, 10px); }
  .muted { color: var(--color-subtext2); }
  .mono { font-family: var(--font-mono), monospace; }

  .table-wrap { max-height: var(--win-rows-max, 360px); overflow: auto; border: 1px solid var(--color-border); border-radius: var(--r-card); }
  .pl-table { width: 100%; border-collapse: collapse; font-size: var(--fs-xs); }
  .pl-table th, .pl-table td { padding: 4px 8px; text-align: left; white-space: nowrap; border-top: 1px solid var(--color-border); vertical-align: middle; }
  .pl-table thead th { position: sticky; top: 0; z-index: 1; border-top: none; background: var(--color-layer-2); color: var(--color-subtext); font-weight: 600; }
  .pl-table tbody tr { color: var(--color-subtext); cursor: default; }
  .pl-table tbody tr:first-child td { border-top: none; }
  .pl-table tbody tr:hover { background: var(--color-muted); }
  .pl-table tbody tr:focus-visible { outline: 2px solid var(--color-accent); outline-offset: -2px; }
  .row-active { color: var(--color-text); background: var(--color-muted); }
  .row-active .name { font-weight: 600; }
  .row-off .name { opacity: 0.6; }
  .c-on { width: 54px; }
  .c-num { text-align: right; font-variant-numeric: tabular-nums; }
  .c-name { display: flex; align-items: center; gap: 4px; }
  .name { color: var(--color-text); }
  .c-path { max-width: 300px; overflow: hidden; text-overflow: ellipsis; }
  .c-path :global(.badge) { margin-left: 6px; }

  .lib-editor { height: 100%; min-height: 0; overflow-y: auto; }
</style>

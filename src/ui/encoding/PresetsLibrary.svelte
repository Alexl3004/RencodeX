<!--
  PresetsLibrary — espace Préréglages › Bibliothèque des presets (direction A « Bibliothèque »).
    Gauche : bibliothèque (filtre ; « Mes préréglages » puis « Intégrés », intacts compris) — icône, nom, résumé, étoile
             du preset par défaut, coche du preset actif. Un clic AFFICHE la fiche ; double-clic ou « Utiliser » ACTIVE.
    Droite : la fiche EST l'éditeur (PresetsTab) — onglet « Récap » (tout le preset sur une page, comparaison), puis les
             onglets d'édition. « + » crée (assistant dans la fiche), « Modifier » ou un onglet modifie.
  Changer de preset pendant une modification ou une création passe par la garde de l'éditeur (Enregistrer / Ignorer /
  Rester). Actions : mêmes méthodes et confirmations que l'ancienne liste — aucune nouvelle logique de preset.
-->
<script lang="ts">
  import { ask } from "@tauri-apps/plugin-dialog";
  import { Check, Copy, Ellipsis, Pencil, Plus, Search, Star, Upload } from "@lucide/svelte";
  import { Badge, Button, Field, Menu, MenuItem, MenuSeparator } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { showUndo } from "#lib/stores/app/notice.svelte";
  import { exportPreset, importPresetFromFile } from "#lib/actions/presetTransfer.svelte";
  import type { EncodePreset } from "#lib/stores/types";
  import { presetIconByKey } from "#lib/stores/encoding/presetIcons";
  import { buildLibrary, type LibraryRow } from "#lib/stores/encoding/presetsListModel";
  import PresetsTab from "./PresetsTab.svelte";

  let filter = $state("");
  let viewId = $state<string | null>(null);
  let more = $state<{ x: number; y: number } | null>(null);
  /** La fiche (lecture / modification / création) : la bibliothèque lui demande de quitter avant de changer de preset. */
  let sheet = $state<ReturnType<typeof PresetsTab> | null>(null);

  const presets = $derived(encoder.allEncodePresets());
  const lib = $derived(buildLibrary({ presets, activeId: encoder.activePresetId, defaultId: encoder.defaultPresetId, filter }));
  const allRows = $derived([...lib.custom, ...lib.builtin]);

  // Preset affiché : choix de l'utilisateur s'il existe encore, sinon l'actif, sinon le premier.
  const shownId = $derived(
    viewId && presets.some((p) => p.id === viewId) ? viewId
      : encoder.activePresetId && presets.some((p) => p.id === encoder.activePresetId) ? encoder.activePresetId
      : (presets[0]?.id ?? null),
  );
  const shown = $derived(presets.find((p) => p.id === shownId) ?? null);
  // Ligne du preset affiché, calculée à part : il peut être masqué de la liste par le filtre.
  const shownLib = $derived(shown ? buildLibrary({ presets: [shown], activeId: encoder.activePresetId, defaultId: encoder.defaultPresetId }) : null);
  const shownRow = $derived(shownLib ? (shownLib.custom[0] ?? shownLib.builtin[0] ?? null) : null);

  /** Affiche un autre preset : une modification ou une création en cours est d'abord quittée (garde). */
  async function show(id: string) {
    if (id === shownId) return;
    if (sheet && !(await sheet.leave())) return;
    viewId = id;
  }

  // ── Actions (mêmes chemins que l'ancienne liste) ──────────────────────────
  function use(p: EncodePreset) { encoder.applyPreset(p.id); }
  function duplicate(p: EncodePreset) { more = null; encoder.duplicateEncodePreset(p.id); }
  function exportShown(p: EncodePreset) { more = null; void exportPreset(p.id); }
  function toggleDefault(r: LibraryRow) {
    more = null;
    if (r.isDefault) encoder.resetDefaultPreset();
    else encoder.setDefaultPreset(r.preset.id);
  }
  // Sans confirmation : la suppression se défait depuis le message « … · Annuler » (préréglage, défaut, fichiers).
  function remove(r: LibraryRow) {
    more = null;
    const undo = encoder.deleteEncodePreset(r.preset.id);
    if (undo) showUndo(`« ${r.preset.label} » ${r.origin === "builtin" ? "masqué" : "supprimé"}`, undo);
  }
  async function resetBuiltins() {
    more = null;
    const ok = await ask(
      "Les presets intégrés modifiés ou masqués reviennent à leur version d'origine. Vos presets personnels ne changent pas.",
      { title: "Réinitialiser les presets intégrés ?", kind: "warning", okLabel: "Réinitialiser", cancelLabel: "Annuler" },
    );
    if (ok) encoder.restoreBuiltinPresets();
  }
  function openMore(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    more = more ? null : { x: r.right, y: r.bottom + 4 };
  }

  // ↑ / ↓ dans la bibliothèque : ligne précédente / suivante (affiche, n'active pas). Écouteur posé en code : la liste
  // n'est pas un élément interactif (pas d'attribut onkeydown sans avertissement a11y).
  let listEl = $state<HTMLElement | null>(null);
  $effect(() => {
    const el = listEl;
    if (!el) return;
    el.addEventListener("keydown", onListKey);
    return () => el.removeEventListener("keydown", onListKey);
  });
  function onListKey(e: KeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const i = allRows.findIndex((r) => r.preset.id === shownId);
    const next = allRows[Math.max(0, Math.min(allRows.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))];
    if (!next) return;
    e.preventDefault();
    void show(next.preset.id).then(() => listEl?.querySelector<HTMLElement>(`[data-preset-id="${shownId}"]`)?.focus());
  }
</script>

{#snippet libRow(r: LibraryRow)}
  {@const Ico = presetIconByKey(r.preset.icon)?.component}
  <Button
    variant="ghost"
    class="lib-row {r.preset.id === shownId ? 'lib-row--on' : ''}"
    data-preset-id={r.preset.id}
    aria-current={r.preset.id === shownId ? "true" : undefined}
    title={r.active ? `${r.preset.label} — preset actif` : `${r.preset.label} — double-clic pour l'utiliser`}
    onclick={() => void show(r.preset.id)}
    ondblclick={() => use(r.preset)}
  >
    <span class="lib-ico" aria-hidden="true">{#if Ico}<Ico class="ico" />{/if}</span>
    <span class="lib-text">
      <span class="lib-name">{r.preset.label}{#if r.modified}<span class="lib-mod"> · modifié</span>{/if}</span>
      <span class="lib-line">{r.line}</span>
    </span>
    {#if r.isDefault}<Star class="ico-sm lib-star" aria-label="Preset par défaut" />{/if}
    {#if r.active}<Check class="ico-sm lib-check" aria-label="Preset actif" />{/if}
  </Button>
{/snippet}

<div class="lib" data-anchor-root>
  <!-- ── Bibliothèque ── -->
  <div class="lib-side">
    <div class="lib-tools">
      <div class="lib-search">
        <Search class="ico-sm lib-search-ico" aria-hidden="true" />
        <Field size="sm" class="w-full" bind:value={filter} placeholder="Filtrer les préréglages" aria-label="Filtrer les préréglages" />
      </div>
      <Button variant="ghost" size="sm" class="lib-tool" title="Créer un preset" aria-label="Créer un preset" onclick={() => sheet?.create()}><Plus class="ico" /></Button>
      <Button variant="ghost" size="sm" class="lib-tool" title="Importer un preset" aria-label="Importer un preset" onclick={() => void importPresetFromFile()}><Upload class="ico" /></Button>
    </div>
    <!-- Liste : ↑ / ↓ parcourent les presets (le clavier passe par les boutons de ligne). -->
    <div class="lib-list" role="group" aria-label="Bibliothèque de préréglages" bind:this={listEl}>
      {#if lib.custom.length > 0}
        <p class="lib-group">Mes préréglages</p>
        {#each lib.custom as r (r.preset.id)}{@render libRow(r)}{/each}
      {/if}
      {#if lib.builtin.length > 0}
        <p class="lib-group">Intégrés</p>
        {#each lib.builtin as r (r.preset.id)}{@render libRow(r)}{/each}
      {/if}
      {#if allRows.length === 0}<p class="lib-empty" role="status">Aucun préréglage ne correspond</p>{/if}
    </div>
  </div>

  <!-- ── Fiche : Récap + onglets d'édition (PresetsTab) ── -->
  <div class="sheet">
    {#if shown || presets.length > 0}
      <PresetsTab bind:this={sheet} {shown} onfocus={(id) => { if (id) viewId = id; }}>
        {#snippet viewHead()}
          {#if shown && shownRow}
            {@const Ico = presetIconByKey(shown.icon)?.component}
            <div class="sheet-head">
              {#if Ico}<span class="sheet-ico" aria-hidden="true"><Ico class="ico" /></span>{/if}
              <h2 class="sheet-title">{shown.label}</h2>
              {#if shownRow.active}<Badge tone="on">Actif</Badge>{/if}
              {#if shownRow.isDefault}<Badge tone="muted">Par défaut</Badge>{/if}
              {#if shownRow.modified}<Badge tone="muted">Modifié</Badge>{/if}
              <span class="sheet-gap"></span>
              {#if !shownRow.active}
                <Button variant="primary" size="sm" onclick={() => use(shown)}>Utiliser</Button>
              {/if}
              <Button variant="secondary" size="sm" onclick={() => sheet?.edit(shown)}><Pencil class="ico-sm" aria-hidden="true" />Modifier</Button>
              <Button variant="ghost" size="sm" onclick={() => duplicate(shown)}><Copy class="ico-sm" aria-hidden="true" />Dupliquer</Button>
              <Button variant="ghost" size="sm" class="sheet-more" aria-label="Autres actions" title="Autres actions" aria-haspopup="menu" aria-expanded={!!more} onclick={openMore}>
                <Ellipsis class="ico" aria-hidden="true" />
              </Button>
            </div>
            {#if shown.description}<p class="sheet-desc">{shown.description}</p>{/if}
          {/if}
        {/snippet}
      </PresetsTab>
    {:else}
      <p class="lib-empty" role="status">Aucun préréglage</p>
    {/if}
  </div>
</div>

{#if more && shownRow}
  <Menu x={more.x} y={more.y} anchor="element" alignEnd label="Autres actions" onclose={() => (more = null)}>
    <MenuItem onclick={() => exportShown(shownRow.preset)}>Exporter…</MenuItem>
    <MenuItem onclick={() => toggleDefault(shownRow)}>{shownRow.isDefault ? "Ne plus utiliser par défaut" : "Définir par défaut"}</MenuItem>
    <MenuSeparator />
    <MenuItem onclick={() => remove(shownRow)}>{shownRow.origin === "builtin" ? "Masquer" : "Supprimer"}</MenuItem>
    <MenuItem onclick={() => void resetBuiltins()}>Réinitialiser les presets intégrés…</MenuItem>
  </Menu>
{/if}

<style>
  .lib { flex: 1 1 0; min-height: 0; display: flex; }

  /* Bibliothèque : colonne de liste, filets fins, pas de cartes. */
  .lib-side { flex: none; width: 280px; min-height: 0; display: flex; flex-direction: column; border-right: 1px solid var(--color-border); }
  .lib-tools { flex: none; display: flex; align-items: center; gap: var(--sp-2); padding: var(--sp-4) var(--sp-4) var(--sp-3); }
  .lib-search { position: relative; flex: 1 1 0; min-width: 0; display: flex; align-items: center; }
  .lib-search :global(.lib-search-ico) { position: absolute; left: var(--sp-3); color: var(--color-subtext); pointer-events: none; z-index: 1; }
  .lib-search :global(.ctl-input) { padding-left: var(--sp-7); }
  .lib-tools :global(.btn.lib-tool) { padding: var(--sp-2); min-width: 0; color: var(--color-subtext); }
  .lib-tools :global(.btn.lib-tool:hover) { color: var(--color-text); }
  .lib-list { flex: 1 1 0; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--sp-1); padding: 0 var(--sp-4) var(--sp-4); }
  .lib-group { margin: var(--sp-4) 0 var(--sp-2); padding: 0 var(--sp-3); font-size: var(--fs-caption); color: var(--color-subtext); }
  .lib-list :global(.btn.lib-row) {
    flex: none; display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-4);
    width: 100%; height: 44px; min-height: 0; padding: 0 var(--sp-3); border: 0; text-align: left; font-weight: 400;
  }
  .lib-list :global(.btn.lib-row--on) { position: relative; background-color: var(--pressed-veil); }
  .lib-list :global(.btn.lib-row--on::before) {
    content: ""; position: absolute; left: 0; top: 10px; bottom: 10px; width: 3px; border-radius: 2px; background: var(--color-accent);
  }
  .lib-ico { flex: none; display: inline-flex; width: 16px; color: var(--color-subtext); }
  .lib-text { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .lib-name, .lib-line { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lib-name { font-size: var(--fs-sm); color: var(--color-text); }
  .lib-mod { color: var(--color-subtext); }
  .lib-line { font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .lib-list :global(.lib-star) { flex: none; color: var(--color-subtext); }
  .lib-list :global(.lib-check) { flex: none; color: var(--color-accent); }
  .lib-empty { margin: var(--sp-6) 0; text-align: center; font-size: var(--fs-sm); color: var(--color-subtext); }

  /* Fiche : la tête (nom, badges, actions), puis les onglets de PresetsTab ; seul l'onglet affiché défile. */
  .sheet { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; padding: var(--sp-6) var(--sp-7) var(--sp-6); }
  .sheet-head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); min-height: var(--ctl-h-lg); }
  .sheet-ico { display: inline-flex; color: var(--color-subtext); }
  .sheet-title { margin: 0 var(--sp-2) 0 0; min-width: 0; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; color: var(--color-text); }
  .sheet-gap { flex: 1 1 0; }
  .sheet-head :global(.btn) { gap: var(--sp-2); }
  .sheet-head :global(.btn.sheet-more) { padding: var(--sp-2); min-width: 0; }
  .sheet-desc { margin: var(--sp-3) 0 0; max-width: 640px; font-size: var(--fs-sm); color: var(--color-subtext); }
</style>

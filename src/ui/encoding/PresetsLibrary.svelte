<!--
  PresetsLibrary — Encodage › Bibliothèque des préréglages. En-tête : le préréglage utilisé, créer, importer.
    Gauche : bibliothèque (filtre ; « Intégrés » puis « Mes préréglages ») — icône, nom, résumé. Un clic AFFICHE la fiche ;
             double-clic ou « Utiliser » ACTIVE.
    Droite : la fiche EST l'éditeur (PresetsTab) — onglet « Récap » (tout le préréglage sur une page, comparaison), puis les
             onglets d'édition. « Nouveau préréglage » crée (assistant dans la fiche), ouvrir un onglet modifie.
  Changer de preset pendant une modification ou une création passe par la garde de l'éditeur (Enregistrer / Ignorer /
  Rester). Actions : mêmes méthodes et confirmations que l'ancienne liste — aucune nouvelle logique de preset.
-->
<script lang="ts">
  import { ask } from "@tauri-apps/plugin-dialog";
  import { CircleCheck, Copy, Ellipsis, EyeOff, FileDown, Pencil, SlidersHorizontal, Star, StarOff, Trash2 } from "@lucide/svelte";
  import { Button, Menu, MenuItem, MenuSeparator, SearchField } from "#components/base";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import ServicePage from "#components/setting/service/ServicePage.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { encodingExample } from "#lib/encoding/encodingExample.svelte";
  import { showUndo } from "#lib/stores/app/notice.svelte";
  import { exportPreset, importPresetFromFile } from "#lib/actions/presetTransfer.svelte";
  import type { EncodePreset } from "#lib/stores/types";
  import { presetTileIcon } from "#lib/stores/encoding/presetIcons";
  import { buildLibrary, type LibraryRow } from "#lib/stores/encoding/presetsListModel";
  import { NO_OUTCOME, outcomeLine, outcomeTitle, presetOutcome } from "#lib/stores/encoding/presetOutcome";
  import { stats } from "#lib/stores/app/stats.svelte";
  import PresetsTab from "./PresetsTab.svelte";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";

  let filter = $state("");
  let viewId = $state<string | null>(null);
  let more = $state<{ x: number; y: number } | null>(null);
  /** Clic droit (ou Maj+F10 / touche Menu) sur une ligne de la bibliothèque : le préréglage est d'abord affiché. */
  let ctx = $state<{ x: number; y: number; row: LibraryRow } | null>(null);
  /** La fiche (lecture / modification / création) : la bibliothèque lui demande de quitter avant de changer de preset. */
  let sheet = $state<ReturnType<typeof PresetsTab> | null>(null);

  /** Une modification en cours charge son préréglage dans l'encodeur : celui qui était utilisé avant reste affiché « Utilisé ». */
  let held = $state<string | null | undefined>(undefined);
  const usedId = $derived(held === undefined ? encoder.activePresetId : held);
  /** Préréglage comparé dans « Récap ». */
  let compareId = $state<string | null>(null);
  let compareMenu = $state<{ x: number; y: number } | null>(null);

  const presets = $derived(encoder.allEncodePresets());
  const lib = $derived(buildLibrary({ presets, activeId: usedId, defaultId: encoder.defaultPresetId, filter }));
  const allRows = $derived([...lib.custom, ...lib.builtin]);

  // En-tête : sur toute la bibliothèque, filtre ignoré.
  const libAll = $derived(buildLibrary({ presets, activeId: usedId, defaultId: encoder.defaultPresetId }));
  const head = $derived.by(() => {
    const rows = [...libAll.builtin, ...libAll.custom];
    const active = rows.find((r) => r.active) ?? null;
    return {
      active: active?.preset ?? null,
      title: active ? `${active.preset.label} est le préréglage utilisé` : "Aucun préréglage utilisé, réglages personnalisés",
      detail: encodingExample.receivesText(usedId) ?? "Tous les fichiers sans préréglage propre le reçoivent",
    };
  });

  // Preset affiché : choix de l'utilisateur s'il existe encore, sinon l'actif, sinon le premier.
  const shownId = $derived(
    viewId && presets.some((p) => p.id === viewId) ? viewId
      : usedId && presets.some((p) => p.id === usedId) ? usedId
      : (presets[0]?.id ?? null),
  );
  const shown = $derived(presets.find((p) => p.id === shownId) ?? null);
  // Ligne du préréglage affiché, calculée à part : il peut être masqué de la liste par le filtre.
  const shownLib = $derived(shown ? buildLibrary({ presets: [shown], activeId: usedId, defaultId: encoder.defaultPresetId }) : null);
  const shownRow = $derived(shownLib ? (shownLib.custom[0] ?? shownLib.builtin[0] ?? null) : null);

  const shownOutcome = $derived(shown ? presetOutcome(shown, stats.encodedFiles) : null);

  function openCompare(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    compareMenu = compareMenu ? null : { x: r.right, y: r.bottom + 4 };
  }
  async function restoreOne(p: EncodePreset) {
    const ok = await ask("Vos modifications de ce préréglage sont perdues. Les autres ne changent pas.", {
      title: `Rétablir « ${p.label} » ?`, kind: "warning", okLabel: "Rétablir", cancelLabel: "Annuler",
    });
    if (ok) encoder.restoreBuiltinPreset(p.id);
  }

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
      "Les préréglages intégrés modifiés ou masqués reviennent à leur version d'origine. Vos préréglages personnels ne changent pas.",
      { title: "Réinitialiser les préréglages intégrés ?", kind: "warning", okLabel: "Réinitialiser", cancelLabel: "Annuler" },
    );
    if (ok) encoder.restoreBuiltinPresets();
  }
  /** Affiche le préréglage (même garde qu'un clic), puis ouvre le menu ; si l'utilisateur choisit « Rester », pas de menu. */
  async function openCtx(e: MouseEvent, r: LibraryRow) {
    e.preventDefault();
    const at = menuPoint(e);
    await show(r.preset.id);
    if (shownId === r.preset.id) ctx = { ...at, row: r };
  }
  /** Lit la ligne visée AVANT de fermer le menu (le `{@const}` du menu se recalcule une fois `ctx` remis à null). */
  function ctxAct(fn: (r: LibraryRow) => void) {
    if (!ctx) return;
    const r = ctx.row;
    ctx = null;
    fn(r);
  }
  /** Menu « … » de la bibliothèque de l'en-tête. */
  let libMore = $state<{ x: number; y: number } | null>(null);
  function openLibMore(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    libMore = libMore ? null : { x: r.right, y: r.bottom + 4 };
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
  {@const Ico = presetTileIcon(r.preset.icon, r.preset.videoMode).component}
  <Button
    variant="ghost"
    class="lib-row {r.preset.id === shownId ? 'lib-row--on' : ''}"
    data-preset-id={r.preset.id}
    aria-current={r.preset.id === shownId ? "true" : undefined}
    title={r.active ? `${r.preset.label} — préréglage utilisé` : `${r.preset.label} — double-clic pour l'utiliser`}
    onclick={() => void show(r.preset.id)}
    ondblclick={() => use(r.preset)}
    oncontextmenu={(e) => void openCtx(e, r)}
  >
    <!-- Icône, nom, résumé technique ; « Utilisé » et « Modifié » à droite. -->
    <span class="lib-ico" aria-hidden="true"><Ico class="ico" /></span>
    <span class="lib-text">
      <span class="lib-name">{r.preset.label}</span>
      <span class="lib-tech" title={r.detail}>{r.line}</span>
    </span>
    {#if r.active}<span class="lib-pill lib-pill--on">Utilisé</span>{/if}
    {#if r.isDefault && !r.active}<span class="lib-pill" title="Repris si vous réinitialisez les réglages">Après réinitialisation</span>{/if}
    {#if r.modified && !r.active}<span class="lib-mod">Modifié</span>{/if}
  </Button>
{/snippet}

<ServicePage label="Bibliothèque des préréglages" example>
  {#snippet header()}
    <ServiceHeader title={head.title} detail={head.detail} color="var(--color-{head.active ? 'success' : 'warning'})">
      {#snippet mark()}
        {#if head.active}{@const Ico = presetTileIcon(head.active.icon, head.active.videoMode).component}<Ico class="ico" />{:else}<SlidersHorizontal class="ico" />{/if}
      {/snippet}
      {#snippet actions()}
        <Button variant="primary" onclick={() => sheet?.create()}>Nouveau préréglage</Button>
        <Button variant="secondary" onclick={() => void importPresetFromFile()}>Importer…</Button>
        <Button variant="ghost" title="Autres actions" aria-label="Autres actions de la bibliothèque" aria-haspopup="menu" aria-expanded={!!libMore} onclick={openLibMore}><Ellipsis class="ico" /></Button>
      {/snippet}
    </ServiceHeader>
  {/snippet}
  <ServiceGrid cols="list">
  <ServicePanel label="Préréglages">
    <SearchField size="md" bind:value={filter} placeholder="Filtrer les préréglages" label="Filtrer les préréglages" />
    <!-- Liste : ↑ / ↓ parcourent les préréglages (le clavier passe par les boutons de ligne). -->
    <div class="lib-list" role="group" aria-label="Bibliothèque de préréglages" bind:this={listEl}>
      {#if lib.builtin.length > 0}
        <p class="lib-group">Intégrés</p>
        {#each lib.builtin as r (r.preset.id)}{@render libRow(r)}{/each}
      {/if}
      {#if lib.custom.length > 0}
        <p class="lib-group">Mes préréglages</p>
        {#each lib.custom as r (r.preset.id)}{@render libRow(r)}{/each}
      {/if}
      {#if allRows.length === 0}<p class="lib-empty" role="status">Aucun préréglage ne correspond</p>{/if}
    </div>
    <div class="lib-foot">
      <Button variant="ghost" onclick={() => void resetBuiltins()}>Réinitialiser les intégrés…</Button>
    </div>
  </ServicePanel>

  <!-- ── Fiche : Récap + onglets d'édition (PresetsTab) ── -->
  <ServicePanel label="Préréglage affiché">
    {#if shown || presets.length > 0}
      <PresetsTab bind:this={sheet} bind:compareId {shown} onhold={(id) => (held = id)} onfocus={(id) => { if (id) viewId = id; }}>
        {#snippet viewHead()}
          {#if shown && shownRow}
            <div class="sheet-head">
              <div class="sheet-id">
                <h2 class="sheet-title" title={shown.label}>{shown.label}</h2>
                <p class="sheet-sub" title={shownOutcome ? outcomeTitle(shownOutcome) : undefined}>{[shownRow.detail, shownOutcome ? outcomeLine(shownOutcome) : NO_OUTCOME].join(" · ")}</p>
              </div>
              <!-- Groupées : en petite fenêtre, elles passent ensemble sous le nom au lieu de le recouvrir. -->
              <div class="sheet-acts">
              <Button variant="secondary" size="md" onclick={() => duplicate(shown)}>Dupliquer</Button>
              <Button variant="secondary" size="md" aria-haspopup="menu" aria-expanded={!!compareMenu} disabled={presets.length < 2} onclick={openCompare}>Comparer…</Button>
              <Button variant={shownRow.active ? "secondary" : "primary"} size="md" disabled={shownRow.active} title={shownRow.active ? "Ce préréglage s'applique déjà" : "L'appliquer à tous les fichiers sans préréglage propre"} onclick={() => use(shown)}>{shownRow.active ? "Déjà utilisé" : "Utiliser"}</Button>
              <Button variant="ghost" size="md" class="sheet-more" aria-label="Autres actions" title="Autres actions" aria-haspopup="menu" aria-expanded={!!more} onclick={openMore}>
                <Ellipsis class="ico" aria-hidden="true" />
              </Button>
              </div>
            </div>
          {/if}
        {/snippet}
        {#snippet recapFoot()}
          {#if shownRow}
            <span class="sheet-origin">{shownRow.origin === "custom" ? "Préréglage personnel." : shownRow.modified ? "Modifié par rapport à la version d'origine." : "Identique à la version d'origine."}{shownRow.isDefault ? " Repris après une réinitialisation." : ""}</span>
            {#if shownRow.modified}<Button variant="ghost" onclick={() => void restoreOne(shownRow.preset)}>Rétablir l'origine…</Button>{/if}
          {/if}
        {/snippet}
      </PresetsTab>
    {:else}
      <p class="lib-empty" role="status">Aucun préréglage</p>
    {/if}
  </ServicePanel>
  </ServiceGrid>
</ServicePage>

{#if more && shownRow}
  <Menu x={more.x} y={more.y} anchor="element" alignEnd label="Autres actions" onclose={() => (more = null)}>
    <MenuItem onclick={() => exportShown(shownRow.preset)}>Exporter…</MenuItem>
    <MenuItem onclick={() => toggleDefault(shownRow)}>{shownRow.isDefault ? "Ne plus reprendre après réinitialisation" : "Reprendre après réinitialisation"}</MenuItem>
    <MenuSeparator />
    <MenuItem onclick={() => remove(shownRow)}>{shownRow.origin === "builtin" ? "Masquer" : "Supprimer"}</MenuItem>
    <MenuItem onclick={() => void resetBuiltins()}>Réinitialiser les préréglages intégrés…</MenuItem>
  </Menu>
{/if}

{#if compareMenu && shown}
  <Menu x={compareMenu.x} y={compareMenu.y} anchor="element" alignEnd label="Comparer avec" onclose={() => (compareMenu = null)}>
    {#each presets.filter((p) => p.id !== shown.id) as p (p.id)}
      <MenuItem onclick={() => { compareMenu = null; compareId = p.id; sheet?.recap(); }}>{p.label}</MenuItem>
    {/each}
  </Menu>
{/if}

{#if libMore}
  <Menu x={libMore.x} y={libMore.y} anchor="element" alignEnd label="Bibliothèque" onclose={() => (libMore = null)}>
    <MenuItem disabled={!shown} onclick={() => { libMore = null; if (shown) exportShown(shown); }}>Exporter{shown ? ` « ${shown.label} »` : ""}…</MenuItem>
    <MenuSeparator />
    <MenuItem onclick={() => { libMore = null; void resetBuiltins(); }}>Réinitialiser les préréglages intégrés…</MenuItem>
  </Menu>
{/if}

{#if ctx}
  {@const r = ctx.row}
  <Menu x={ctx.x} y={ctx.y} label="Préréglage {r.preset.label}" class="ctx-menu" onclose={() => (ctx = null)}>
    <div class="ctx-filename"><span class="truncate" title={r.preset.label}>{r.preset.label}</span></div>
    <div class="ctx-detect-info">{r.detail}</div>
    <MenuSeparator />
    <MenuItem disabled={r.active} note={r.active ? "Déjà utilisé" : undefined} onclick={() => ctxAct((x) => use(x.preset))}>
      <CircleCheck class="ico-sm shrink-0" /> Utiliser
    </MenuItem>
    <MenuItem onclick={() => ctxAct((x) => sheet?.edit(x.preset))}><Pencil class="ico-sm shrink-0" /> Modifier</MenuItem>
    <MenuItem onclick={() => ctxAct((x) => duplicate(x.preset))}><Copy class="ico-sm shrink-0" /> Dupliquer</MenuItem>
    <MenuSeparator />
    <MenuItem onclick={() => ctxAct(toggleDefault)}>
      {#if r.isDefault}<StarOff class="ico-sm shrink-0" /> Ne plus reprendre après réinitialisation{:else}<Star class="ico-sm shrink-0" /> Reprendre après réinitialisation{/if}
    </MenuItem>
    <MenuItem onclick={() => ctxAct((x) => exportShown(x.preset))}><FileDown class="ico-sm shrink-0" /> Exporter…</MenuItem>
    <MenuSeparator />
    <MenuItem danger title="Annulable depuis le message qui suit" onclick={() => ctxAct(remove)}>
      {#if r.origin === "builtin"}<EyeOff class="ico-sm shrink-0" /> Masquer{:else}<Trash2 class="ico-sm shrink-0" /> Supprimer{/if}
    </MenuItem>
  </Menu>
{/if}

<style>
  .lib-list { flex: 1 1 0; min-height: calc(var(--ctl-h-lg) * 8); overflow-y: auto; display: flex; flex-direction: column; gap: var(--sp-1); margin: var(--sp-4) calc(var(--sp-4) * -1) 0; padding: 0 var(--sp-1); }
  .lib-group { margin: var(--sp-4) 0 var(--sp-2); padding: 0 var(--sp-3); font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .lib-list :global(.btn.lib-row) {
    flex: none; display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-5);
    width: 100%; height: auto; min-height: 52px; padding: var(--sp-3); border: 0; text-align: left; font-weight: 400;
  }
  .lib-list :global(.btn.lib-row--on) { position: relative; background-color: var(--pressed-veil); }
  .lib-list :global(.btn.lib-row--on::before) {
    content: ""; position: absolute; left: 0; top: 12px; bottom: 12px; width: 3px; border-radius: 2px; background: var(--color-accent);
  }
  .lib-ico { flex: none; display: grid; place-items: center; width: var(--ctl-h-md); height: var(--ctl-h-md); border-radius: var(--r-ctl); background: var(--color-layer-3); color: var(--color-subtext); }
  .lib-text { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .lib-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Résumé technique : jusqu'à deux lignes, pour rester lisible quand les pastilles « Actif » / « Par défaut » prennent
     la place à droite (une seule ligne le coupait dès le deuxième élément). */
  .lib-tech { overflow: hidden; white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; }
  .lib-name { font-size: var(--fs-body-lg); color: var(--color-text); }
  .lib-tech { font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .lib-pill { flex: none; padding: var(--sp-1) var(--sp-3); border-radius: var(--radius-full); background: var(--color-layer-3); font-size: var(--fs-xs); color: var(--color-subtext); }
  .lib-pill--on { background: var(--color-accent-fill); color: var(--color-on-accent); font-weight: 600; }
  .lib-mod { flex: none; font-size: var(--fs-xs); color: var(--color-warning); }
  .lib-foot { flex: none; display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); padding-top: var(--sp-4); border-top: 1px solid var(--color-border); font-size: var(--fs-xs); color: var(--color-subtext); }
  .lib-empty { margin: var(--sp-6) 0; text-align: center; font-size: var(--fs-sm); color: var(--color-subtext); }

  /* Fiche : la tête (nom, badges, actions), puis les onglets de PresetsTab ; seul l'onglet affiché défile. */
  .sheet-head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); min-height: var(--ctl-h-lg); }
  .sheet-id { flex: 1 1 10rem; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
  .sheet-title { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-display); font-size: var(--fs-subtitle); font-weight: 600; color: var(--color-text); }
  .sheet-sub { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .sheet-origin { font-size: var(--fs-xs); color: var(--color-subtext); }
  .sheet-acts { flex: none; display: flex; align-items: center; gap: var(--sp-3); }
  .sheet-head :global(.btn) { flex: none; gap: var(--sp-2); }
  .sheet-head :global(.btn.sheet-more) { width: var(--ctl-h-md); padding: 0; min-width: 0; }
</style>

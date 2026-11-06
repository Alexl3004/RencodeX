<!--
  PresetsList — vue « liste » compacte de la fenêtre Préréglages (lot 3).
  Deux onglets : « Presets » (presets personnels + intégrés modifiés) et « Comparaison » (A / B côte à côte).
  Le preset sélectionné (encoder.activePresetId) porte une coche ✓ sur sa ligne : pas d'onglet « Actuel ».
  L'éditeur n'est PAS ici : « Modifier » (menu contextuel ou double-clic) appelle `onedit`, que PresetsTab traite.
-->
<script lang="ts">
  import { ask } from "@tauri-apps/plugin-dialog";
  import { ArrowLeftRight, Check, Copy, Download, Pencil, Plus, RotateCcw, Star, Trash2, Upload } from "@lucide/svelte";
  import { Badge, Button, Menu, MenuItem, MenuSeparator, Segmented, TabView } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { exportPreset, importPresetFromFile } from "#lib/actions/presetTransfer.svelte";
  import { WINDOW_TABS } from "#lib/ui/windowTabs";
  import type { EncodePreset } from "#lib/stores/types";
  import { presetIconByKey } from "#lib/stores/encoding/presetIcons";
  import { audioSummary, comparePresets } from "#lib/stores/encoding/presetCompare";
  import {
    buildModRows, formatPresetDate, resolveCompare, type ModRow, type ModsSort,
  } from "#lib/stores/encoding/presetsListModel";

  let { onedit, oncreate }: {
    /** Ouvre l'éditeur classique sur ce preset (géré par PresetsTab). */
    onedit: (p: EncodePreset) => void;
    /** Relance l'assistant de création (lot 2). */
    oncreate: () => void;
  } = $props();

  const TABS = WINDOW_TABS["encoding-presets"];
  const SORTS = [{ id: "name", label: "Nom" }, { id: "date", label: "Date" }] as const;

  let tab = $state("");
  let sort = $state<ModsSort>("name");

  let presets = $derived(encoder.allEncodePresets());
  let rows = $derived(
    buildModRows({ presets, activeId: encoder.activePresetId, defaultId: encoder.defaultPresetId, sort }),
  );

  // ── Menu contextuel ──────────────────────────────────────────────────────
  let menu = $state<{ x: number; y: number; row: ModRow } | null>(null);

  function openMenu(e: MouseEvent, row: ModRow) {
    e.preventDefault();
    menu = { x: e.clientX, y: e.clientY, row };
  }
  /** Touche « Menu » / Maj+F10 : le menu s'ancre sur la ligne. */
  function onRowKey(e: KeyboardEvent, row: ModRow) {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(row); }
    else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
      e.preventDefault();
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      menu = { x: r.left + 24, y: r.bottom, row };
    }
  }

  // ── Actions ──────────────────────────────────────────────────────────────
  function select(row: ModRow) { encoder.applyPreset(row.preset.id); }

  function edit(row: ModRow) { menu = null; onedit(row.preset); }

  function duplicate(row: ModRow) {
    menu = null;
    encoder.duplicateEncodePreset(row.preset.id);
  }

  /** « Exporter… » : dialogue natif sans fenêtre ; le menu se ferme (le dialogue prend le focus), le retour va au journal. */
  function exportRow(row: ModRow) {
    menu = null;
    void exportPreset(row.preset.id);
  }

  function toggleDefault(row: ModRow) {
    menu = null;
    if (row.isDefault) encoder.resetDefaultPreset();
    else encoder.setDefaultPreset(row.preset.id);
  }

  async function remove(row: ModRow) {
    menu = null;
    const builtin = row.origin === "builtin";
    const ok = await ask(
      builtin
        ? `« ${row.preset.label} » sera masqué. Vous pourrez le retrouver avec « Réinitialiser les presets intégrés ».`
        : `« ${row.preset.label} » sera supprimé définitivement.`,
      { title: "Supprimer ce preset ?", kind: "warning", okLabel: "Supprimer", cancelLabel: "Annuler" },
    );
    if (ok) encoder.deleteEncodePreset(row.preset.id);
  }

  async function resetBuiltins() {
    const ok = await ask(
      "Les presets intégrés modifiés ou masqués reviennent à leur version d'origine. Vos presets personnels ne changent pas.",
      { title: "Réinitialiser les presets intégrés ?", kind: "warning", okLabel: "Réinitialiser", cancelLabel: "Annuler" },
    );
    if (ok) encoder.restoreBuiltinPresets();
  }

  // ── Comparaison ──────────────────────────────────────────────────────────
  let pickA = $state<string | null>(null);
  let pickB = $state<string | null>(null);
  let sel = $derived(resolveCompare(presets, pickA, pickB, encoder.activePresetId));
  let presetA = $derived(presets.find((p) => p.id === sel.a) ?? null);
  let presetB = $derived(presets.find((p) => p.id === sel.b) ?? null);
  let cmpRows = $derived(presetA && presetB ? comparePresets(presetA, presetB) : []);
  let cmpDiffs = $derived(cmpRows.filter((r) => r.diff).length);

  function swap() { [pickA, pickB] = [sel.b, sel.a]; }

  // ── Affichage ────────────────────────────────────────────────────────────
  const isCopy = (p: EncodePreset) => p.videoMode === "copy";
  const NONE = "—";

  let tabs = $derived([
    { ...TABS[0], content: tabMods },
    { ...TABS[1], content: tabCompare },
  ]);
</script>

{#snippet tabMods()}
  <div class="bar">
    <span class="bar-label" id="pl-sort-label">Trier par</span>
    <Segmented options={SORTS} value={sort} onchange={(s) => (sort = s)} label="Tri des presets modifiés" compact />
    <span class="spacer"></span>
    <span class="count">{rows.length} preset{rows.length > 1 ? "s" : ""}</span>
  </div>

  {#if rows.length === 0}
    <p class="empty" role="status">Aucun preset modifié</p>
  {:else}
    <div class="table-wrap">
      <table class="pl-table">
        <caption class="sr-only">Presets : presets personnels et intégrés modifiés. Entrée : sélectionner. Touche Menu : actions.</caption>
        <thead>
          <tr>
            <th scope="col" class="c-mark"><span class="sr-only">Sélectionné</span></th>
            <th scope="col">Nom</th>
            <th scope="col" class="c-icon">Icône</th>
            <th scope="col" class="c-num">CRF</th>
            <th scope="col">NVENC</th>
            <th scope="col">Mode vidéo</th>
            <th scope="col">Audio</th>
            <th scope="col" class="c-diff" title="Nombre de réglages qui diffèrent du preset par défaut (détail au survol du nombre)">Écarts</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as row (row.preset.id)}
            {@const p = row.preset}
            {@const Ico = presetIconByKey(p.icon)?.component}
            <tr
              class:row-active={row.active}
              tabindex="0"
              aria-current={row.active ? "true" : undefined}
              title={`Modifié le ${formatPresetDate(row.date)}`}
              onclick={() => select(row)}
              ondblclick={() => edit(row)}
              oncontextmenu={(e) => openMenu(e, row)}
              onkeydown={(e) => onRowKey(e, row)}
            >
              <td class="c-mark">
                {#if row.active}<Check size={13} aria-hidden="true" /><span class="sr-only">Preset sélectionné</span>{/if}
              </td>
              <td>
                <div class="c-name">
                  <span class="name">{p.label}</span>
                  {#if row.isDefault}<Badge tone="on"><Star size={9} /> Défaut</Badge>{/if}
                  {#if row.origin === "builtin"}<Badge tone="muted">intégré</Badge>{/if}
                </div>
              </td>
              <td class="c-icon">{#if Ico}<Ico size={14} aria-label={presetIconByKey(p.icon)?.label} />{:else}{NONE}{/if}</td>
              <td class="c-num">{isCopy(p) ? NONE : p.crf}</td>
              <td>{isCopy(p) ? NONE : p.preset.toUpperCase()}</td>
              <td>{isCopy(p) ? "Copie" : p.videoCodec === "h264" ? "H.264" : "H.265"}</td>
              <td>{audioSummary(p.audioCodecRules, p.audioBitrate).replace(/^Audio /, "")}</td>
              <td class="c-diff">
                {#if row.diffs.length > 0}
                  <Badge tone="warn" title={`Diffère du preset par défaut : ${row.diffs.join(", ")}`}>{row.diffs.length}</Badge>
                {:else}<span class="muted">{NONE}</span>{/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
{/snippet}

{#snippet tabCompare()}
  {#if presets.length < 2}
    <p class="empty" role="status">Il faut au moins deux presets pour comparer.</p>
  {:else}
    <div class="pick">
      <!-- style-allow : ComboBox pas encore créé (même choix que PresetCompare) --><select class="ctl-input pick-sel" aria-label="Preset A" value={sel.a} onchange={(e) => (pickA = e.currentTarget.value)}>
        {#each presets as p (p.id)}<option value={p.id} disabled={p.id === sel.b}>{p.label}</option>{/each}
      </select>
      <Button variant="ghost" size="sm" aria-label="Inverser A et B" title="Inverser" onclick={swap}><ArrowLeftRight size={13} /></Button>
      <!-- style-allow : ComboBox pas encore créé (même choix que PresetCompare) --><select class="ctl-input pick-sel" aria-label="Preset B" value={sel.b} onchange={(e) => (pickB = e.currentTarget.value)}>
        {#each presets as p (p.id)}<option value={p.id} disabled={p.id === sel.a}>{p.label}</option>{/each}
      </select>
    </div>
    <p class="count" role="status">{cmpDiffs === 0 ? "Aucune différence" : `${cmpDiffs} différence${cmpDiffs > 1 ? "s" : ""}`}</p>
    <div class="table-wrap">
      <table class="pl-table cmp">
        <caption class="sr-only">Comparaison des presets A et B, un réglage par ligne.</caption>
        <thead>
          <tr><th scope="col">Réglage</th><th scope="col">{presetA?.label}</th><th scope="col">{presetB?.label}</th><th scope="col" class="c-mark"><span class="sr-only">Différence</span></th></tr>
        </thead>
        <tbody>
          {#each cmpRows as r (r.id)}
            <tr class:cmp-diff={r.diff}>
              <th scope="row">{r.label}</th>
              <td>{r.a}</td>
              <td>{r.b}</td>
              <td class="c-mark">{#if r.diff}<span aria-hidden="true" title="Différent">≠</span><span class="sr-only">différent</span>{/if}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
{/snippet}

<TabView label="Sections des préréglages" {tabs} bind:active={tab} />

<div class="actions">
  <Button variant="primary" onclick={oncreate}><Plus size={13} /> Créer un preset…</Button>
  <Button variant="secondary" onclick={() => void importPresetFromFile()}><Download size={12} /> Importer un preset…</Button>
  {#if encoder.builtinsCustomized}
    <Button variant="secondary" onclick={resetBuiltins}><RotateCcw size={12} /> Réinitialiser les presets intégrés</Button>
  {/if}
</div>

{#if menu}
  {@const row = menu.row}
  <Menu x={menu.x} y={menu.y} label={`Actions pour ${row.preset.label}`} onclose={() => (menu = null)}>
    <MenuItem onclick={() => edit(row)}><Pencil size={13} /> Modifier</MenuItem>
    <MenuItem onclick={() => duplicate(row)}><Copy size={13} /> Dupliquer</MenuItem>
    <MenuItem onclick={() => exportRow(row)}><Upload size={13} /> Exporter…</MenuItem>
    <MenuItem onclick={() => toggleDefault(row)}><Star size={13} /> {row.isDefault ? "Retirer le preset par défaut" : "Définir par défaut"}</MenuItem>
    <MenuSeparator />
    <MenuItem danger onclick={() => remove(row)}><Trash2 size={13} /> Supprimer</MenuItem>
  </Menu>
{/if}

<style>
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .bar { display: flex; align-items: center; gap: 8px; }
  .bar-label, .count { font-size: var(--fs-xs); color: var(--color-subtext); }
  .spacer { flex: 1; }
  .muted { color: var(--color-subtext2); }

  .empty {
    margin: 0; padding: 22px 12px; text-align: center; font-size: var(--fs-sm); color: var(--color-subtext);
    border: 1px dashed var(--color-border2); border-radius: var(--r-card);
  }

  /* Zone qui défile : le tableau ne fait pas grandir la fenêtre (--win-rows-max : WindowBody dense). */
  .table-wrap { max-height: var(--win-rows-max, 300px); overflow: auto; border: 1px solid var(--color-border); border-radius: var(--r-card); }
  .pl-table { width: 100%; border-collapse: collapse; font-size: var(--fs-xs); }
  .pl-table th, .pl-table td { padding: 4px 8px; text-align: left; white-space: nowrap; border-top: 1px solid var(--color-border); }
  .pl-table thead th {
    position: sticky; top: 0; z-index: 1; border-top: none; background: var(--color-layer-2);
    color: var(--color-subtext); font-weight: 600;
  }
  .pl-table tbody tr { color: var(--color-subtext); }
  .pl-table tbody tr:first-child td, .pl-table tbody tr:first-child th { border-top: none; }
  .pl-table:not(.cmp) tbody tr { cursor: default; }
  .pl-table:not(.cmp) tbody tr:hover { background: var(--color-muted); }
  .pl-table tbody tr:focus-visible { outline: 2px solid var(--color-accent); outline-offset: -2px; }
  .row-active { color: var(--color-text); background: var(--color-muted); }
  .row-active .name { font-weight: 600; }
  .c-mark { width: 22px; padding-right: 0; color: var(--color-accent); }
  .c-icon { width: 44px; }
  .c-num { text-align: right; font-variant-numeric: tabular-nums; }
  .c-diff { text-align: center; }
  /* Le flex est sur un <div> interne : sur le <td> il sortait la cellule du tableau et le filet s'arrêtait sous « Nom ». */
  .c-name { display: flex; align-items: center; gap: 4px; max-width: 220px; }
  .name { overflow: hidden; text-overflow: ellipsis; color: var(--color-text); }

  /* Comparaison : valeurs qui diffèrent en gras. */
  .cmp td, .cmp tbody th { white-space: normal; overflow-wrap: anywhere; vertical-align: top; }
  .cmp tbody th { width: 24%; color: var(--color-subtext); font-weight: 500; }
  .cmp-diff td { color: var(--color-text); font-weight: 700; background: var(--color-muted); }
  .cmp-diff th { color: var(--color-text); }

  .pick { display: flex; align-items: center; gap: 8px; }
  .pick-sel { flex: 1 1 0; min-width: 0; color-scheme: dark; text-overflow: ellipsis; }

  .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
</style>

<!--
  PistesHeader — en-tête de l'onglet Pistes pour PLUSIEURS fichiers (un seul fichier : PistesTab et TracksMenu).
  Résumé « N fichiers · … » · mode Source / Sortie / Différences · fichier affiché · Tout déplier / replier · Filtrer.
  Sous 340 px de large : boutons en icônes seules (l'infobulle reprend le libellé).
  Composant de présentation : aucun accès aux stores, tout arrive par les props.
-->
<script lang="ts">
  import { SlidersHorizontal } from "@lucide/svelte";
  import { Badge, Button, FoldAllButton, Menu, Segmented, Select } from "#components/base";
  import type { PisteCardMode } from "#lib/inspector/pisteCardModel";
  import type { TrackFilter } from "#lib/inspector/tracksFilters";
  import TrackFilterItems from "./TrackFilterItems.svelte";

  type Props = {
    mode: PisteCardMode;
    onModeChange: (mode: PisteCardMode) => void;
    trackCount: number;
    langCount: number;
    warningCount: number;
    onExpandAll: () => void;
    onCollapseAll: () => void;
    /** Au moins un groupe de fichiers est déplié (la bascule replie alors tout). */
    anyOpen: boolean;
    filter: TrackFilter;
    onFilterChange: (filter: TrackFilter) => void;
    /** Codes de langue présents dans les fichiers (« und » compris) : choix du filtre Langue. */
    languages: readonly string[];
    /** Fichier affiché (`null` = tous) et choix proposés (un par fichier cible). */
    fileFilter: string | null;
    fileFilterOptions: readonly { value: string; label: string }[];
    onFileFilterChange: (value: string | null) => void;
  };

  let {
    mode, onModeChange, trackCount, langCount, warningCount, onExpandAll, onCollapseAll, anyOpen,
    filter, onFilterChange, languages, fileFilter, fileFilterOptions, onFileFilterChange,
  }: Props = $props();

  const MODES = [
    { id: "before", label: "Source" },
    { id: "after", label: "Sortie" },
    { id: "diff", label: "Différences" },
  ] as const;

  let width = $state(0);
  const compact = $derived(width > 0 && width < 340);

  const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
  // « N fichiers · N pistes · M langues · W avertissements » ; le segment « avertissements » disparaît à zéro.
  const summary = $derived(
    [
      plural(fileFilterOptions.length, "fichier"),
      plural(trackCount, "piste"),
      plural(langCount, "langue"),
      ...(warningCount > 0 ? [plural(warningCount, "avertissement")] : []),
    ].join(" · "),
  );

  // ── Filtre ──
  let menu = $state<{ x: number; y: number } | null>(null);
  const activeCriteria = $derived(
    (filter.kinds?.length ? 1 : 0) + (filter.langs?.length ? 1 : 0) + (filter.warningsOnly ? 1 : 0),
  );

  function openFilter(e: MouseEvent) {
    if (menu) { menu = null; return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu = { x: r.right, y: r.bottom + 2 };
  }

</script>

<header class="header flex flex-col gap-2" bind:clientWidth={width}>
  <p class="phead"><span class={["phead-a", warningCount > 0 && "phead-a--warn"]}>{summary}</span></p>

  <!-- Mode d'affichage à gauche, actions à droite ; les actions passent dessous si la place manque. -->
  <div class="pbar">
    <Segmented options={MODES} value={mode} onchange={onModeChange} label="Affichage des pistes" compact />

    <div class="pacts">
      {#if fileFilterOptions.length > 1}
        <Select
          size="sm"
          class="min-w-0 max-w-32"
          aria-label="Fichier affiché"
          title={fileFilterOptions.find((o) => o.value === fileFilter)?.label ?? "Tous les fichiers"}
          value={fileFilter ?? ""}
          onchange={(v) => onFileFilterChange(v === "" ? null : v)}
          options={[{ value: "", label: "Tous les fichiers" }, ...fileFilterOptions.map((o) => ({ value: o.value, label: o.label }))]}
        />
      {/if}
      <FoldAllButton {anyOpen} oncollapse={onCollapseAll} onexpand={onExpandAll} showLabel={!compact} />
      <Button
        size="sm"
        variant={activeCriteria > 0 ? "secondary" : "ghost"}
        title="Filtrer les pistes"
        aria-label="Filtrer les pistes"
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        onclick={openFilter}
      >
        {#if compact}<SlidersHorizontal class="ico" aria-hidden="true" />{:else}Filtrer{/if}
        {#if activeCriteria > 0}<Badge tone="on" pill>{activeCriteria}</Badge>{/if}
      </Button>
    </div>
  </div>
</header>

<style>
  .header { padding: 10px var(--sp-6); border-bottom: 1px solid var(--color-border); }
  .pbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-3); min-width: 0; }
  .pacts { display: flex; align-items: center; min-width: 0; margin-right: calc(-1 * var(--sp-3)); }
  .header :global(.btn) { font-weight: 400; }
  .phead { display: flex; align-items: baseline; gap: var(--sp-4); min-width: 0; margin: 0; }
  .phead-a { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .phead-a--warn { color: var(--color-warning); }
</style>

{#if menu}
  <Menu x={menu.x} y={menu.y} alignEnd label="Filtrer les pistes" onclose={() => (menu = null)}>
    <TrackFilterItems {filter} onChange={onFilterChange} {languages} />
  </Menu>
{/if}

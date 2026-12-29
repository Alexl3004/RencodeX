<!--
  TracksMenu — bouton « ••• » de l'onglet Pistes et son menu : caler une piste, recopier les corrections sur
  les fichiers semblables, changer d'affichage (fichier final, fichier source, différences), filtrer. Tout ce qui ne sert pas à
  lire la liste est ici. Plusieurs fichiers : ni calage ni recopie (`onSync` / `onSame` absents), mais la recherche de sous-titres pour tous. Composant de présentation : aucun accès aux stores.
-->
<script lang="ts">
  import { Ellipsis } from "@lucide/svelte";
  import { Button, Menu, MenuItem, MenuSeparator } from "#components/base";
  import type { PisteCardMode } from "#lib/inspector/pisteCardModel";
  import type { TrackFilter } from "#lib/inspector/tracksFilters";
  import TrackFilterItems from "./TrackFilterItems.svelte";

  let { mode, onModeChange, filter, onFilterChange, languages, syncItems = [], syncDisabledTitle = null, onSync, sameAvailable = false, sameTitle, onSame, onSearch, searchLabel }: {
    mode: PisteCardMode;
    onModeChange: (mode: PisteCardMode) => void;
    filter: TrackFilter;
    onFilterChange: (filter: TrackFilter) => void;
    languages: readonly string[];
    /** Pistes à caler (libellé, décalage en cours déjà formaté). */
    syncItems?: readonly { key: string; label: string; value?: string }[];
    /** Raison pour laquelle le calage est indisponible (`null` = possible). */
    syncDisabledTitle?: string | null;
    onSync?: (key: string) => void;
    sameAvailable?: boolean;
    sameTitle?: string;
    /** Ouvre l'aperçu des fichiers semblables à ce point. */
    onSame?: (anchor: { x: number; y: number }) => void;
    /** Chercher des sous-titres pour toute la sélection. */
    onSearch?: () => void;
    searchLabel?: string;
  } = $props();

  const MODES: { id: PisteCardMode; label: string }[] = [
    { id: "after", label: "Fichier final" },
    { id: "before", label: "Fichier source" },
    { id: "diff", label: "Différences avec la source" },
  ];

  let menu = $state<{ x: number; y: number } | null>(null);
  let sub = $state<string | null>(null);
  const criteria = $derived((filter.kinds?.length ?? 0) + (filter.langs?.length ?? 0) + (filter.warningsOnly ? 1 : 0));

  function toggle(e: MouseEvent) {
    if (menu) { close(); return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu = { x: r.right, y: r.bottom + 2 };
  }
  function close() {
    menu = null;
    sub = null;
  }
  function act(fn: () => void) {
    close();
    fn();
  }
  function same() {
    const at = menu;
    close();
    if (at) onSame?.(at);
  }
</script>

<Button variant="ghost" size="sm" aria-label="Autres actions sur les pistes" title={onSync ? "Caler, recopier, comparer, filtrer" : "Comparer, filtrer"} aria-haspopup="menu" aria-expanded={menu !== null} onclick={toggle}>
  <Ellipsis class="ico" aria-hidden="true" />
</Button>

{#if menu}
  <Menu x={menu.x} y={menu.y} alignEnd label="Autres actions sur les pistes" bind:sub flyLabel={sub === "sync" ? "Caler une piste" : "Filtrer"} onclose={close}>
    {#if onSearch}
      <MenuItem reserve="check" onclick={() => act(onSearch)}>{searchLabel}</MenuItem>
      <MenuSeparator />
    {/if}
    {#if onSync}
    <MenuItem reserve="check" sub="sync" expanded={sub === "sync"} disabled={!!syncDisabledTitle} title={syncDisabledTitle ?? "Régler le décalage d'une piste sur la vidéo"} onclick={() => (sub = "sync")}>Caler une piste</MenuItem>
    <MenuItem reserve="check" disabled={!sameAvailable} title={sameTitle} onclick={same}>Appliquer aux fichiers semblables…</MenuItem>
    <MenuSeparator />
    {/if}
    {#each MODES as m (m.id)}
      <MenuItem checked={mode === m.id} onclick={() => act(() => onModeChange(m.id))}>{m.label}</MenuItem>
    {/each}
    <MenuSeparator />
    <MenuItem reserve="check" sub="filter" expanded={sub === "filter"} value={criteria ? String(criteria) : undefined} onclick={() => (sub = "filter")}>Filtrer</MenuItem>
    {#snippet fly()}
      {#if sub === "sync"}
        {#each syncItems as it (it.key)}
          <MenuItem value={it.value} title={it.label} onclick={() => act(() => onSync?.(it.key))}>{it.label}</MenuItem>
        {/each}
      {:else}
        <TrackFilterItems {filter} onChange={onFilterChange} {languages} />
      {/if}
    {/snippet}
  </Menu>
{/if}

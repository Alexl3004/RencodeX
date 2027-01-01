<!--
  QueueChips — filtres actifs de la file, retirables un par un, au-dessus de la liste (FileTable) : codec, résolution,
  préréglage et, colonne des œuvres masquée, l'œuvre affichée seule. L'état filtré est déjà dit par les onglets (QueueBar).
-->
<script lang="ts">
  import { X } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { FACET_ALL, PRESET_GLOBAL } from "#lib/fileTable/sortFilter";
  import { codecLabel, resolutionLabel, type QueueFilters } from "#lib/fileTable/queueFilters.svelte";
  import { tableView } from "#lib/fileTable/tableView.store.svelte";
  import { queueViews } from "#lib/stores/app/queueViews.svelte";

  let { filters, presetOptionLabel, workTitle, shown, total }: {
    filters: QueueFilters;
    presetOptionLabel: (id: string) => string;
    /** Titre de l'œuvre affichée seule. */
    workTitle: string | null;
    shown: number;
    total: number;
  } = $props();

  const chips = $derived([
    ...(workTitle && !queueViews.shown ? [{ id: "work", label: workTitle, clear: () => (tableView.work = null) }] : []),
    ...(filters.codec !== FACET_ALL ? [{ id: "codec", label: codecLabel(filters.codec), clear: () => (filters.codec = FACET_ALL) }] : []),
    ...(filters.resolution !== FACET_ALL ? [{ id: "res", label: resolutionLabel(filters.resolution), clear: () => (filters.resolution = FACET_ALL) }] : []),
    ...(filters.preset !== FACET_ALL
      ? [{ id: "preset", label: filters.preset === PRESET_GLOBAL ? "Réglages globaux" : presetOptionLabel(filters.preset), clear: () => (filters.preset = FACET_ALL) }]
      : []),
  ]);
</script>

{#if chips.length > 0 || filters.text}
  <div class="chips" role="group" aria-label="Filtres actifs">
    {#each chips as c (c.id)}
      <Button variant="secondary" size="sm" class="chip" title="Retirer le filtre" aria-label="Retirer le filtre {c.label}" onclick={c.clear}>
        <span class="chip-label">{c.label}</span><X class="ico-sm" aria-hidden="true" />
      </Button>
    {/each}
    <span class="chips-n">{shown} sur {total} fichier{total > 1 ? "s" : ""}</span>
  </div>
{/if}

<style>
  .chips { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); padding-top: var(--sp-4); }
  .chips :global(.btn.chip) { max-width: 260px; gap: var(--sp-3); font-weight: 400; }
  .chip-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .chips-n { font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
</style>

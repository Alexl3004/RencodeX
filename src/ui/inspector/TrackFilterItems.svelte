<!--
  TrackFilterItems — entrées de menu du filtre des pistes (type, langue, avertissements, réinitialiser). À placer dans un
  <Menu> ou dans son sous-menu ; partagé par l'en-tête multi-fichiers (PistesHeader) et le menu d'un fichier (TracksMenu).
-->
<script lang="ts">
  import { MenuItem, MenuSeparator } from "#components/base";
  import { langName } from "#lib/stores/naming";
  import type { TrackKind } from "#lib/stores/encoding/trackEdits";
  import { emptyFilter, type TrackFilter } from "#lib/inspector/tracksFilters";

  let { filter, onChange, languages }: {
    filter: TrackFilter;
    onChange: (filter: TrackFilter) => void;
    /** Codes de langue présents (« und » compris). */
    languages: readonly string[];
  } = $props();

  const active = $derived(!!filter.kinds?.length || !!filter.langs?.length || !!filter.warningsOnly);

  const toggled = <T,>(list: readonly T[] | undefined, v: T): T[] | undefined => {
    const cur = list ?? [];
    const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
    return next.length > 0 ? next : undefined;
  };

  const KINDS: { id: TrackKind; label: string }[] = [
    { id: "audio", label: "Audio" },
    { id: "subtitle", label: "Sous-titres" },
  ];
</script>

{#each KINDS as k (k.id)}
  <MenuItem checkbox checked={filter.kinds?.includes(k.id) ?? false} title="La vidéo est masquée dès qu'un type est coché"
    onclick={() => onChange({ ...filter, kinds: toggled(filter.kinds, k.id) })}>{k.label}</MenuItem>
{/each}
{#if languages.length > 0}
  <MenuSeparator />
  {#each languages as l (l)}
    <MenuItem checkbox checked={filter.langs?.includes(l) ?? false} onclick={() => onChange({ ...filter, langs: toggled(filter.langs, l) })}>{langName(l)}</MenuItem>
  {/each}
{/if}
<MenuSeparator />
<MenuItem checkbox checked={filter.warningsOnly === true} onclick={() => onChange({ ...filter, warningsOnly: filter.warningsOnly ? undefined : true })}>Avertissements seulement</MenuItem>
{#if active}
  <MenuSeparator />
  <MenuItem reserve="check" onclick={() => onChange(emptyFilter())}>Tout afficher</MenuItem>
{/if}

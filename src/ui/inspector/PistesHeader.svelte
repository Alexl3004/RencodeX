<!--
  PistesHeader — en-tête de l'onglet Pistes (lot B2b-3a, mono).
  Résumé · mode Avant / Après / Diff · Tout déplier / replier · Filtrer · « Appliquer aux fichiers de
  même structure ». Sous 340 px de large : boutons en icônes seules (l'infobulle reprend le libellé).
  Composant de présentation : aucun accès aux stores, tout arrive par les props.
  Écart avec la spec (additions) : `languages` (langues proposées par le filtre), `sameStructureTitle`
  (raison de l'état désactivé) ; `onApplySameStructure` reçoit le point d'ancrage de l'aperçu.
-->
<script lang="ts">
  import { Check, ChevronsDownUp, ChevronsUpDown, CopyCheck, ListFilter } from "@lucide/svelte";
  import { Badge, Button, Menu, MenuItem, MenuSeparator, Segmented } from "$components/base";
  import { langName } from "$lib/stores/naming";
  import type { PisteCardMode } from "$lib/inspector/pisteCardModel";
  import { emptyFilter, type TrackFilter } from "$lib/inspector/tracksFilters";
  import type { TrackKind } from "$lib/stores/encoding/trackEdits";

  type Props = {
    mode: PisteCardMode;
    onModeChange: (mode: PisteCardMode) => void;
    trackCount: number;
    langCount: number;
    warningCount: number;
    onExpandAll: () => void;
    onCollapseAll: () => void;
    filter: TrackFilter;
    onFilterChange: (filter: TrackFilter) => void;
    /** Codes de langue présents dans le fichier (« und » compris) : choix du filtre Langue. */
    languages: readonly string[];
    mono: boolean;
    sameStructureAvailable: boolean;
    sameStructureTitle?: string;
    onApplySameStructure: (anchor: { x: number; y: number }) => void;
  };

  let {
    mode, onModeChange, trackCount, langCount, warningCount, onExpandAll, onCollapseAll,
    filter, onFilterChange, languages, mono, sameStructureAvailable, sameStructureTitle, onApplySameStructure,
  }: Props = $props();

  const MODES = [
    { id: "before", label: "Avant" },
    { id: "after", label: "Après" },
    { id: "diff", label: "Diff" },
  ] as const;

  let width = $state(0);
  const compact = $derived(width > 0 && width < 340);

  const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
  const summary = $derived(
    [plural(trackCount, "piste"), plural(langCount, "langue"), ...(warningCount > 0 ? [plural(warningCount, "avertissement")] : [])].join(" · "),
  );

  // ── Filtre ──
  let menu = $state<{ x: number; y: number } | null>(null);
  const activeCriteria = $derived(
    (filter.kinds?.length ? 1 : 0) + (filter.langs?.length ? 1 : 0) + (filter.warningsOnly ? 1 : 0),
  );

  function openFilter(e: MouseEvent) {
    if (menu) { menu = null; return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu = { x: r.left, y: r.bottom + 2 };
  }

  const toggled = <T,>(list: readonly T[] | undefined, v: T): T[] | undefined => {
    const cur = list ?? [];
    const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
    return next.length > 0 ? next : undefined;
  };
  const toggleKind = (k: TrackKind) => onFilterChange({ ...filter, kinds: toggled(filter.kinds, k) });
  const toggleLang = (l: string) => onFilterChange({ ...filter, langs: toggled(filter.langs, l) });
  const toggleWarnings = () => onFilterChange({ ...filter, warningsOnly: filter.warningsOnly ? undefined : true });

  const KINDS: { id: TrackKind; label: string }[] = [
    { id: "audio", label: "Audio" },
    { id: "subtitle", label: "Sous-titres" },
  ];

  function applySame(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    onApplySameStructure({ x: r.left, y: r.bottom + 2 });
  }
</script>

<header class="flex flex-col gap-2" bind:clientWidth={width}>
  <p class="m-0 text-meta text-subtext">{summary}</p>

  <div class="flex flex-wrap items-center gap-2">
    <Segmented options={MODES} value={mode} onchange={onModeChange} label="Affichage des pistes" />

    <div class="ml-auto flex items-center gap-1">
      <Button size="sm" variant="ghost" title="Tout déplier" aria-label="Tout déplier" onclick={onExpandAll}>
        <ChevronsUpDown size={14} aria-hidden="true" />{#if !compact}Tout déplier{/if}
      </Button>
      <Button size="sm" variant="ghost" title="Tout replier" aria-label="Tout replier" onclick={onCollapseAll}>
        <ChevronsDownUp size={14} aria-hidden="true" />{#if !compact}Tout replier{/if}
      </Button>
      <Button
        size="sm"
        variant={activeCriteria > 0 ? "secondary" : "ghost"}
        title="Filtrer les pistes"
        aria-label="Filtrer les pistes"
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        onclick={openFilter}
      >
        <ListFilter size={14} aria-hidden="true" />{#if !compact}Filtrer{/if}
        {#if activeCriteria > 0}<Badge tone="on" pill>{activeCriteria}</Badge>{/if}
      </Button>
    </div>
  </div>

  {#if mono}
    <Button
      size="sm"
      variant="secondary"
      class="self-start"
      disabled={!sameStructureAvailable}
      title={sameStructureTitle ?? "Appliquer ces corrections aux fichiers de même structure"}
      aria-label="Appliquer aux fichiers de même structure"
      onclick={applySame}
    >
      <CopyCheck size={14} aria-hidden="true" />{#if !compact}Appliquer aux fichiers de même structure{/if}
    </Button>
  {/if}
</header>

{#if menu}
  <Menu x={menu.x} y={menu.y} label="Filtrer les pistes" onclose={() => (menu = null)}>
    {#each KINDS as k (k.id)}
      {@const on = filter.kinds?.includes(k.id) ?? false}
      <MenuItem aria-checked={on} onclick={() => toggleKind(k.id)}>
        {#if on}<Check size={12} aria-hidden="true" />{:else}<span class="w-3"></span>{/if}
        {k.label}
      </MenuItem>
    {/each}
    <MenuItem disabled title="La vidéo est masquée dès qu'un type est coché">
      <span class="w-3"></span><span class="text-subtext">Vidéo : masquée si un type est coché</span>
    </MenuItem>

    {#if languages.length > 0}
      <MenuSeparator />
      {#each languages as l (l)}
        {@const on = filter.langs?.includes(l) ?? false}
        <MenuItem aria-checked={on} onclick={() => toggleLang(l)}>
          {#if on}<Check size={12} aria-hidden="true" />{:else}<span class="w-3"></span>{/if}
          {langName(l)} ({l})
        </MenuItem>
      {/each}
    {/if}

    <MenuSeparator />
    <MenuItem aria-checked={filter.warningsOnly === true} onclick={toggleWarnings}>
      {#if filter.warningsOnly}<Check size={12} aria-hidden="true" />{:else}<span class="w-3"></span>{/if}
      Avertissements seulement
    </MenuItem>

    {#if activeCriteria > 0}
      <MenuSeparator />
      <MenuItem onclick={() => onFilterChange(emptyFilter())}>Réinitialiser le filtre</MenuItem>
    {/if}
  </Menu>
{/if}

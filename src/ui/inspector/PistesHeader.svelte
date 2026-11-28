<!--
  PistesHeader — en-tête de l'onglet Pistes (lot B2b-3a, mono).
  Résumé · mode Source / Sortie / Différences · Tout déplier / replier · Filtrer · « Appliquer aux fichiers de
  même structure » (icône seule, dans la même barre que Filtrer : une bande de moins avant la 1ʳᵉ piste).
  Sous 340 px de large : boutons en icônes seules (l'infobulle reprend le libellé).
  Multi (`mono` = false) : résumé « N fichiers · … », select « Tous les fichiers / fichier X » à
  gauche de Filtrer, « même structure » désactivé (jamais masqué).
  Composant de présentation : aucun accès aux stores, tout arrive par les props.
  Écart avec la spec (additions) : `languages` (langues proposées par le filtre), `sameStructureTitle`
  (raison de l'état désactivé) ; `onApplySameStructure` reçoit le point d'ancrage de l'aperçu.
  « Synchroniser » (mono, si `onSync` est fourni) : menu des pistes audio / sous-titres à caler, décalage en cours à droite ;
  `syncDisabledTitle` = raison de l'état désactivé.
-->
<script lang="ts">
  import { Check, ChevronsDownUp, ChevronsUpDown, Clock, CopyCheck, SlidersHorizontal } from "@lucide/svelte";
  import { Badge, Button, Menu, MenuItem, MenuSeparator, Segmented, Select } from "#components/base";
  import { langName } from "#lib/stores/naming";
  import type { PisteCardMode } from "#lib/inspector/pisteCardModel";
  import { emptyFilter, type TrackFilter } from "#lib/inspector/tracksFilters";
  import type { TrackKind } from "#lib/stores/encoding/trackEdits";

  type Props = {
    mode: PisteCardMode;
    onModeChange: (mode: PisteCardMode) => void;
    trackCount: number;
    langCount: number;
    warningCount: number;
    /** Boutons « Tout déplier / replier » (groupes de fichiers en multi). Absents en mono : les pistes sont à plat. */
    showExpand?: boolean;
    /** Résumé « N pistes · … » (le titre « Pistes » est déjà celui de l'onglet, au-dessus). */
    showSummary?: boolean;
    onExpandAll?: () => void;
    onCollapseAll?: () => void;
    filter: TrackFilter;
    onFilterChange: (filter: TrackFilter) => void;
    /** Codes de langue présents dans le fichier (« und » compris) : choix du filtre Langue. */
    languages: readonly string[];
    mono: boolean;
    sameStructureAvailable: boolean;
    sameStructureTitle?: string;
    /** Multi : fichier affiché (`null` = tous) et choix proposés (un par fichier cible). */
    fileFilter?: string | null;
    fileFilterOptions?: readonly { value: string; label: string }[];
    onFileFilterChange?: (value: string | null) => void;
    onApplySameStructure: (anchor: { x: number; y: number }) => void;
    /** Aperçu fantôme (aucune cible) : boutons visibles mais désactivés. */
    disabled?: boolean;
    /** Pistes à caler (libellé, décalage en cours déjà formaté). */
    syncItems?: readonly { key: string; label: string; value?: string }[];
    syncDisabledTitle?: string | null;
    onSync?: (key: string) => void;
  };

  let {
    mode, onModeChange, trackCount, langCount, warningCount, showExpand = true, showSummary = true, onExpandAll = () => {}, onCollapseAll = () => {},
    filter, onFilterChange, languages, mono, sameStructureAvailable, sameStructureTitle, onApplySameStructure,
    fileFilter = null, fileFilterOptions = [], onFileFilterChange = () => {}, disabled = false,
    syncItems = [], syncDisabledTitle = null, onSync,
  }: Props = $props();

  const MODES = [
    { id: "before", label: "Source" },
    { id: "after", label: "Sortie" },
    { id: "diff", label: "Différences" },
  ] as const;

  let width = $state(0);
  const compact = $derived(width > 0 && width < 340);

  const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
  // Mono : « N pistes · M langues · W avertissements » ; multi : « N fichiers · … » (un fichier par
  // option du filtre). Le segment « avertissements » disparaît à zéro.
  const summary = $derived(
    [
      ...(mono ? [] : [plural(fileFilterOptions.length, "fichier")]),
      plural(trackCount, "piste"),
      plural(langCount, "langue"),
      ...(warningCount > 0 ? [plural(warningCount, "avertissement")] : []),
    ].join(" · "),
  );
  const sameDisabledTitle = "Disponible avec un seul fichier : sélectionnez-en un seul, ou utilisez « Éditer » sur un fichier";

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

  // ── Synchroniser ──
  let syncMenu = $state<{ x: number; y: number } | null>(null);
  function openSync(e: MouseEvent) {
    if (syncMenu) { syncMenu = null; return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    syncMenu = { x: r.right, y: r.bottom + 2 };
  }

  function applySame(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    onApplySameStructure({ x: r.left, y: r.bottom + 2 });
  }
</script>

<header class="header flex flex-col gap-2" bind:clientWidth={width}>
  {#if showSummary}
    <p class="phead"><span class={["phead-a", warningCount > 0 && "phead-a--warn"]}>{summary}</span></p>
  {/if}

  <!-- Mode d'affichage sur toute la largeur, actions dessous alignées à gauche (même lecture que le reste du panneau). -->
  <div class="flex flex-col gap-2">
    <div class="pmodes"><Segmented options={MODES} value={mode} onchange={onModeChange} label="Affichage des pistes" fill /></div>

    <div class="flex min-w-0 items-center gap-1">
      {#if !mono && fileFilterOptions.length > 1}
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
      {#if showExpand}
        <Button size="sm" variant="ghost" title="Tout déplier" aria-label="Tout déplier" onclick={onExpandAll}>
          <ChevronsUpDown class="ico" aria-hidden="true" />{#if !compact}Tout déplier{/if}
        </Button>
        <Button size="sm" variant="ghost" title="Tout replier" aria-label="Tout replier" onclick={onCollapseAll}>
          <ChevronsDownUp class="ico" aria-hidden="true" />{#if !compact}Tout replier{/if}
        </Button>
      {/if}
      {#if onSync}
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled || !!syncDisabledTitle}
          title={syncDisabledTitle ?? "Caler une piste audio ou un sous-titre sur la vidéo"}
          aria-label="Synchroniser une piste"
          aria-haspopup="menu"
          aria-expanded={syncMenu !== null}
          onclick={openSync}
        >
          <Clock class="ico" aria-hidden="true" />{#if !compact}Synchroniser{/if}
        </Button>
      {/if}
      <Button
        size="sm"
        variant={activeCriteria > 0 ? "secondary" : "ghost"}
        {disabled}
        title="Filtrer les pistes"
        aria-label="Filtrer les pistes"
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        onclick={openFilter}
      >
        <SlidersHorizontal class="ico" aria-hidden="true" />{#if !compact}Filtrer{/if}
        {#if activeCriteria > 0}<Badge tone="on" pill>{activeCriteria}</Badge>{/if}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={disabled || !mono || !sameStructureAvailable}
        title={mono ? (sameStructureTitle ?? "Appliquer ces corrections aux fichiers de même structure") : sameDisabledTitle}
        aria-label="Appliquer aux fichiers de même structure"
        onclick={applySame}
      >
        <CopyCheck class="ico" aria-hidden="true" />
      </Button>
    </div>
  </div>
</header>

<style>
  /* Maquette L2-04 : « 5 pistes · 3 langues », mode sur 264 px, puis Synchroniser / Filtrer ; pas de filet (les bandes de
     série suivent directement). */
  .header { padding: var(--sp-6) var(--sp-6) var(--sp-5); }
  .pmodes { max-width: 264px; }
  .header :global(.btn) { font-weight: 400; }
  .phead { display: flex; align-items: baseline; gap: var(--sp-4); min-width: 0; margin: 0; }
  .phead-a { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .phead-a--warn { color: var(--color-warning); }
</style>

{#if menu}
  <Menu x={menu.x} y={menu.y} alignEnd label="Filtrer les pistes" onclose={() => (menu = null)}>
    {#each KINDS as k (k.id)}
      {@const on = filter.kinds?.includes(k.id) ?? false}
      <MenuItem aria-checked={on} onclick={() => toggleKind(k.id)}>
        {#if on}<Check class="ico-sm" aria-hidden="true" />{:else}<span class="w-3"></span>{/if}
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
          {#if on}<Check class="ico-sm" aria-hidden="true" />{:else}<span class="w-3"></span>{/if}
          {langName(l)} ({l})
        </MenuItem>
      {/each}
    {/if}

    <MenuSeparator />
    <MenuItem aria-checked={filter.warningsOnly === true} onclick={toggleWarnings}>
      {#if filter.warningsOnly}<Check class="ico-sm" aria-hidden="true" />{:else}<span class="w-3"></span>{/if}
      Avertissements seulement
    </MenuItem>

    {#if activeCriteria > 0}
      <MenuSeparator />
      <MenuItem onclick={() => onFilterChange(emptyFilter())}>Réinitialiser le filtre</MenuItem>
    {/if}
  </Menu>
{/if}

{#if syncMenu && onSync}
  <Menu x={syncMenu.x} y={syncMenu.y} alignEnd label="Synchroniser une piste" onclose={() => (syncMenu = null)}>
    {#each syncItems as it (it.key)}
      <MenuItem value={it.value} title={it.label} onclick={() => { syncMenu = null; onSync(it.key); }}>{it.label}</MenuItem>
    {/each}
  </Menu>
{/if}

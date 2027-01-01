<!--
  GroupHeader — tête du panneau d'un groupe de la file (FileTable) : affiche de l'œuvre (WorkPoster), titre et méta, taille
  aujourd'hui → après encodage, préréglage commun (ouvre le menu de préréglage de l'œuvre), « afficher seule » et repli.
  Collante dans la liste fenêtrée (`data-group-header`, mesurée par FileTable) : sa hauteur fixe --grp-h comprend l'écart
  au-dessus du panneau, qui défile. Variante compacte pour les blocs d'œuvre de la grille (non collante, affiche réduite).
-->
<script lang="ts">
  import { ChevronDown, Maximize2, SlidersHorizontal } from "@lucide/svelte";
  import { Button } from "#components/base";
  import WorkPoster from "#components/WorkPoster.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { fileEstimates } from "#lib/stores/encoding/fileEstimates.svelte";
  import { isWorkGroupKey, type GroupBy } from "#lib/fileTable/sortFilter";
  import { groupCountLabel, type GroupItem } from "#lib/fileTable/listItems";
  import { workProgress } from "#lib/fileTable/queueViewsModel";
  import { workSizes } from "#lib/fileTable/queueHead";
  import { formatSize } from "#lib/utils";
  import type { AppFile } from "#lib/stores/types";
  import WorkSizeStat from "./WorkSizeStat.svelte";

  type Props = {
    item: GroupItem;
    compact?: boolean;
    /** Groupement effectif (« season » / « series » : en-tête d'œuvre). */
    groupBy: GroupBy;
    /** Libellé du préréglage commun (« Mixte » s'il varie). */
    preset: string;
    /** Fichiers dont le préréglage peut encore changer. */
    editable: number;
    ontoggle: (key: string) => void;
    oncontext: (e: MouseEvent, item: GroupItem) => void;
    onpreset: (e: MouseEvent, files: AppFile[]) => void;
    /** Afficher cette œuvre seule ; absent = le groupe n'est pas une œuvre, ou elle l'est déjà. */
    onisolate?: () => void;
  };
  let { item, compact = false, groupBy, preset, editable, ontoggle, oncontext, onpreset, onisolate }: Props = $props();

  const files = $derived(item.group.files);
  const work = $derived(groupBy === "season" || groupBy === "series");
  const title = $derived(work ? (item.group.parts[0] ?? item.group.label) : item.group.label);
  const rest = $derived(work ? item.group.parts.slice(1).filter(Boolean) : []);
  const detecting = $derived(files.every((f) => f.status === "analysing" || f.status === "pending"));
  const done = $derived(workProgress(files).done);
  const meta = $derived(detecting ? "Détection en cours…"
    : [...rest, groupCountLabel(files.length), done > 0 ? `${done} terminé${done > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · "));
  const shortMeta = $derived([groupCountLabel(files.length), formatSize(item.group.totalSizeMb, 0)].join(" · "));
  const sizes = $derived(workSizes(files, (i) => fileEstimates.forFile(files[i])));
  const canPreset = $derived(editable > 0 && !encoder.encoding);
  const presetTip = $derived(canPreset
    ? `Préréglage : ${preset} (changer pour les ${editable} fichier${editable > 1 ? "s" : ""} modifiable${editable > 1 ? "s" : ""})`
    : encoder.encoding ? "Indisponible pendant un encodage" : "Aucun fichier modifiable : en file, en cours ou terminé");
  const foldLabel = $derived(item.collapsed ? "Déplier le groupe" : "Replier le groupe");
</script>

<div class="grp-wrap" class:grp-wrap--compact={compact} role="none" data-group-header={compact ? undefined : true} data-group-key={item.group.key}
  oncontextmenu={(e) => oncontext(e, item)}>
  <div class="grp" class:grp--closed={item.collapsed && !item.folding}>
    <Button variant="ghost" class="grp-head" aria-expanded={!item.collapsed} title={foldLabel} onclick={() => ontoggle(item.group.key)}>
      {#if work && isWorkGroupKey(item.group.key)}<WorkPoster {title} {files} size={compact ? "md" : "head"} />{/if}
      <span class="grp-text">
        <span class="grp-label" title={item.group.label}>{title}</span>
        <!-- Compact (bloc étroit de la grille) : nombre et taille seulement, le reste en infobulle. -->
        <span class="grp-meta" title={compact && rest.length ? meta : undefined}>{compact ? shortMeta : meta}</span>
      </span>
    </Button>
    {#if compact}
      {#if canPreset}
        <Button variant="ghost" size="sm" class="grp-ico" aria-haspopup="menu" aria-label="Préréglage de l'œuvre : {preset}. Changer" title={presetTip}
          onclick={(e) => onpreset(e, files)}>
          <SlidersHorizontal class="ico-sm" aria-hidden="true" />
        </Button>
      {/if}
    {:else}
      {#if !detecting}<span class="grp-stat"><WorkSizeStat {sizes} /></span>{/if}
      <Button variant="secondary" class="grp-preset" disabled={!canPreset} aria-haspopup="menu" aria-label="Préréglage de l'œuvre : {preset}. Changer" title={presetTip}
        onclick={(e) => onpreset(e, files)}>
        <span class="grp-preset-label">{preset}</span><ChevronDown class="ico-sm" aria-hidden="true" />
      </Button>
      {#if onisolate}
        <Button variant="ghost" class="grp-ico" title="Afficher cette œuvre seule" aria-label="Afficher {title} seule" onclick={onisolate}>
          <Maximize2 class="ico" aria-hidden="true" />
        </Button>
      {/if}
      <!-- Même action que le titre : hors de l'ordre de tabulation. -->
      <Button variant="ghost" class="grp-ico" tabindex={-1} title={foldLabel} aria-label={foldLabel} onclick={() => ontoggle(item.group.key)}>
        <ChevronDown class="ico grp-chev {item.collapsed ? 'grp-chev--closed' : ''}" aria-hidden="true" />
      </Button>
    {/if}
  </div>
</div>

<style>
  /* Collante : l'écart au-dessus du panneau (--sp-4) défile, la tête s'arrête au bord. Le dernier en-tête qui atteint le haut
     recouvre les précédents (même hauteur, fond opaque). */
  .grp-wrap {
    container: grp / inline-size;
    position: sticky; top: calc(-1 * var(--sp-4)); z-index: 2; box-sizing: border-box;
    height: var(--grp-h); padding-top: var(--sp-4); background: var(--color-layer-0);
  }
  .grp {
    display: flex; align-items: center; gap: var(--sp-4); box-sizing: border-box; height: 100%; padding-right: var(--sp-4);
    border: 1px solid var(--color-border); border-radius: var(--r-card) var(--r-card) 0 0; background: var(--color-layer-2);
  }
  .grp--closed { border-radius: var(--r-card); }
  .grp :global(.btn.grp-head) {
    display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-5);
    flex: 1 1 0; min-width: 0; height: 100%; min-height: 0; padding: 0 0 0 var(--sp-5);
    border: 0; border-radius: inherit; background-color: transparent; font-weight: 400; color: var(--color-text); text-align: left;
  }
  .grp-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
  .grp-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-body-lg); line-height: 1.35; font-weight: 600; }
  .grp-meta { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .grp :global(.btn.grp-preset) { flex: none; justify-content: space-between; gap: var(--sp-3); width: 156px; font-weight: 400; }
  .grp-preset-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .grp :global(.btn.grp-ico) { flex: none; min-width: 0; padding: 0 var(--sp-4); color: var(--color-subtext); }
  .grp :global(.btn.grp-ico:hover) { color: var(--color-text); }
  .grp :global(.grp-chev) { transition: transform calc(120ms * var(--motion-scale, 1)) ease; }
  .grp :global(.grp-chev--closed) { transform: rotate(-90deg); }
  @container grp (width < 720px) { .grp-stat { display: none; } }
  @container grp (width < 480px) { .grp :global(.btn.grp-preset) { width: 116px; } }

  /* Bloc d'œuvre de la grille (petites œuvres côte à côte) : le cadre est celui du bloc (FileTable). */
  .grp-wrap--compact { position: static; height: auto; padding: 0; background: none; }
  .grp-wrap--compact .grp { height: auto; padding: var(--sp-4) var(--sp-4) 0; border: 0; background: none; gap: var(--sp-2); align-items: flex-start; }
  .grp-wrap--compact :global(.btn.grp-head) { gap: var(--sp-4); height: auto; min-height: var(--ctl-h-lg); padding: 0 var(--sp-2); }
  /* Bloc étroit : le titre passe sur deux lignes au lieu d'être coupé. */
  .grp-wrap--compact .grp-label { font-size: var(--fs-sm); line-height: 1.3; white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; }
</style>

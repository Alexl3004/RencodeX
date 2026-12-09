<!--
  GroupHeader — en-tête de groupe de la file (FileTable) : chevron, affiche de l'œuvre (WorkPoster), titre et méta
  (nombre, taille), préréglage commun à droite (bouton qui ouvre le menu de préréglage de l'œuvre, ou simple libellé quand
  rien n'est modifiable). Collant dans la liste fenêtrée (`data-group-header`, mesuré par FileTable pour le fenêtrage) ;
  variante compacte pour les blocs d'œuvre de la grille (non collante, affiche réduite, préréglage en bouton icône).
-->
<script lang="ts">
  import { ChevronRight, SlidersHorizontal } from "@lucide/svelte";
  import { Button } from "#components/base";
  import WorkPoster from "#components/WorkPoster.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { isWorkGroupKey, type GroupBy } from "#lib/fileTable/sortFilter";
  import { groupCountLabel, type GroupItem } from "#lib/fileTable/listItems";
  import { formatSize } from "#lib/utils";
  import type { AppFile } from "#lib/stores/types";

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
  };
  let { item, compact = false, groupBy, preset, editable, ontoggle, oncontext, onpreset }: Props = $props();
</script>

<!-- En-tête de groupe : collant, jamais sélectionnable, compte dans la virtualisation. -->
<!-- Variante compacte (bloc d'œuvre de la grille) : non collante, affiche réduite, préréglage en bouton icône. -->
<div class="grp-wrap" class:grp-wrap--compact={compact} role="none" data-group-header={compact ? undefined : true} data-group-key={item.group.key}
  oncontextmenu={(e) => oncontext(e, item)}
  ondblclick={(e) => { if (e.target === e.currentTarget) ontoggle(item.group.key); /* reste de la ligne seulement (souris ; le clavier passe par le titre) */ }}>
  <Button
    variant="ghost"
    class="grp-head"
    aria-expanded={!item.collapsed}
    title={item.collapsed ? "Déplier le groupe" : "Replier le groupe"}
    onclick={() => ontoggle(item.group.key)}
  >
    {@const work = groupBy === "season" || groupBy === "series"}
    {@const title = work ? (item.group.parts[0] ?? item.group.label) : item.group.label}
    {@const rest = work ? item.group.parts.slice(1).filter(Boolean) : []}
    {@const detecting = item.group.files.every((f) => f.status === "analysing" || f.status === "pending")}
    {@const fullMeta = detecting ? "Détection en cours…" : [...rest, groupCountLabel(item.group.files.length), formatSize(item.group.totalSizeMb, 0)].join(" · ")}
    <span class="grp-chevron"><ChevronRight class="ico chev-toggle {item.collapsed ? '' : 'chev-toggle--open'}" /></span>
    {#if work && isWorkGroupKey(item.group.key)}<WorkPoster {title} files={item.group.files} size={compact ? "sm" : "md"} />{/if}
    <span class="grp-text">
      <span class="grp-label" title={item.group.label}>{title}</span>
      <!-- Compact (bloc étroit de la grille) : nombre et taille seulement, le reste en infobulle (sinon « Animé · Saison 1 · 1… »). -->
      <span class="grp-meta" title={compact && rest.length ? fullMeta : undefined}>{compact ? [groupCountLabel(item.group.files.length), formatSize(item.group.totalSizeMb, 0)].join(" · ") : fullMeta}</span>
    </span>
  </Button>
  {#if compact}
    {#if editable > 0 && !encoder.encoding}
      <Button variant="ghost" size="sm" class="grp-preset-ico" aria-haspopup="menu"
        aria-label="Préréglage de l'œuvre : {preset}. Changer"
        title="Préréglage : {preset} (changer pour les {editable} fichier{editable > 1 ? 's' : ''} modifiable{editable > 1 ? 's' : ''})"
        onclick={(e) => onpreset(e, item.group.files)}>
        <SlidersHorizontal class="ico-sm" aria-hidden="true" />
      </Button>
    {/if}
  {:else if editable > 0 && !encoder.encoding}
    <Button variant="ghost" size="sm" class="grp-preset grp-preset--btn" aria-haspopup="menu"
      aria-label="Préréglage de l'œuvre : {preset}. Changer"
      title="Changer le préréglage des {editable} fichier{editable > 1 ? 's' : ''} modifiable{editable > 1 ? 's' : ''} de l'œuvre"
      onclick={(e) => onpreset(e, item.group.files)}>
      <SlidersHorizontal class="ico-sm" aria-hidden="true" /><span class="grp-preset-label">{preset}</span>
    </Button>
  {:else}
    <span class="grp-preset" title={encoder.encoding ? "Indisponible pendant un encodage" : "Aucun fichier modifiable : en file, en cours ou terminé"}>
      <SlidersHorizontal class="ico-sm" aria-hidden="true" /><span class="grp-preset-label">{preset}</span>
    </span>
  {/if}
</div>

<style>
  /* ── En-têtes de groupe ──
     Collants (`top: 0`) dans la liste fenêtrée : le dernier qui atteint le haut recouvre les précédents (même hauteur,
     fond opaque). Hauteur fixe : elle est mesurée par FileTable (`[data-group-header]`) pour le fenêtrage. */
  /* En-tête d'œuvre (direction Studio) : affiche TMDB (monogramme en repli, WorkPoster), titre en semibold et méta atténuée sur deux lignes, préréglage commun
     à droite. Fond de contenu (pas de bandeau) : le filet suffit à séparer, la hiérarchie vient de la typographie. */
  .grp-wrap {
    position: sticky; top: 0; z-index: 2; box-sizing: border-box;
    display: flex; align-items: center; gap: var(--sp-3); padding-right: var(--sp-5);
    height: var(--grp-h, 44px);
    background: var(--color-layer-0); border-bottom: 1px solid var(--color-border);
  }
  /* Le titre prend la place disponible ; le préréglage de l'œuvre se cale sur la colonne État (même largeur
     --col-state, même marge droite que les lignes), pour que les en-têtes forment une colonne régulière. */
  .grp-wrap :global(.btn.grp-head) {
    display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-4);
    flex: 1 1 auto; min-width: 0; height: 100%; min-height: 0; padding: 0 var(--sp-3);
    border: 0; border-radius: 0; background-color: transparent;
    font-size: var(--fs-md); font-weight: 400; color: var(--color-text); text-align: left;
  }
  .grp-chevron { display: inline-flex; flex: none; color: var(--color-subtext2); }
  .grp-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .grp-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  .grp-meta { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; font-variant-numeric: tabular-nums; }
  /* Sans bordure, contenu aligné sur le début de la colonne État : la boîte déborde de --sp-2 de chaque côté (zone de
     survol), compensée par la marge droite négative. */
  .grp-preset, .grp-wrap :global(.btn.grp-preset) {
    flex: none; display: inline-flex; align-items: center; justify-content: flex-start; gap: var(--sp-2);
    box-sizing: border-box; width: calc(var(--col-state) + 2 * var(--sp-2)); margin-right: calc(-1 * var(--sp-2));
    height: var(--ctl-h-sm); padding: 0 var(--sp-2); border-radius: var(--r-ctl);
    font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .grp-preset-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Puce cliquable : même gabarit, voile au survol (la bordure ne bouge pas). */
  .grp-wrap :global(.btn.grp-preset--btn) { min-height: 0; font-weight: 400; color: var(--color-subtext); }
  .grp-wrap :global(.btn.grp-preset--btn:hover) { color: var(--color-text); }
  /* Bloc d'œuvre de la grille (petites œuvres côte à côte) : en-tête compact au-dessus de ses cellules. Non collant
     (plusieurs en-têtes côte à côte se chevaucheraient), affiche réduite, préréglage en bouton icône (nom au survol). */
  .grp-wrap.grp-wrap--compact { position: static; height: calc(var(--ctl-h-lg) + var(--sp-5)); padding-block: var(--sp-2); margin: 0 var(--sp-2); padding-right: var(--sp-1); border-bottom-color: var(--color-border); }
  .grp-wrap--compact :global(.btn.grp-head) { flex: 1 1 0; gap: var(--sp-3); padding: 0 var(--sp-2); font-size: var(--fs-xs); }
  .grp-wrap--compact .grp-meta { font-size: var(--fs-2xs); }
  /* Bloc étroit : le titre de l'œuvre passe sur deux lignes au lieu d'être coupé. */
  /* Blocs côte à côte : contenu calé en haut, pour que titres, affiches et chevrons tombent sur la même ligne, que le titre
     tienne sur une ou deux lignes. */
  .grp-wrap.grp-wrap--compact { align-items: flex-start; }
  .grp-wrap--compact .grp-label { white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; line-height: 1.3; }
  .grp-wrap--compact :global(.btn.grp-head) { height: auto; min-height: var(--ctl-h-lg); text-align: left; }
  .grp-wrap--compact :global(.btn.grp-preset-ico) { flex: none; min-height: 0; color: var(--color-subtext); }
  .grp-wrap--compact :global(.btn.grp-preset-ico:hover) { color: var(--color-text); }
</style>

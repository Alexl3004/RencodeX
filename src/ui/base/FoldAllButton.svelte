<!--
  FoldAllButton — une seule bascule « Tout replier / Tout déplier » pour une liste de groupes (file, onglets Pistes et
  Chapitre). Au moins un groupe ouvert : elle replie tout ; tous repliés : elle déplie tout. L'icône et le libellé disent
  ce que fera le clic. Icônes « liste » (lignes + chevrons) : seuls, les chevrons se lisent comme une croix.
-->
<script lang="ts">
  import { ListChevronsDownUp, ListChevronsUpDown } from "@lucide/svelte";
  import Button from "./Button.svelte";

  let {
    anyOpen, oncollapse, onexpand, showLabel = false, class: cls = "", collapseTitle = "Tout replier", expandTitle = "Tout déplier",
  }: {
    /** Au moins un groupe est déplié. */
    anyOpen: boolean;
    oncollapse: () => void;
    onexpand: () => void;
    /** Libellé texte à côté de l'icône (sinon icône seule, libellé en infobulle). */
    showLabel?: boolean;
    class?: string;
    /** Infobulles (ex. avec le raccourci clavier). */
    collapseTitle?: string;
    expandTitle?: string;
  } = $props();

  const label = $derived(anyOpen ? "Tout replier" : "Tout déplier");
</script>

<Button size="sm" variant="ghost" class={cls} title={anyOpen ? collapseTitle : expandTitle} aria-label={label}
  onclick={() => (anyOpen ? oncollapse() : onexpand())}>
  {#if anyOpen}<ListChevronsDownUp class="ico" aria-hidden="true" />{:else}<ListChevronsUpDown class="ico" aria-hidden="true" />{/if}{#if showLabel}{label}{/if}
</Button>

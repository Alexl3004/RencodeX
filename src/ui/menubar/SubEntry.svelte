<!--
  SubEntry.svelte — entrée d'un sous-menu de la barre de menus qui ouvre un sous-sous-menu (2ᵉ niveau) : libellé,
  valeur courante et chevron. Ouvre le 2ᵉ niveau via `onsub2` (état tenu par MenuBar).
-->
<script lang="ts">
  import { MenuItem } from "#components/base";

  let { id, label, value, sub2, onsub2 }: {
    id: string;
    label: string;
    value?: string;
    /** Sous-sous-menu ouvert. */
    sub2: string | null;
    onsub2: (id: string) => void;
  } = $props();
</script>

<MenuItem sub={id} expanded={sub2 === id} {value} reserve="check" onclick={() => onsub2(id)}>
  <span class="preset-label">{label}</span>
</MenuItem>

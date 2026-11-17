<!--
  KvGroup — groupe de <KvRow> (Vérification, rapport de fin). Même section que les autres onglets (ConfigSection) :
  titre, compteur facultatif juste après le titre (`aside`), puis des lignes à filets.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import ConfigSection from "./ConfigSection.svelte";

  let { title, aside, children }: { title: string; aside?: string; children?: Snippet } = $props();
</script>

<ConfigSection {title} {aside} flush>{@render children?.()}</ConfigSection>

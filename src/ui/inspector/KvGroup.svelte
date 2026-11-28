<!--
  KvGroup — groupe de <KvRow> (Vérification, rapport de fin). Même section que les autres onglets (ConfigSection) :
  titre, compteur facultatif juste après le titre (`aside`), boutons discrets à droite (`actions`), puis des lignes à filets.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import ConfigSection from "./ConfigSection.svelte";

  let { title, aside, actions, children }: { title: string; aside?: string; actions?: Snippet; children?: Snippet } = $props();
</script>

<ConfigSection {title} {aside} {actions} flush>{@render children?.()}</ConfigSection>

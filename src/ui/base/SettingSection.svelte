<!--
  SettingSection — une section de la navigation d'une page (SettingPage `nav`) qui regroupe plusieurs <SettingGroup>
  ou un contenu libre : elle s'inscrit UNE fois dans la liste (son `title`), ses groupes ne s'y ajoutent pas.
  Hors page à navigation : simple conteneur en colonne. `fill` : prend la hauteur restante (listes qui défilent dedans).
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { useNavSection } from "#lib/ui/settingNav.svelte";

  let { title, fill = false, class: cls = "", children }: { title: string; fill?: boolean; class?: string; children?: Snippet } = $props();

  const section = useNavSection(() => title);
</script>

<section
  class={["ss", fill && "ss--fill", cls]}
  hidden={section.hidden}
  data-tab-panel={section.inNav ? "" : undefined}
  role={section.inNav ? "tabpanel" : undefined}
  aria-label={title}
  use:section.panel
>
  {@render children?.()}
</section>

<style>
  .ss { min-width: 0; display: flex; flex-direction: column; gap: var(--win-gap, var(--sp-7)); }
  .ss[hidden] { display: none; }
  .ss--fill { flex: 1 1 0; min-height: 0; }
</style>

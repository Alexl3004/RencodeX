<!-- HelpGlossaryWindow.svelte — Aide › Lexique : les mots techniques affichés dans l'app, en une phrase chacun, un panneau par famille. -->
<script lang="ts">
  import { BookOpen } from "@lucide/svelte";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import ServicePage from "#components/setting/service/ServicePage.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import { GLOSSARY } from "#lib/stores/app/glossary";

  const words = GLOSSARY.reduce((n, g) => n + g.terms.length, 0);
</script>

<ServicePage label="Lexique">
  {#snippet header()}
    <ServiceHeader title="Les mots techniques de RenCodeX" detail="{words} mots, en {GLOSSARY.length} familles" color="var(--color-success)">
      {#snippet mark()}<BookOpen class="ico" />{/snippet}
    </ServiceHeader>
  {/snippet}
  <ServiceGrid cols="half">
    {#each GLOSSARY as g (g.title)}
      <ServicePanel title={g.title}>
        {#each g.terms as t (t.term)}<ServiceRow label={t.term} detail={t.meaning} wrap />{/each}
      </ServicePanel>
    {/each}
  </ServiceGrid>
</ServicePage>

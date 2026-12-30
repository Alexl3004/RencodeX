<!-- HelpGlossaryWindow.svelte — Aide › Lexique : les mots techniques affichés dans l'app, en une phrase chacun. -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import { SettingGrid, SettingGroup, SettingPage, SettingRow } from "#components/base";
  import { GLOSSARY } from "#lib/stores/app/glossary";
</script>

<WindowBody>
  <SettingPage title="Lexique" heading description="Les mots techniques que vous croisez dans RenCodeX.">
    <SettingGrid>
      {#each GLOSSARY as g (g.title)}
        <SettingGroup title={g.title} boxed>
          {#each g.terms as t (t.term)}<SettingRow title={t.term} description={t.meaning} />{/each}
        </SettingGroup>
      {/each}
    </SettingGrid>
  </SettingPage>
</WindowBody>

<!--
  AutoAssignment — fenêtre « Attribution automatique » : un interrupteur, puis la liste unique de règles
  (type de contenu et source, lues de haut en bas). Les anciens « profils par type » y sont migrés.
-->
<script lang="ts">
  import { encoder } from "#lib/stores/encoder.svelte";
  import { SettingGroup, SettingRow, Switch } from "#components/base";
  import AutoPresetRules from "./AutoPresetRules.svelte";

  const on = $derived(encoder.assignMode === "rules");
</script>

<div class="assign">
  <SettingGroup
    title="Attribution automatique"
    description="Choisit le préréglage de chaque nouveau fichier. Un préréglage choisi à la main n'est jamais remplacé."
  >
    <SettingRow
      title="Attribuer selon des règles"
      description={on ? "Chaque fichier suit la première règle qui lui correspond." : "Désactivé : tous les fichiers utilisent le préréglage choisi dans la barre d'outils."}
    >
      <Switch checked={on} label="Attribuer selon des règles" onchange={(v) => encoder.setAssignMode(v ? "rules" : "none")} />
    </SettingRow>
  </SettingGroup>

  {#if on}
    <AutoPresetRules />
  {/if}
</div>

<style>
  .assign { display: flex; flex-direction: column; gap: var(--win-gap, 24px); margin: 0 0 var(--win-gap, 24px); min-width: 0; }
</style>

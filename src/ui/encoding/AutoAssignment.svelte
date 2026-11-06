<script lang="ts">
  import { encoder } from "#lib/stores/encoder.svelte";
  import { Segmented, SettingGroup, SettingRow } from "#components/base";
  import AutoPresetRules from "./AutoPresetRules.svelte";
  import ContentKindProfiles from "./ContentKindProfiles.svelte";

  type Mode = "none" | "profiles" | "rules";

  let mode = $derived(encoder.assignMode as Mode);

  const MODES: { id: Mode; label: string; hint: string }[] = [
    { id: "none",     label: "Aucune",          hint: "Préréglage fixe pour tous les fichiers" },
    { id: "profiles", label: "Type de contenu", hint: "Film, série ou animé" },
    { id: "rules",    label: "Source",          hint: "Résolution, codec vidéo ou audio" },
  ];

  const hint = $derived(MODES.find((m) => m.id === mode)?.hint ?? "");
  const pick = (m: Mode) => { if (m !== mode) encoder.setAssignMode(m); };
</script>

<div class="assign">
  <SettingGroup
    title="Attribution automatique"
    description="Choisit le préréglage de chaque nouveau fichier. Un préréglage choisi à la main n'est jamais remplacé."
  >
    <SettingRow title="Méthode d'attribution" description={hint}>
      <Segmented options={MODES.map(({ id, label }) => ({ id, label }))} value={mode} onchange={pick} label="Méthode d'attribution" />
    </SettingRow>
  </SettingGroup>

  {#if mode === "profiles"}
    <ContentKindProfiles />
  {:else if mode === "rules"}
    <AutoPresetRules />
  {/if}
</div>

<style>
  .assign { display: flex; flex-direction: column; gap: var(--win-gap, 24px); margin: 0 0 var(--win-gap, 24px); min-width: 0; }
</style>

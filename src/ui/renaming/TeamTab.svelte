<script lang="ts">
  import { Button, Field, Note, SettingGroup, SettingPage, SettingRow } from "$components/base";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { X } from "@lucide/svelte";

  let {
    team,
    previewSeries,
  }: {
    team: string;
    previewSeries: string;
  } = $props();
</script>

<SettingPage
  title="Team"
  description="Le nom de la team est inséré dans le nom de fichier à la position définie dans l'onglet « Tags ». Laissez vide pour l'exclure."
>
  <SettingGroup title="Tag inséré">
    <SettingRow title="Nom de la team" description="Insensible à la casse, repris tel quel dans le nom." for="team-input">
      <Field
        mono
        class="w-64"
        id="team-input"
        value={team}
        oninput={(e: Event) => encoder.setTeam((e.target as HTMLInputElement).value)}
        placeholder="ex : SubsPlease, Erai-raws…"
        autocomplete="off"
        spellcheck="false"
      />
      {#if team}
        <Button
          variant="ghost"
          size="sm"
          aria-label="Effacer le nom de la team"
          title="Effacer"
          onclick={() => encoder.setTeam("")}
        >
          <X class="ico-sm" />
        </Button>
      {/if}
    </SettingRow>
  </SettingGroup>

  {#if team}
    <SettingGroup title="Aperçu en direct" padded>
      <div class="pv">
        <div class="pv-result">
          <span class="pv-result-label">Tag inséré</span>
          <span class="pv-tag font-mono">{team}</span>
        </div>
        <div class="pv-name font-mono">{previewSeries}</div>
      </div>
    </SettingGroup>
  {:else}
    <Note>Aucune team définie : le tag sera ignoré même s'il est activé dans l'ordre.</Note>
  {/if}
</SettingPage>

<style>
  .pv { display: flex; flex-direction: column; gap: var(--sp-5); }
  .pv-result {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-5) var(--sp-7);
    background: var(--color-field);
    border: 1px solid var(--color-border2);
    border-radius: var(--r-ctl);
  }
  .pv-result-label { font-size: var(--fs-xs); color: var(--color-subtext); }
  .pv-tag { font-size: var(--fs-lg); font-weight: 600; color: var(--color-text); line-height: 1.2; word-break: break-all; }
  .pv-name {
    font-size: var(--fs-sm);
    line-height: 1.5;
    word-break: break-all;
    padding: var(--sp-4) var(--sp-5);
    border-radius: var(--r-ctl);
    background: var(--color-field);
    border: 1px solid var(--color-border2);
  }
</style>

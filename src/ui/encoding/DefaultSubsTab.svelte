<script lang="ts">
  import { prefs, DEFAULT_SUB_NONE } from "$lib/stores/prefs/prefs.store.svelte";
  import { LANG_NAMES } from "$lib/stores/naming";
  import { Note, SettingGroup, SettingPage } from "$components/base";

  let langOrder = $state<string[]>([...prefs.langOrder]);
  $effect(() => { langOrder = [...prefs.langOrder]; });

  let defaultSubLangs = $state<string[]>([...prefs.defaultSubLangs]);
  $effect(() => { defaultSubLangs = [...prefs.defaultSubLangs]; });

  function langLabel(code: string) {
    return LANG_NAMES[code] ?? code.toUpperCase();
  }

  // Piste de sous-titres marquée « par défaut » dans le fichier de sortie
  let defaultSubLang = $state<string>(prefs.defaultSubLang);
  $effect(() => { defaultSubLang = prefs.defaultSubLang; });

  function pickDefaultSubLang(value: string) {
    defaultSubLang = value;
    prefs.setDefaultSubLang(value);
  }

  /** La langue choisie n'est pas dans les langues de sous-titres conservées → sans effet. */
  let defaultSubIsInactive = $derived(
    defaultSubLang !== "" &&
      defaultSubLang !== DEFAULT_SUB_NONE &&
      !defaultSubLangs.includes(defaultSubLang),
  );
</script>

<SettingPage
  title="Sous-titres par défaut"
  description="Piste de sous-titres que les lecteurs affichent d'office dans le fichier encodé."
>
  <SettingGroup
    title="Sous-titres activés d'office dans le fichier"
    description="La piste choisie est marquée « par défaut » : les lecteurs l'affichent directement, sans devoir la sélectionner. Une seule piste est marquée."
    padded
  >
    <div class="chip-row" role="radiogroup" aria-label="Piste de sous-titres par défaut">
      <button
        type="button"
        role="radio"
        aria-checked={defaultSubLang === ""}
        class="chip"
        class:chip--on={defaultSubLang === ""}
        onclick={() => pickDefaultSubLang("")}
        title="Ne touche pas aux réglages de la source"
      >Inchangé</button>
      <button
        type="button"
        role="radio"
        aria-checked={defaultSubLang === DEFAULT_SUB_NONE}
        class="chip"
        class:chip--on={defaultSubLang === DEFAULT_SUB_NONE}
        onclick={() => pickDefaultSubLang(DEFAULT_SUB_NONE)}
        title="Aucun sous-titre activé automatiquement"
      >Aucune</button>
      {#each langOrder as code (code)}
        <button
          type="button"
          role="radio"
          aria-checked={defaultSubLang === code}
          class="chip"
          class:chip--on={defaultSubLang === code}
          onclick={() => pickDefaultSubLang(code)}
        >{langLabel(code)}</button>
      {/each}
    </div>

    <div class="msg">
      {#if defaultSubIsInactive}
        <Note tone="warn">
          « {langLabel(defaultSubLang)} » n'est pas dans les sous-titres conservés (onglet « Langues conservées ») :
          sans piste de cette langue dans la sortie, rien ne sera marqué par défaut.
        </Note>
      {:else}
        <Note>
          Si plusieurs pistes ont cette langue, la piste complète est préférée à une piste
          « forcée » ou pour sourds et malentendants.
        </Note>
      {/if}
    </div>
  </SettingGroup>
</SettingPage>

<style>
  .chip-row { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip {
    display: inline-flex; align-items: center; min-height: var(--ctl-h-sm); padding: 0 11px; font-family: inherit;
    border-radius: var(--r-ctl); border: 1px solid var(--color-border2); background: var(--color-field);
    color: var(--color-subtext); font-size: var(--fs-xs); font-weight: 500; cursor: pointer;
    transition: border-color calc(0.12s * var(--motion-scale, 1)) var(--ease), background calc(0.12s * var(--motion-scale, 1)) var(--ease), color calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .chip:hover { border-color: var(--color-subtext2); color: var(--color-text); }
  .chip--on { border-color: var(--color-subtext2); background: var(--color-muted); color: var(--color-text); }
  .chip:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }
  .msg { margin-top: var(--sp-4); }
</style>

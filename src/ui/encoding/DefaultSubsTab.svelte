<script lang="ts">
  import { prefs, DEFAULT_SUB_NONE } from "$lib/stores/prefs/prefs.store.svelte";
  import { LANG_NAMES } from "$lib/stores/naming";
  import { Subtitles } from "@lucide/svelte";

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

<section class="tab">
  <header class="tab-header">
    <h2 class="tab-title">Sous-titres par défaut</h2>
    <p class="tab-desc">
      Piste de sous-titres que les lecteurs affichent d'office dans le fichier encodé.
    </p>
  </header>

  <!-- Piste de sous-titres lue automatiquement par les lecteurs -->
  <div class="default-sub default-sub--first">
    <div class="lang-col-header">
      <Subtitles class="w-3.5 h-3.5" />
      <span>Sous-titres activés d'office dans le fichier</span>
    </div>
    <p class="default-sub-desc">
      La piste choisie est marquée « par défaut » : les lecteurs l'affichent
      directement, sans devoir la sélectionner. Une seule piste est marquée.
    </p>

    <div class="chip-row" role="radiogroup" aria-label="Piste de sous-titres par défaut">
      <button
        type="button"
        role="radio"
        aria-checked={defaultSubLang === ""}
        class="chip {defaultSubLang === '' ? 'chip--on' : ''}"
        onclick={() => pickDefaultSubLang("")}
        title="Ne touche pas aux réglages de la source"
      >Inchangé</button>
      <button
        type="button"
        role="radio"
        aria-checked={defaultSubLang === DEFAULT_SUB_NONE}
        class="chip {defaultSubLang === DEFAULT_SUB_NONE ? 'chip--on' : ''}"
        onclick={() => pickDefaultSubLang(DEFAULT_SUB_NONE)}
        title="Aucun sous-titre activé automatiquement"
      >Aucune</button>
      {#each langOrder as code (code)}
        <button
          type="button"
          role="radio"
          aria-checked={defaultSubLang === code}
          class="chip {defaultSubLang === code ? 'chip--on' : ''}"
          onclick={() => pickDefaultSubLang(code)}
        >{langLabel(code)}</button>
      {/each}
    </div>

    {#if defaultSubIsInactive}
      <p class="default-sub-warn">
        « {langLabel(defaultSubLang)} » n'est pas dans les sous-titres conservés ci-dessus :
        sans piste de cette langue dans la sortie, rien ne sera marqué par défaut.
      </p>
    {:else}
      <p class="default-sub-hint">
        Si plusieurs pistes ont cette langue, la piste complète est préférée à une piste
        « forcée » ou pour sourds et malentendants.
      </p>
    {/if}
  </div>
</section>

<style>
  .tab {
    padding: 24px 28px;
    max-width: 560px;
  }
  .tab-header {
    margin-bottom: 20px;
    padding-bottom: 16px;
    border-bottom: 1px solid var(--color-border);
  }
  .tab-title {
    font-size: var(--fs-lg);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
    margin: 0 0 4px;
  }
  .tab-desc {
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    margin: 0;
  }
  .lang-col-header {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--color-subtext2);
    padding-bottom: 6px;
    border-bottom: 1px solid var(--color-border);
    margin-bottom: 2px;
  }
  /* ── Piste de sous-titres par défaut ───────────────────────────────────── */
  .default-sub {
    margin-top: 20px;
    padding-top: 16px;
    border-top: 1px solid var(--color-border);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .default-sub-desc,
  .default-sub-hint,
  .default-sub-warn {
    font-size: var(--fs-xs);
    line-height: 1.55;
    margin: 0;
    color: var(--color-subtext2);
  }
  .default-sub-warn { color: var(--color-warning); }
  .chip-row { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip {
    padding: 5px 10px;
    border-radius: var(--r-ctl);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext);
    font-size: var(--fs-xs);
    font-weight: 500;
    cursor: pointer;
    transition: border-color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1));
  }
  .chip:hover { border-color: var(--color-subtext2); }
  .chip--on {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 10%, var(--color-surface));
    color: var(--color-accent);
  }
  .default-sub--first { margin-top: 0; padding-top: 0; border-top: none; }
</style>

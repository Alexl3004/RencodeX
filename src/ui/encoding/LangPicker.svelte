<!--
  LangPicker — cellule « langues » du tableau Langues conservées : le déclencheur résume la sélection (« jpn »,
  « eng, fre », « Aucune ») ; un clic ouvre un volet (Flyout) avec une recherche, la liste des langues à cocher
  et « Tout » / « Aucune ».
  `inherit` (facultatif) : ajoute en tête le choix « Comme Tous les autres » (valeur `null`) : la ligne reprend alors
  les langues de la dernière ligne du tableau. Sans `inherit`, la valeur est toujours une liste.
  `allowAll` : ajoute « Toutes les langues » (valeur `[ALL_LANGS]`), qui garde aussi les langues absentes de la liste.
  Aucune écriture : chaque changement remonte par `onchange`.
-->
<script lang="ts">
  import { Button, Flyout, SearchField } from "#components/base";
  import { Check, ChevronDown } from "@lucide/svelte";
  import { ALL_LANGS, keepsAllLangs, langCodesText } from "#lib/stores/encoding/allLangs";
  import { langName } from "#lib/stores/naming";

  interface Props {
    /** Nom accessible (« Audio — exception 1 »). */
    label: string;
    value: readonly string[] | null;
    /** Langues proposées, dans l'ordre d'affichage. */
    choices: readonly string[];
    /** Langues de « Tous les autres », pour le choix « Comme Tous les autres » ; absent = choix non proposé. */
    inherit?: readonly string[];
    onchange: (next: string[] | null) => void;
    /** Propose « Toutes les langues ». */
    allowAll?: boolean;
    /** Ligne atténuée (règle inactive) : le déclencheur aussi. */
    muted?: boolean;
    /** Résumé d'une liste vide (« Aucune » par défaut ; « Indifférent » pour une condition). */
    emptyLabel?: string;
  }

  let { label, value, choices, inherit, onchange, allowAll = false, muted = false, emptyLabel = "Aucune" }: Props = $props();

  let open = $state(false);
  let query = $state("");

  const codes = (l: readonly string[]) => langCodesText(l, emptyLabel, "Toutes");
  const names = (l: readonly string[], empty: string) => (keepsAllLangs(l) ? "Toutes les langues" : l.map(langName).join(", ") || empty);
  let all = $derived(value !== null && keepsAllLangs(value));
  let summary = $derived(value === null ? `Comme les autres · ${codes(inherit ?? [])}` : codes(value));
  let full = $derived(value === null ? `Comme Tous les autres (${names(inherit ?? [], "aucune")})` : names(value, emptyLabel));

  /** Langues affichées : filtrées par la recherche (nom ou code) ; celles de la sélection hors liste restent visibles. */
  let visible = $derived.by(() => {
    const all = [...choices, ...(value ?? []).filter((c) => c !== ALL_LANGS && !choices.includes(c))];
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter((c) => c.includes(q) || langName(c).toLowerCase().includes(q));
  });

  /** Liste de départ d'un changement ; « toutes » devient les langues proposées. */
  function current(): string[] {
    const cur = value ?? inherit ?? [];
    return keepsAllLangs(cur) ? [...choices] : [...cur];
  }
  function toggle(code: string) {
    const cur = current();
    onchange(cur.includes(code) ? cur.filter((c) => c !== code) : [...cur, code]);
  }
  /** « Tout » / « Aucune » agissent sur les langues affichées (donc sur le résultat d'une recherche). */
  function selectAll() {
    if (allowAll && !query.trim()) onchange([ALL_LANGS]);
    else onchange([...new Set([...current(), ...visible])]);
  }
  function clearAll() {
    onchange(current().filter((c) => !visible.includes(c)));
  }
</script>

<Flyout {label} bind:open variant="ghost" triggerClass={["lp-trigger", muted && "lp-trigger--muted", value === null && "lp-trigger--inherit"].filter(Boolean).join(" ")} title="{label} : {full}" width={280}>
  {#snippet trigger()}<span class="lp-sum">{summary}</span><ChevronDown class="ico-sm lp-chev" aria-hidden="true" />{/snippet}

  <SearchField bind:value={query} placeholder="Filtrer les langues…" label="Filtrer les langues" />

  {#if inherit}
    <Button variant="ghost" size="sm" class="lp-row lp-row--inherit" aria-pressed={value === null} onclick={() => onchange(value === null ? [...inherit] : null)}>
      <span class="lp-check">{#if value === null}<Check class="ico-sm" aria-hidden="true" />{/if}</span>
      <span class="lp-name">Comme Tous les autres</span>
      <span class="lp-code">{codes(inherit)}</span>
    </Button>
  {/if}

  {#if allowAll}
    <Button variant="ghost" size="sm" class="lp-row lp-row--inherit" aria-pressed={all} title="Aucune piste n'est retirée, même dans une langue absente de cette liste" onclick={() => onchange(all ? [...choices] : [ALL_LANGS])}>
      <span class="lp-check">{#if all}<Check class="ico-sm" aria-hidden="true" />{/if}</span>
      <span class="lp-name">Toutes les langues</span>
    </Button>
  {/if}

  {#if visible.length === 0}
    <p class="lp-empty">Aucune langue ne correspond à « {query} ».</p>
  {:else}
    <ul class="lp-list" aria-label="{label} : langues gardées">
      {#each visible as code (code)}
        {@const on = all || (value !== null && value.includes(code))}
        <li>
          <Button variant="ghost" size="sm" class="lp-row" aria-pressed={on} onclick={() => toggle(code)}>
            <span class="lp-check">{#if on}<Check class="ico-sm" aria-hidden="true" />{/if}</span>
            <span class="lp-name">{langName(code)}</span>
            <span class="lp-code">{code}</span>
          </Button>
        </li>
      {/each}
    </ul>
  {/if}

  <div class="lp-foot">
    <Button variant="ghost" size="sm" onclick={selectAll}>Tout</Button>
    <Button variant="ghost" size="sm" onclick={clearAll} disabled={value !== null && !all && !value.some((c) => visible.includes(c))}>Aucune</Button>
  </div>
</Flyout>

<style>
  /* Déclencheur : texte de cellule, pleine largeur, chevron discret à droite. */
  :global(.btn.lp-trigger) {
    width: 100%; max-width: calc(var(--ctl-h-md) * 8); min-width: 0; justify-content: space-between; gap: var(--sp-3);
    padding: 0 var(--sp-3); font-weight: 400; font-family: var(--font-mono), monospace; font-size: var(--fs-xs);
  }
  :global(.btn.lp-trigger--inherit) { color: var(--color-subtext); font-family: var(--font-ui), sans-serif; }
  :global(.btn.lp-trigger--muted) { opacity: 0.5; }
  .lp-sum { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  :global(.lp-chev) { flex: none; color: var(--color-subtext2); }

  .lp-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  :global(.btn.lp-row) {
    width: 100%; justify-content: flex-start; gap: var(--sp-3); padding: 0 var(--sp-3); font-weight: 400;
  }
  :global(.btn.lp-row--inherit) { border-bottom: 1px solid var(--row-line); border-radius: 0; }
  .lp-check { flex: none; display: inline-flex; width: var(--sp-6); color: var(--color-accent); }
  .lp-name { flex: 1 1 auto; min-width: 0; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lp-code { flex: none; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .lp-empty { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .lp-foot { display: flex; justify-content: flex-end; gap: var(--sp-2); padding-top: var(--sp-3); border-top: 1px solid var(--row-line); }
</style>

<script lang="ts">
  // ResetPanel.svelte — Paramètres › Apparence › Réinitialisation : une ou plusieurs parties, l'apparence seule, ou toute l'application.
  import { Button } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { RESET_SECTIONS } from "#lib/stores/prefs/resetModel";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import ServiceGrid from "./service/ServiceGrid.svelte";
  import ServicePanel from "./service/ServicePanel.svelte";
  import { resetSections } from "#lib/stores/prefs/resetApp";

  interface Props {
    /** Appelé après une remise à zéro réussie (ex. recharger l'écran Paramètres). */
    onDone?: () => void;
    /** Remise à zéro totale : confirmation armée, puis en cours. */
    confirmReset: boolean;
    resetting: boolean;
    onReset: () => void;
  }
  let { onDone, confirmReset, resetting, onReset }: Props = $props();

  const freshSelection = () => Object.fromEntries(RESET_SECTIONS.map((s) => [s.id, s.defaultChecked]));

  let selected = $state<Record<string, boolean>>(freshSelection());
  let confirm = $state(false);
  let busy = $state(false);
  let status = $state<{ ok: boolean; msg: string } | null>(null);
  let confirmTimer: ReturnType<typeof setTimeout> | undefined;

  const count = $derived(RESET_SECTIONS.filter((s) => selected[s.id]).length);
  const locked = $derived(encoder.encoding || encoder.extractingSubs || busy);

  function setAll(on: boolean) {
    for (const s of RESET_SECTIONS) selected[s.id] = on;
    confirm = false;
  }

  async function run() {
    if (count === 0 || locked) return;
    // Deux clics : le premier arme la confirmation (3 s), le second exécute.
    if (!confirm) {
      confirm = true;
      clearTimeout(confirmTimer);
      confirmTimer = setTimeout(() => (confirm = false), 3000);
      return;
    }
    clearTimeout(confirmTimer);
    confirm = false;
    busy = true;
    status = null;
    const ids = RESET_SECTIONS.filter((s) => selected[s.id]).map((s) => s.id);
    try {
      await resetSections(ids);
      encoder.log(`Remise à zéro : ${ids.join(", ")}`, "success");
      status = { ok: true, msg: `${count} partie${count > 1 ? "s" : ""} remise${count > 1 ? "s" : ""} à zéro.` };
      selected = freshSelection();
      onDone?.();
      setTimeout(() => window.dispatchEvent(new Event("resize")), 10);
    } catch (e) {
      status = { ok: false, msg: `Erreur : ${e}` };
      encoder.log(`Erreur remise à zéro : ${e}`, "error");
    } finally {
      busy = false;
    }
  }
</script>

<ServiceGrid>
  <ServicePanel title="Une ou plusieurs parties" note="Elles reviennent aux valeurs d'origine. Le reste de la configuration n'est pas touché.">
    <div class="parts">
      {#each RESET_SECTIONS as s (s.id)}
        {@const warn = s.hint && selected[s.id]}
        <label>
          <input type="checkbox" bind:checked={selected[s.id]} disabled={locked} onchange={() => (confirm = false)} />
          <span>{s.label}<small class:warn>{warn ? s.hint : s.desc}</small></span>
        </label>
      {/each}
    </div>
    <p class={["status", status && !status.ok && "bad"]} role="status">{locked && !busy ? "Indisponible pendant un encodage ou une extraction." : (status?.msg ?? "")}</p>
    <div class="end">
      <Button variant={confirm ? "danger" : "secondary"} onclick={run} disabled={count === 0 || locked}>
        {busy ? "Réinitialisation…" : confirm ? `Confirmer : remettre à zéro (${count}) ?` : `Réinitialiser la sélection (${count})`}
      </Button>
      <Button variant="ghost" onclick={() => setAll(true)}>Tout cocher</Button>
      <Button variant="ghost" onclick={() => setAll(false)}>Tout décocher</Button>
    </div>
  </ServicePanel>

  <ServiceGrid cols="stack">
    <ServicePanel title="L'apparence seulement" note="Taille, densité, arrondi, polices, couleurs d'état et les réglages de Paramètres › Animations.">
      <div class="end"><Button variant="secondary" onclick={() => appearance.reset()}>Réinitialiser l'apparence</Button></div>
    </ServicePanel>
    <ServicePanel title="Toute l'application"
      note="Réglages, préréglages, raccourcis, apparence, Discord y compris le token, listes de nommage et chemins. L'historique et les statistiques sont conservés. RenCodeX redémarre ensuite.">
      <div class="end">
        <Button variant={confirmReset ? "danger" : "secondary"} onclick={onReset} disabled={encoder.encoding || encoder.extractingSubs || resetting}
          aria-label={confirmReset ? "Confirmer la remise à zéro complète" : "Remettre toute l'application à zéro"}>
          {resetting ? "Remise à zéro…" : confirmReset ? "Confirmer : tout remettre à zéro et redémarrer ?" : "Tout réinitialiser…"}
        </Button>
      </div>
    </ServicePanel>
  </ServiceGrid>
</ServiceGrid>

<style>
  .parts { flex: 1 0 auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(calc(var(--ctl-h-lg) * 6), 1fr)); align-content: start; gap: var(--sp-5) var(--sp-6); margin-top: var(--sp-4); padding-top: var(--sp-5); border-top: 1px solid var(--color-border); }
  label { display: flex; align-items: flex-start; gap: var(--sp-4); font-size: var(--fs-body-lg); line-height: 1.42; color: var(--color-text); }
  input { flex: none; width: 16px; height: 16px; margin: var(--sp-1) 0 0; accent-color: var(--color-accent-fill); }
  small { display: block; font-size: var(--fs-xs); color: var(--color-subtext); }
  small.warn { color: var(--color-warning); }
  .status { min-height: 1.42em; margin: var(--sp-5) 0 0; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .status.bad { color: var(--color-danger); }
  .end { display: flex; flex-wrap: wrap; gap: var(--sp-3); padding-top: var(--sp-5); }
</style>

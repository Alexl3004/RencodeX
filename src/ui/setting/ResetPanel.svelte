<script lang="ts">
  // ResetPanel.svelte — remise à zéro d'une ou plusieurs parties de l'application.
  import { RotateCcw, ChevronDown, ChevronRight } from "@lucide/svelte";
  import { Button, SettingRow } from "$components/base";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { RESET_SECTIONS } from "$lib/stores/prefs/resetModel";
  import { resetSections } from "$lib/stores/prefs/resetApp";

  interface Props {
    /** Appelé après une remise à zéro réussie (ex. recharger l'écran Paramètres). */
    onDone?: () => void;
  }
  let { onDone }: Props = $props();

  const freshSelection = () => Object.fromEntries(RESET_SECTIONS.map((s) => [s.id, s.defaultChecked]));

  let open = $state(false);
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

<!-- Lignes à poser dans un <SettingGroup> (sans marges). -->
<SettingRow
  title="Réinitialiser une partie"
  description="Choisissez ce qui doit revenir aux valeurs d'origine. Le reste de la configuration n'est pas touché."
>
  <Button variant="secondary" aria-expanded={open} aria-controls="reset-parts-body" onclick={() => (open = !open)}>
    {#if open}<ChevronDown class="w-3.5 h-3.5 shrink-0" />{:else}<ChevronRight class="w-3.5 h-3.5 shrink-0" />{/if}
    {open ? "Masquer" : "Choisir…"}
  </Button>
</SettingRow>

{#if open}
  {#each RESET_SECTIONS as s (s.id)}
    <SettingRow title={s.label} for="reset-{s.id}" description={s.hint && selected[s.id] ? `${s.desc} — ${s.hint}` : s.desc} descriptionTone={s.hint && selected[s.id] ? "warn" : "default"} disabled={locked}>
      <input id="reset-{s.id}" type="checkbox" class="reset-check" bind:checked={selected[s.id]} disabled={locked} onchange={() => (confirm = false)} />
    </SettingRow>
  {/each}

  <SettingRow
    title="Réinitialiser la sélection"
    description={locked && !busy ? "Indisponible pendant un encodage ou une extraction." : status ? status.msg : `${count} partie${count > 1 ? "s" : ""} sélectionnée${count > 1 ? "s" : ""}.`}
    descriptionTone={status && !status.ok ? "warn" : "default"}
    id="reset-parts-body"
  >
    <Button variant="ghost" size="sm" onclick={() => setAll(true)}>Tout cocher</Button>
    <Button variant="ghost" size="sm" onclick={() => setAll(false)}>Tout décocher</Button>
    <Button variant={confirm ? "danger" : "default"} onclick={run} disabled={count === 0 || locked}>
      <RotateCcw class="w-3.5 h-3.5 shrink-0" />
      {#if busy}
        Réinitialisation…
      {:else if confirm}
        Confirmer : remettre à zéro ({count}) ?
      {:else}
        Réinitialiser la sélection ({count})
      {/if}
    </Button>
  </SettingRow>
{/if}

<style>
  .reset-check { accent-color: var(--color-accent); width: 14px; height: 14px; cursor: pointer; }
</style>

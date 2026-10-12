<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import { Ban, Clapperboard, ListFilter } from "@lucide/svelte";
  import AutoPresetRules from "./AutoPresetRules.svelte";
  import ContentKindProfiles from "./ContentKindProfiles.svelte";

  type Mode = "none" | "profiles" | "rules";

  let mode = $derived(encoder.assignMode as Mode);

  const MODES: { id: Mode; label: string; hint: string; icon: typeof Ban }[] = [
    { id: "none",     label: "Aucune",          hint: "Préréglage fixe pour tous les fichiers", icon: Ban },
    { id: "profiles", label: "Type de contenu", hint: "Film, série ou animé",                   icon: Clapperboard },
    { id: "rules",    label: "Source",          hint: "Résolution, codec vidéo ou audio",       icon: ListFilter },
  ];

  const pick = (m: Mode) => { if (m !== mode) encoder.setAssignMode(m); };

  /** Flèches gauche / droite : passe au mode voisin (comportement d'un groupe radio). */
  function onKey(e: KeyboardEvent, i: number) {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = MODES[(i + d + MODES.length) % MODES.length];
    pick(next.id);
    queueMicrotask(() => document.querySelector<HTMLElement>(`[data-assign="${next.id}"]`)?.focus());
  }
</script>

<section class="assign" aria-labelledby="assign-title">
  <div class="head">
    <h3 id="assign-title" class="title">Attribution automatique</h3>
    <p class="desc">Choisit le préréglage de chaque nouveau fichier. Un préréglage choisi à la main n'est jamais remplacé.</p>
  </div>

  <div class="seg" role="radiogroup" aria-label="Méthode d'attribution">
    {#each MODES as m, i (m.id)}
      {@const Icon = m.icon}
      <button
        type="button"
        role="radio"
        aria-checked={mode === m.id}
        tabindex={mode === m.id ? 0 : -1}
        data-assign={m.id}
        class="seg-btn"
        class:seg-btn--on={mode === m.id}
        onclick={() => pick(m.id)}
        onkeydown={(e) => onKey(e, i)}
      >
        <span class="seg-top"><Icon size={14} aria-hidden="true" /><span class="seg-label">{m.label}</span></span>
        <span class="seg-hint">{m.hint}</span>
      </button>
    {/each}
  </div>

  {#if mode !== "none"}
    <div class="panel">
      {#if mode === "profiles"}
        <ContentKindProfiles />
      {:else}
        <AutoPresetRules />
      {/if}
    </div>
  {/if}
</section>

<style>
  .assign { display: flex; flex-direction: column; margin: 0 0 24px; min-width: 0; }
  .head { margin: 0 0 10px; }
  .title { margin: 0 0 2px; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .desc { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext2); }

  /* Sélecteur segmenté : un seul choix, toujours visible. */
  .seg {
    display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));
    border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-panel);
    overflow: hidden;
  }
  .seg-btn {
    display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 0;
    padding: 9px 12px; border: none; background: transparent; color: var(--color-subtext);
    text-align: left; cursor: pointer;
    transition: background calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1));
  }
  .seg-btn + .seg-btn { border-left: 1px solid var(--color-border); }
  .seg-btn:hover:not(.seg-btn--on) { background: color-mix(in srgb, var(--color-text) 5%, transparent); color: var(--color-text); }
  .seg-btn:focus-visible { outline: 2px solid var(--color-accent); outline-offset: -2px; }
  .seg-btn--on { background: color-mix(in srgb, var(--color-accent) 10%, var(--color-panel)); color: var(--color-accent); }
  .seg-top { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; }
  .seg-label { font-size: var(--fs-xs); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .seg-hint {
    max-width: 100%; font-size: var(--fs-2xs); line-height: 1.35; color: var(--color-subtext2);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }

  /* Détail du mode choisi, collé au sélecteur. */
  .panel { margin-top: 10px; }

  @media (max-width: 560px) {
    .seg { grid-template-columns: 1fr; }
    .seg-btn + .seg-btn { border-left: none; border-top: 1px solid var(--color-border); }
  }
</style>
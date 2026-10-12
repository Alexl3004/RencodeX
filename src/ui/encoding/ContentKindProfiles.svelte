<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import { Clapperboard, RotateCcw, Sparkles, Tv, TriangleAlert } from "@lucide/svelte";
  import { CONTENT_KINDS, CONTENT_KIND_LABELS } from "$lib/stores/encoding/contentProfiles";
  import type { MediaKind } from "$lib/stores/types";

  let profiles = $derived(encoder.contentProfiles);
  let presets = $derived(encoder.allEncodePresets());
  let hasAny = $derived(Object.keys(profiles).length > 0);

  const presetExists = (id: string | undefined) => !!id && presets.some((p) => p.id === id);

  function onPick(kind: MediaKind, value: string) {
    encoder.setContentProfile(kind, value || null);
  }
</script>

<section class="profiles" aria-labelledby="content-profiles-title">
  <div class="head">
    <h3 class="section-title" id="content-profiles-title">
      Profils par type de contenu
    </h3>

  </div>

  <p class="hint">
    Choisissez un préréglage par défaut pour chaque type. Le type est détecté automatiquement ; en cas d'erreur,
    corrigez-le par clic droit sur le fichier › Type de contenu.
  </p>

  <ul class="rows" aria-label="Préréglage par type de contenu">
    {#each CONTENT_KINDS as kind (kind)}
      {@const id = profiles[kind]}
      {@const missing = !!id && !presetExists(id)}
      <li class="row {missing ? 'row--warn' : ''}">
        <span class="kind">
          {#if kind === "anime"}<Sparkles size={14} aria-hidden="true" />
          {:else if kind === "series"}<Tv size={14} aria-hidden="true" />
          {:else}<Clapperboard size={14} aria-hidden="true" />{/if}
          {CONTENT_KIND_LABELS[kind]}
        </span>
        <span class="arrow" aria-hidden="true">→</span>
        <select
          class="sel {missing ? 'sel--missing' : ''}"
          value={id ?? ""}
          onchange={(e) => onPick(kind, e.currentTarget.value)}
          aria-label="Préréglage pour {CONTENT_KIND_LABELS[kind]}"
        >
          <option value="">Aucun profil</option>
          {#if missing}<option value={id}>⚠ Préréglage introuvable</option>{/if}
          {#each presets as p (p.id)}
            <option value={p.id}>{p.label}</option>
          {/each}
        </select>
        {#if missing}
          <span class="note"><TriangleAlert size={11} aria-hidden="true" /> Ce préréglage n'existe plus : profil ignoré.</span>
        {/if}
      </li>
    {/each}
  </ul>

  <div class="foot">
    {#if hasAny}
      <button type="button" class="link-btn" onclick={() => encoder.resetContentProfiles()}>
        <RotateCcw size={12} /> Retirer tous les profils
      </button>
    {/if}
  </div>
</section>

<style>
  .profiles { margin: 0; padding: 12px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: color-mix(in srgb, var(--color-text) 2%, transparent); display: flex; flex-direction: column; gap: 10px; min-width: 0; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 6px 10px; flex-wrap: wrap; }
  .section-title {
    display: flex; align-items: center; gap: 6px; margin: 0;
    font-family: var(--font-mono), monospace; font-size: var(--fs-xs); font-weight: 500; color: var(--color-subtext);
  }
  .hint { margin: 0; font-size: var(--fs-xs); line-height: 1.55; color: var(--color-subtext2); }

  .rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; transition: opacity calc(0.12s * var(--motion-scale, 1)); }
  .row {
    display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; padding: 7px 10px;
    border: 1px solid var(--color-border); border-left-width: 3px; border-radius: var(--radius-sm); background: var(--color-panel);
  }
  .row--warn { border-left-color: var(--color-warning, #d29922); }
  .kind { display: inline-flex; align-items: center; gap: 6px; min-width: 76px; font-size: var(--fs-xs); font-weight: 500; color: var(--color-text); }
  .arrow { color: var(--color-subtext2); font-size: var(--fs-sm); }
  .sel {
    flex: 1 1 200px; min-width: 0; padding: 4px 24px 4px 8px;
    font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); color: var(--color-text);
    background-color: var(--color-panel);
    background-image:
      linear-gradient(45deg, transparent 50%, var(--color-subtext) 50%),
      linear-gradient(135deg, var(--color-subtext) 50%, transparent 50%);
    background-position: calc(100% - 12px) 50%, calc(100% - 7px) 50%;
    background-size: 5px 5px, 5px 5px; background-repeat: no-repeat;
    border: 1px solid var(--color-border); border-radius: var(--radius-sm); outline: none; cursor: pointer;
    appearance: none; color-scheme: dark; text-overflow: ellipsis;
  }
  :global(.light) .sel { color-scheme: light; }
  .sel:hover { border-color: var(--color-subtext2); }
  .sel:focus-visible { border-color: var(--color-accent); }
  .sel option { background-color: var(--color-panel); color: var(--color-text); }
  .sel--missing { border-color: var(--color-warning, #d29922); color: var(--color-warning, #d29922); }
  .note { display: flex; align-items: center; gap: 5px; flex-basis: 100%; font-size: var(--fs-xs); color: var(--color-warning, #d29922); }

  .foot { display: flex; align-items: center; flex-wrap: wrap; justify-content: space-between; gap: 8px 12px; }
  .link-btn {
    display: inline-flex; align-items: center; gap: 4px; padding: 0; border: none; background: transparent;
    color: var(--color-subtext); font-size: var(--fs-xs); cursor: pointer;
  }
  .link-btn:hover { color: var(--color-text); }
</style>

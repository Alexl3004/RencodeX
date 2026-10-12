<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import { Clapperboard, RotateCcw, Sparkles, Tv, TriangleAlert } from "@lucide/svelte";
  import { CONTENT_KINDS, CONTENT_KIND_LABELS } from "$lib/stores/encoding/contentProfiles";
  import type { MediaKind } from "$lib/stores/types";

  let enabled = $derived(encoder.contentProfilesEnabled);
  let first = $derived(encoder.contentProfilesFirst);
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
    <h3 class="section-title" id="content-profiles-title">Profils par type de contenu</h3>

    <button
      type="button"
      class="master {enabled ? 'master--on' : ''}"
      role="switch"
      aria-checked={enabled}
      aria-label="Profils par type de contenu"
      onclick={() => encoder.setContentProfilesEnabled(!enabled)}
    >
      <span class="master-label">{enabled ? "Activés" : "Désactivés"}</span>
      <span class="pill"><span class="pill-thumb"></span></span>
    </button>
  </div>

  <p class="hint">
    Un préréglage par défaut pour les films, un autre pour les séries, un autre pour les animés.
    Indépendant des règles automatiques ci-dessus (qui regardent la source : résolution, codec).
    Le type est détecté automatiquement ; en cas d'erreur, clic droit sur le fichier › Type de contenu.
    Un préréglage choisi à la main n'est jamais remplacé.
  </p>

  {#if !enabled}
    <p class="notice" role="status">Profils désactivés : ils sont conservés mais ne s'appliquent pas.</p>
  {/if}

  <ul class="rows" class:rows--off={!enabled} aria-label="Préréglage par type de contenu">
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
          <option value="">Aucun (règles automatiques / réglages globaux)</option>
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
    <button
      type="button"
      class="switch-row"
      role="switch"
      aria-checked={first}
      onclick={() => encoder.setContentProfilesFirst(!first)}
      title="Quand un profil et une règle automatique proposent chacun un préréglage, lequel l'emporte"
    >
      <span class="mini-switch {first ? 'mini-switch--on' : ''}"><span class="mini-knob"></span></span>
      {first ? "Le profil passe avant les règles automatiques" : "Les règles automatiques passent avant le profil"}
    </button>

    {#if hasAny}
      <button type="button" class="link-btn" onclick={() => encoder.resetContentProfiles()}>
        <RotateCcw size={12} /> Retirer tous les profils
      </button>
    {/if}
  </div>
</section>

<style>
  .profiles { margin: 0 0 24px; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 6px 10px; flex-wrap: wrap; }
  .section-title {
    display: flex; align-items: center; gap: 6px; margin: 0;
    font-family: var(--font-mono), monospace; font-size: var(--fs-xs); font-weight: 500; color: var(--color-subtext);
  }
  .hint { margin: 0; font-size: var(--fs-xs); line-height: 1.55; color: var(--color-subtext2); }
  .notice {
    margin: 0; padding: 6px 10px; font-size: var(--fs-xs); color: var(--color-subtext);
    border-left: 3px solid var(--color-subtext2); border-radius: var(--radius-sm); background: var(--color-surface);
  }

  .master {
    display: inline-flex; align-items: center; gap: 8px; padding: 3px 4px 3px 10px;
    border: 1px solid var(--color-border); border-radius: 999px; background: var(--color-surface);
    color: var(--color-subtext); cursor: pointer; font-size: var(--fs-xs); font-weight: 500;
  }
  .master:hover { border-color: var(--color-subtext2); }
  .master--on {
    border-color: color-mix(in srgb, var(--color-accent) 45%, var(--color-border));
    background: color-mix(in srgb, var(--color-accent) 6%, var(--color-surface));
    color: var(--color-accent);
  }
  .pill { position: relative; width: 28px; height: 16px; border-radius: 999px; background: var(--color-border); transition: background calc(0.18s * var(--motion-scale, 1)); }
  .master--on .pill { background: var(--color-accent); }
  .pill-thumb {
    position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%;
    background: white; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25); transition: transform calc(0.18s * var(--motion-scale, 1));
  }
  .master--on .pill-thumb { transform: translateX(12px); }

  .rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; transition: opacity calc(0.12s * var(--motion-scale, 1)); }
  .rows--off { opacity: 0.55; }
  .row {
    display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; padding: 7px 10px;
    border: 1px solid var(--color-border); border-left-width: 3px; border-radius: var(--radius-sm); background: var(--color-surface);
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
  .switch-row {
    display: inline-flex; align-items: center; gap: 8px; padding: 0; border: none; background: transparent;
    color: var(--color-subtext); font-size: var(--fs-xs); cursor: pointer; text-align: left;
  }
  .switch-row:hover { color: var(--color-text); }
  .mini-switch { position: relative; width: 24px; height: 14px; border-radius: 999px; background: var(--color-border); flex-shrink: 0; transition: background calc(0.18s * var(--motion-scale, 1)); }
  .mini-switch--on { background: var(--color-accent); }
  .mini-knob { position: absolute; top: 2px; left: 2px; width: 10px; height: 10px; border-radius: 50%; background: white; transition: transform calc(0.18s * var(--motion-scale, 1)); }
  .mini-switch--on .mini-knob { transform: translateX(10px); }
  .link-btn {
    display: inline-flex; align-items: center; gap: 4px; padding: 0; border: none; background: transparent;
    color: var(--color-subtext); font-size: var(--fs-xs); cursor: pointer;
  }
  .link-btn:hover { color: var(--color-text); }
</style>

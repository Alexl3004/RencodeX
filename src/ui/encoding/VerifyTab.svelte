<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import { parseTolerance } from "$lib/stores/encoding/verify";
  import { SIZE_GUARD_OPTIONS } from "$lib/stores/encoding/sizeGuard";
  import { Info } from "@lucide/svelte";

  let enabled = $derived(encoder.verifyEnabled);
  let tolSecs = $derived(encoder.verifyDurationTolSecs);
  let tolPct  = $derived(encoder.verifyDurationTolPct);
  let sizeGuard = $derived(encoder.sizeGuardMode);
  let sizeGuardDesc = $derived(SIZE_GUARD_OPTIONS.find((o) => o.id === sizeGuard)?.desc ?? "");

  /** Saisie invalide (vide, négative…) : on ignore et on remet la valeur courante dans le champ. */
  function commit(e: Event, apply: (v: number) => void, current: number) {
    const input = e.currentTarget as HTMLInputElement;
    const v = parseTolerance(input.value);
    if (v === null) input.value = String(current);
    else apply(v);
  }
</script>

<section class="tab">
  <header class="head">
    <h2 class="title">Vérification</h2>
    <p class="desc">
      Contrôle chaque fichier produit : durée, nombre de pistes (vidéo, audio, sous-titres) et
      lecture par ffprobe sans erreur.
    </p>
  </header>

  <div class="card">
    <div class="field">
      <label class="sw-row">
        <span class="field-title">Vérifier chaque fichier après l'encodage</span>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Vérifier chaque fichier après l'encodage"
          class="toggle"
          class:on={enabled}
          onclick={() => encoder.setVerifyEnabled(!enabled)}
        ></button>
      </label>
      <span class="field-hint">Désactivée par défaut. Un badge OK / avertissement / échec s'affiche sur chaque fichier.</span>
    </div>

    <fieldset class="field" disabled={!enabled}>
      <legend class="field-title">Tolérance sur la durée</legend>
      <div class="tol">
        <label class="tol-item">
          <span>±</span>
          <input
            class="field-input num"
            type="number" min="0" step="0.5" inputmode="decimal"
            aria-label="Tolérance de durée en secondes"
            value={tolSecs}
            onchange={(e) => commit(e, (v) => encoder.setVerifyDurationTolSecs(v), tolSecs)}
          />
          <span>s</span>
        </label>
        <span class="or">ou</span>
        <label class="tol-item">
          <span>±</span>
          <input
            class="field-input num"
            type="number" min="0" step="0.1" inputmode="decimal"
            aria-label="Tolérance de durée en pourcentage de la source"
            value={tolPct}
            onchange={(e) => commit(e, (v) => encoder.setVerifyDurationTolPct(v), tolPct)}
          />
          <span>%</span>
        </label>
      </div>
      <p class="note">
        <Info class="w-3 h-3" />
        <span>Le plus large des deux s'applique (le % porte sur la durée de la source). Une valeur à 0 la neutralise.</span>
      </p>
    </fieldset>
  </div>

  <div class="card">
    <div class="field">
      <div class="field-head">
        <span class="field-title" id="size-guard-title">Taille de la sortie</span>
        <span class="field-hint">Garde-fou « sortie ≥ source »</span>
      </div>
      <div class="seg" role="radiogroup" aria-labelledby="size-guard-title">
        {#each SIZE_GUARD_OPTIONS as o (o.id)}
          <button
            type="button"
            role="radio"
            aria-checked={sizeGuard === o.id}
            class="seg-btn"
            class:seg-btn--on={sizeGuard === o.id}
            class:seg-btn--danger={sizeGuard === o.id && o.id === "discard"}
            onclick={() => encoder.setSizeGuardMode(o.id)}>{o.label}</button
          >
        {/each}
      </div>
      <p class="current">{sizeGuardDesc}</p>
      <p class="note">
        <Info class="w-3 h-3" />
        <span>
          Ne s'applique qu'au réencodage vidéo : une copie (remux) donne une taille voisine de la source,
          sans que ce soit un échec. Seule la sortie peut être supprimée, jamais la source ; un fichier
          supprimé est marqué « ignoré » et peut être relancé avec « Réessayer ».
        </span>
      </p>
    </div>
  </div>

  <p class="note">
    <Info class="w-3 h-3" />
    <span>
      Échec : fichier illisible, durée hors tolérance ou piste manquante. Avertissement : piste en trop,
      durée source inconnue ou ffprobe qui signale un souci mineur. La vérification n'affecte jamais
      l'encodage lui-même.
    </span>
  </p>
</section>

<style>
  .tab { padding: 24px 28px; max-width: 660px; display: flex; flex-direction: column; gap: 22px; }
  .head { padding-bottom: 2px; }
  .title { margin: 0 0 4px; font-size: var(--fs-lg); font-weight: 600; letter-spacing: -0.02em; color: var(--color-text); }
  .desc { margin: 0; font-size: var(--fs-sm); color: var(--color-subtext); }

  .card { display: flex; flex-direction: column; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); overflow: hidden; }
  .field { display: flex; flex-direction: column; gap: 7px; padding: 11px 14px; margin: 0; border: 0; min-width: 0; }
  .field + .field { border-top: 1px solid var(--color-border); }
  fieldset.field:disabled { opacity: 0.5; }
  .field-title { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); padding: 0; }
  .field-hint { font-size: var(--fs-xs); color: var(--color-subtext2); }

  .sw-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; cursor: pointer; }
  .tol { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .tol-item { display: inline-flex; align-items: center; gap: 6px; font-size: var(--fs-sm); color: var(--color-subtext); }
  .num { width: 5.5rem; padding: 4px 8px; }
  .or { font-size: var(--fs-xs); color: var(--color-subtext2); }

  .note { display: flex; align-items: flex-start; gap: 6px; margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext2); }
  .note :global(svg) { flex-shrink: 0; margin-top: 3px; }

  .field-head { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 2px 12px; }
  .seg { display: flex; width: 100%; border: 1px solid var(--color-border); border-radius: var(--radius-sm); overflow: hidden; background: var(--color-panel); }
  .seg-btn {
    flex: 1 1 0; min-width: 0; padding: 5px 10px; border: none; background: transparent; cursor: pointer;
    color: var(--color-subtext); font-size: var(--fs-xs); font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    transition: background calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1));
  }
  .seg-btn + .seg-btn { border-left: 1px solid var(--color-border); }
  .seg-btn:hover:not(.seg-btn--on) { color: var(--color-text); background: color-mix(in srgb, var(--color-text) 5%, transparent); }
  .seg-btn--on { color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 12%, var(--color-panel)); }
  .seg-btn--on.seg-btn--danger { color: var(--color-danger); background: color-mix(in srgb, var(--color-danger) 12%, var(--color-panel)); }
  .current { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .seg-btn:focus-visible { outline: 2px solid var(--color-accent); outline-offset: -2px; }
  @media (max-width: 560px) { .seg { flex-wrap: wrap; } .seg-btn { flex: 1 1 40%; } }

  :is(.toggle, .num):focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
</style>

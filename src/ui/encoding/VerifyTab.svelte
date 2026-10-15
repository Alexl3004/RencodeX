<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import { parseTolerance } from "$lib/stores/encoding/verify";
  import { Info } from "@lucide/svelte";

  let enabled = $derived(encoder.verifyEnabled);
  let tolSecs = $derived(encoder.verifyDurationTolSecs);
  let tolPct  = $derived(encoder.verifyDurationTolPct);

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

  :is(.toggle, .num):focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
</style>

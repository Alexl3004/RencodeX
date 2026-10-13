<!-- ToastSettings.svelte — Paramètres › Notifications.
     Position, durée, largeur, plafond et options. (Animations d'entrée / sortie, vitesse et
     « Suivre Windows » : Paramètres › Animations.)
     Même mécanique que AppearanceSection : appearance.setToast() assainit, applique et persiste
     (export/import de config « Thème & apparence » inclus). À rendre sous <AppearanceSection />. -->
<script lang="ts">
  import { RotateCcw, Play, BellRing } from "@lucide/svelte";
  import { appearance } from "$lib/stores/appearance/appearance.svelte";
  import { toasts } from "$lib/stores/app/toasts.svelte";
  import {
    TOAST_POSITIONS,
    type ToastPosition,
    type ToastDuration, type ToastWidth, type ToastMax,
  } from "$lib/stores/appearance/toastPrefsModel";

  const prefs = $derived(appearance.toast);

  const POS_LABEL: Record<ToastPosition, string> = {
    "top-left": "Haut gauche", "top-center": "Haut centre", "top-right": "Haut droite",
    "bottom-left": "Bas gauche", "bottom-center": "Bas centre", "bottom-right": "Bas droite",
  };
  const DURATIONS: { id: ToastDuration; label: string; hint: string }[] = [
    { id: "short", label: "Courte", hint: "≈ 2,5 s" }, { id: "normal", label: "Normale", hint: "≈ 4 s" }, { id: "long", label: "Longue", hint: "≈ 7 s" },
  ];
  const WIDTHS: { id: ToastWidth; label: string; hint: string }[] = [
    { id: "compact", label: "Compacte", hint: "320 px" }, { id: "normal", label: "Standard", hint: "380 px" }, { id: "large", label: "Large", hint: "460 px" },
  ];
  const MAXES: ToastMax[] = [3, 5, 8];

  // Les doublons (même type + message) sont fusionnés par le store : un compteur garantit
  // un NOUVEAU toast à chaque clic, donc une animation d'entrée rejouée.
  let n = 0;
  function preview() {
    toasts.info(`Aperçu de la notification (n° ${++n})`, { title: "Notification", duration: 3500 });
  }
  function testAll() {
    const k = ++n;
    toasts.success(`Opération réussie (n° ${k})`);
    toasts.info(`Information (n° ${k})`, { title: "Titre" });
    toasts.warn(`Attention, espace disque faible (n° ${k})`);
    toasts.error(`Échec de l'encodage (n° ${k})`, {
      duration: 8000,
      action: { label: "Réessayer", emphasis: "primary", onClick: () => {} },
    });
  }
</script>

<div class="ts">
  <p class="ts-desc">Les animations des bulles (entrée, sortie, vitesse) se règlent dans Paramètres › Animations.</p>

  <!-- Emplacement -->
  <div class="card">
    <h3 class="card-title">Emplacement</h3>
    <div class="opt">
      <span class="opt-label">Position</span>
      <div class="pos-frame">
        <div class="pos-chrome" aria-hidden="true"><i></i><i></i><i></i></div>
        <div class="pos-screen" role="radiogroup" aria-label="Position des notifications">
          {#each TOAST_POSITIONS as p}
            <button type="button" role="radio" aria-checked={prefs.position === p} aria-label={POS_LABEL[p]} title={POS_LABEL[p]}
              class="pos-cell pos-cell--{p}" class:pos-cell--on={prefs.position === p}
              onclick={() => appearance.setToast({ position: p })}>
              <span class="pos-bar"></span>
            </button>
          {/each}
        </div>
      </div>
      <p class="opt-hint"><strong class="opt-val">{POS_LABEL[prefs.position]}.</strong> En haut, les notifications s'affichent sous la barre de titre ; en bas, au-dessus du bandeau de progression.</p>
    </div>
  </div>

  <!-- Comportement -->
  <div class="card">
    <h3 class="card-title">Affichage</h3>

    <div class="opt">
      <span class="opt-label">Durée d'affichage</span>
      <div class="seg" role="group" aria-label="Durée d'affichage">
        {#each DURATIONS as o}
          <button type="button" class="seg-btn" class:seg-btn--on={prefs.duration === o.id} aria-pressed={prefs.duration === o.id}
            onclick={() => appearance.setToast({ duration: o.id })}>{o.label} <span class="seg-hint">{o.hint}</span></button>
        {/each}
      </div>
      <p class="opt-hint">Les erreurs et les notifications avec une action à confirmer (mise à jour) restent affichées jusqu'à fermeture.</p>
    </div>

    <div class="opt">
      <span class="opt-label">Largeur</span>
      <div class="seg" role="group" aria-label="Largeur">
        {#each WIDTHS as o}
          <button type="button" class="seg-btn" class:seg-btn--on={prefs.width === o.id} aria-pressed={prefs.width === o.id}
            onclick={() => appearance.setToast({ width: o.id })}>{o.label} <span class="seg-hint">{o.hint}</span></button>
        {/each}
      </div>
    </div>

    <div class="opt">
      <span class="opt-label">Notifications visibles en même temps</span>
      <div class="seg" role="group" aria-label="Nombre maximum de notifications">
        {#each MAXES as m}
          <button type="button" class="seg-btn" class:seg-btn--on={prefs.max === m} aria-pressed={prefs.max === m}
            onclick={() => appearance.setToast({ max: m })}>{m}</button>
        {/each}
      </div>
      <p class="opt-hint">Au-delà, la plus ancienne notification temporaire est retirée (jamais une erreur persistante tant qu'une autre peut l'être).</p>
    </div>
  </div>

  <!-- Options -->
  <div class="card">
    <h3 class="card-title">Options</h3>
    <label class="sw-row">
      <span class="sw-text">Afficher la barre de compte à rebours</span>
      <button type="button" role="switch" aria-checked={prefs.showProgress} aria-label="Afficher la barre de compte à rebours"
        class="toggle" class:on={prefs.showProgress}
        onclick={() => appearance.setToast({ showProgress: !prefs.showProgress })}></button>
    </label>
    <label class="sw-row">
      <span class="sw-text">Suspendre le compte à rebours au survol de la souris</span>
      <button type="button" role="switch" aria-checked={prefs.pauseOnHover} aria-label="Suspendre le compte à rebours au survol de la souris"
        class="toggle" class:on={prefs.pauseOnHover}
        onclick={() => appearance.setToast({ pauseOnHover: !prefs.pauseOnHover })}></button>
    </label>
    <label class="sw-row">
      <span class="sw-text">Filet coloré indiquant le type (succès, erreur…)</span>
      <button type="button" role="switch" aria-checked={prefs.accentBar} aria-label="Filet coloré indiquant le type"
        class="toggle" class:on={prefs.accentBar}
        onclick={() => appearance.setToast({ accentBar: !prefs.accentBar })}></button>
    </label>
  </div>

  <div class="ts-actions">
    <button type="button" class="act act--primary" onclick={preview}><Play size={12} /> Aperçu</button>
    <button type="button" class="act" onclick={testAll}><BellRing size={12} /> Tester les 4 types</button>
    <button type="button" class="act act--end" onclick={() => appearance.resetToast()}><RotateCcw size={12} /> Réinitialiser</button>
  </div>
</div>

<style>
  .ts { display: flex; flex-direction: column; gap: 16px; }
  .ts-desc { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }

  /* Cartes, comme les blocs de l'onglet Encodage. */
  .card { display: flex; flex-direction: column; padding: 18px 20px; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
  .card-title { display: flex; align-items: center; gap: 9px; margin: 0 0 14px; font-size: var(--fs-md); font-weight: 600; letter-spacing: -0.01em; color: var(--color-text); }
  .card-title::before { content: ""; width: 3px; height: 14px; border-radius: 1px; background: var(--color-accent); }
  .card > * + * { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--color-border); }
  .card > .card-title + * { margin-top: 0; padding-top: 0; border-top: 0; }

  /* Ligne : libellé + aide à gauche, contrôle à droite. */
  .opt { display: grid; grid-template-columns: minmax(170px, 1fr) minmax(0, auto); grid-template-areas: "label ctl" "hint ctl"; column-gap: 24px; row-gap: 3px; align-items: start; }
  .opt-label { grid-area: label; font-family: var(--font-ui), sans-serif; font-size: var(--fs-sm); font-weight: 500; line-height: 1.35; color: var(--color-text); }
  .opt-hint { grid-area: hint; margin: 0; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .opt-val { font-weight: 600; color: var(--color-text); }
  .opt > .seg, .opt > .pos-frame { grid-area: ctl; justify-self: end; }

  .seg { display: inline-flex; flex-wrap: wrap; justify-content: flex-end; gap: 2px; padding: 3px; background: var(--color-field, var(--color-surface)); border: 1px solid var(--color-border); border-radius: var(--radius-md); }
  .seg-btn {
    padding: 5px 12px; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); font-weight: 500; white-space: nowrap;
    color: var(--color-subtext); background: transparent; border: 1px solid transparent; border-radius: var(--radius-sm); cursor: pointer;
    transition: color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1)), border-color calc(0.12s * var(--motion-scale, 1));
  }
  .seg-btn:hover { color: var(--color-text); background: color-mix(in srgb, var(--color-accent) 8%, transparent); }
  .seg-btn--on, .seg-btn--on:hover { color: var(--color-text); background: color-mix(in srgb, var(--color-accent) 16%, var(--color-surface)); border-color: color-mix(in srgb, var(--color-accent) 45%, transparent); }
  .seg-hint { margin-left: 4px; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); opacity: 0.6; }

  /* Mini-fenêtre : 3 colonnes × 2 lignes, la barre figure la notification. */
  .pos-frame { width: 240px; overflow: hidden; background: var(--color-field, var(--color-surface)); border: 1px solid var(--color-border2); border-radius: var(--radius-md); }
  .pos-chrome { display: flex; gap: 4px; padding: 6px 8px; border-bottom: 1px solid var(--color-border); background: var(--color-panel, var(--color-surface)); }
  .pos-chrome i { width: 6px; height: 6px; border-radius: 50%; background: var(--color-muted); }
  .pos-screen { display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: repeat(2, 1fr); height: 108px; padding: 6px; gap: 4px; }
  .pos-cell {
    display: flex; padding: 4px; background: transparent; border: 1px dashed var(--color-border);
    border-radius: var(--radius-sm); cursor: pointer;
    transition: border-color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1));
  }
  .pos-cell:hover { border-color: var(--color-subtext2); }
  .pos-cell--on, .pos-cell--on:hover { border-style: solid; border-color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 10%, transparent); }
  .pos-bar { width: 72%; height: 9px; border-radius: 3px; background: var(--color-muted); }
  .pos-cell--on .pos-bar { background: var(--color-accent); }
  .pos-cell--top-left, .pos-cell--top-center, .pos-cell--top-right { align-items: flex-start; }
  .pos-cell--bottom-left, .pos-cell--bottom-center, .pos-cell--bottom-right { align-items: flex-end; }
  .pos-cell--top-left, .pos-cell--bottom-left { justify-content: flex-start; }
  .pos-cell--top-center, .pos-cell--bottom-center { justify-content: center; }
  .pos-cell--top-right, .pos-cell--bottom-right { justify-content: flex-end; }

  /* Interrupteurs (même composant .toggle que le reste de l'application). */
  .sw-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; cursor: pointer; }
  .sw-text { font-family: var(--font-ui), sans-serif; font-size: var(--fs-sm); color: var(--color-text); }

  .ts-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .act {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    padding: 6px 12px; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); font-weight: 500;
    color: var(--color-subtext); background: transparent;
    border: 1px solid var(--color-border); border-radius: var(--radius-sm); cursor: pointer;
    white-space: nowrap; transition: border-color calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1));
  }
  .act:hover { border-color: var(--color-accent); color: var(--color-text); background: color-mix(in srgb, var(--color-accent) 7%, transparent); }
  .act--primary { color: var(--color-text); border-color: color-mix(in srgb, var(--color-accent) 45%, var(--color-border)); background: color-mix(in srgb, var(--color-accent) 12%, transparent); }
  .act--end { margin-left: auto; }

  @media (max-width: 720px) {
    .opt { grid-template-columns: minmax(0, 1fr); grid-template-areas: "label" "hint" "ctl"; row-gap: 6px; }
    .opt > .seg, .opt > .pos-frame { justify-self: start; margin-top: 4px; }
    .seg { justify-content: flex-start; }
  }
</style>

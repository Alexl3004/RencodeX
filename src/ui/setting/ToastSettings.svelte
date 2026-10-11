<!-- ToastSettings.svelte — Paramètres › Interface › Notifications.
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
  <h3 class="ts-title">Notifications</h3>
  <p class="ts-desc">Position, durée et comportement des bulles de notification (succès, erreurs, avertissements…). Les animations se règlent dans Paramètres › Animations.</p>

  <!-- Position -->
  <div>
    <span class="ts-label">Position</span>
    <div class="pos-screen" role="radiogroup" aria-label="Position des notifications">
      {#each TOAST_POSITIONS as p}
        <button type="button" role="radio" aria-checked={prefs.position === p} aria-label={POS_LABEL[p]} title={POS_LABEL[p]}
          class="pos-cell pos-cell--{p}" class:pos-cell--on={prefs.position === p}
          onclick={() => appearance.setToast({ position: p })}>
          <span class="pos-bar"></span>
        </button>
      {/each}
    </div>
    <p class="ts-hint">{POS_LABEL[prefs.position]}. En haut, les notifications s'affichent sous la barre de titre ; en bas, au-dessus du bandeau de progression.</p>
  </div>

  <!-- Comportement -->
  <div>
    <span class="ts-label">Durée d'affichage</span>
    <div class="seg" role="group" aria-label="Durée d'affichage">
      {#each DURATIONS as o}
        <button type="button" class="seg-btn" class:seg-btn--on={prefs.duration === o.id} aria-pressed={prefs.duration === o.id}
          onclick={() => appearance.setToast({ duration: o.id })}>{o.label} <span class="seg-hint">{o.hint}</span></button>
      {/each}
    </div>
    <p class="ts-hint">Les erreurs et les notifications avec une action à confirmer (mise à jour) restent affichées jusqu'à fermeture.</p>
  </div>

  <div>
    <span class="ts-label">Largeur</span>
    <div class="seg" role="group" aria-label="Largeur">
      {#each WIDTHS as o}
        <button type="button" class="seg-btn" class:seg-btn--on={prefs.width === o.id} aria-pressed={prefs.width === o.id}
          onclick={() => appearance.setToast({ width: o.id })}>{o.label} <span class="seg-hint">{o.hint}</span></button>
      {/each}
    </div>
  </div>

  <div>
    <span class="ts-label">Notifications visibles en même temps</span>
    <div class="seg" role="group" aria-label="Nombre maximum de notifications">
      {#each MAXES as m}
        <button type="button" class="seg-btn" class:seg-btn--on={prefs.max === m} aria-pressed={prefs.max === m}
          onclick={() => appearance.setToast({ max: m })}>{m}</button>
      {/each}
    </div>
    <p class="ts-hint">Au-delà, la plus ancienne notification temporaire est retirée (jamais une erreur persistante tant qu'une autre peut l'être).</p>
  </div>

  <div class="checks">
    <label class="check"><input type="checkbox" checked={prefs.showProgress}
      onchange={(e) => appearance.setToast({ showProgress: e.currentTarget.checked })} />
      Afficher la barre de compte à rebours</label>
    <label class="check"><input type="checkbox" checked={prefs.pauseOnHover}
      onchange={(e) => appearance.setToast({ pauseOnHover: e.currentTarget.checked })} />
      Suspendre le compte à rebours au survol de la souris</label>
    <label class="check"><input type="checkbox" checked={prefs.accentBar}
      onchange={(e) => appearance.setToast({ accentBar: e.currentTarget.checked })} />
      Filet coloré indiquant le type (succès, erreur…)</label>
  </div>

  <div class="ts-actions">
    <button type="button" class="act" onclick={preview}><Play size={12} /> Aperçu</button>
    <button type="button" class="act" onclick={testAll}><BellRing size={12} /> Tester les 4 types</button>
    <button type="button" class="act" onclick={() => appearance.resetToast()}><RotateCcw size={12} /> Réinitialiser</button>
  </div>
</div>

<style>
  .ts { display: flex; flex-direction: column; gap: 20px; padding-top: 20px; border-top: 1px solid var(--color-border); }
  .ts-title { margin: 0; font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .ts-desc  { margin: -12px 0 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .ts-label { display: block; margin-bottom: 6px; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext); }
  .ts-hint  { margin: 6px 0 0; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); opacity: 0.8; }


  .seg { display: flex; flex-wrap: wrap; gap: 6px; }
  .seg-btn {
    padding: 6px 10px; font-family: var(--font-mono), monospace; font-size: var(--fs-xs);
    color: var(--color-subtext); background: var(--color-surface);
    border: 1px solid var(--color-border); border-radius: var(--radius-sm); cursor: pointer;
    transition: border-color calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1));
  }
  .seg-btn:hover { border-color: var(--color-accent); color: var(--color-text); }
  .seg-btn--on { color: var(--color-text); border-color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 12%, var(--color-surface)); }
  .seg-hint { margin-left: 4px; opacity: 0.6; }

  /* Mini-écran : 3 colonnes × 2 lignes, la barre figure le toast. */
  .pos-screen {
    display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: repeat(2, 1fr);
    width: 200px; height: 112px; padding: 6px; gap: 4px;
    background: var(--color-field, var(--color-surface)); border: 1px solid var(--color-border2); border-radius: var(--radius-md);
  }
  .pos-cell {
    display: flex; padding: 4px; background: transparent; border: 1px dashed var(--color-border);
    border-radius: var(--radius-sm); cursor: pointer; transition: border-color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1));
  }
  .pos-cell:hover { border-color: var(--color-accent); }
  .pos-cell--on { border-style: solid; border-color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 10%, transparent); }
  .pos-bar { width: 70%; height: 10px; border-radius: 2px; background: var(--color-muted); }
  .pos-cell--on .pos-bar { background: var(--color-accent); }
  .pos-cell--top-left, .pos-cell--top-center, .pos-cell--top-right { align-items: flex-start; }
  .pos-cell--bottom-left, .pos-cell--bottom-center, .pos-cell--bottom-right { align-items: flex-end; }
  .pos-cell--top-left, .pos-cell--bottom-left { justify-content: flex-start; }
  .pos-cell--top-center, .pos-cell--bottom-center { justify-content: center; }
  .pos-cell--top-right, .pos-cell--bottom-right { justify-content: flex-end; }

  .checks { display: flex; flex-direction: column; gap: 8px; }
  .check { display: inline-flex; align-items: center; gap: 8px; font-size: var(--fs-xs); color: var(--color-subtext); cursor: pointer; }
  .check input { accent-color: var(--color-accent); }

  .ts-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .act {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    padding: 6px 10px; font-family: var(--font-mono), monospace; font-size: var(--fs-xs);
    color: var(--color-subtext); background: transparent;
    border: 1px solid var(--color-border); border-radius: var(--radius-sm); cursor: pointer;
    white-space: nowrap; transition: border-color calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1));
  }
  .act:hover { border-color: var(--color-accent); color: var(--color-text); }
</style>

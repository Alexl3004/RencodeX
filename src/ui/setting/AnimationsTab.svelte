<!-- AnimationsTab.svelte — Paramètres › Animations.
     « Mouvement » s'applique à TOUTE l'application (transitions CSS, indicateurs, barres de progression,
     défilement, notifications) : Windows « Effets d'animation » désactivé → prefers-reduced-motion, que l'app
     respecte (« Suivre Windows ») ou ignore (« Toujours animer »). Voir app.css et $lib/motion.
     Les animations d'entrée / sortie / vitesse ne concernent que les notifications. -->
<script lang="ts">
  import { Play } from "@lucide/svelte";
  import { appearance } from "$lib/stores/appearance/appearance.svelte";
  import { toasts } from "$lib/stores/app/toasts.svelte";
  import {
    TOAST_ENTER_ANIMS, TOAST_EXIT_ANIMS,
    type ToastEnterAnim, type ToastExitAnim, type ToastSpeed,
  } from "$lib/stores/appearance/toastPrefsModel";

  const prefs = $derived(appearance.toast);

  // Windows « Effets d'animation » désactivé → prefers-reduced-motion : les animations sont coupées.
  let osReduced = $state(false);
  $effect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    osReduced = mq.matches;
    const h = () => { osReduced = mq.matches; };
    mq.addEventListener("change", h);
    return () => mq.removeEventListener("change", h);
  });

  const ENTER_LABEL: Record<ToastEnterAnim, string> = {
    none: "Aucune", fade: "Fondu", slide: "Glissement", rise: "Montée", scale: "Zoom", pop: "Rebond", blur: "Flou",
  };
  const EXIT_LABEL: Record<ToastExitAnim, string> = {
    none: "Aucune", fade: "Fondu", slide: "Glissement", scale: "Réduction", blur: "Flou", swipe: "Balayage",
  };
  const SPEEDS: { id: ToastSpeed; label: string; hint: string }[] = [
    { id: "fast", label: "Rapide", hint: "×0,6" }, { id: "normal", label: "Normale", hint: "×1" }, { id: "slow", label: "Lente", hint: "×1,6" },
  ];

  // Les doublons (même type + message) sont fusionnés par le store : un compteur garantit
  // un NOUVEAU toast à chaque clic, donc une animation d'entrée rejouée.
  let n = 0;
  function preview() {
    toasts.info(`Aperçu de l'animation (n° ${++n})`, { title: "Notification", duration: 3500 });
  }
</script>

<section class="content-section">
  <header class="section-header">
    <div>
      <h2 class="section-title">Animations</h2>
      <p class="section-desc">Mouvement de l'interface et animations des notifications.</p>
    </div>
  </header>

  <!-- Mouvement : toute l'application -->
  <div class="group">
    <h3 class="group-title">Mouvement</h3>
    <p class="group-desc">
      S'applique à toute l'application : transitions, survols, indicateurs et barres de progression,
      défilement et notifications.
    </p>
    <div class="seg" role="group" aria-label="Mouvement">
      <button type="button" class="seg-btn" class:seg-btn--on={appearance.motion === "system"} aria-pressed={appearance.motion === "system"}
        onclick={() => appearance.setMotion("system")}>Suivre Windows</button>
      <button type="button" class="seg-btn" class:seg-btn--on={appearance.motion === "always"} aria-pressed={appearance.motion === "always"}
        onclick={() => { appearance.setMotion("always"); preview(); }}>Toujours animer</button>
    </div>
    <p class="hint">
      État de Windows : animations {osReduced ? "désactivées" : "activées"}.
    </p>
    {#if osReduced && appearance.motion === "system"}
      <p class="warn" role="status">
        Windows désactive actuellement les animations (Paramètres › Accessibilité › Effets visuels › Effets d'animation) :
        toute l'application est donc sans animation. Choisissez « Toujours animer » pour les activer malgré ce réglage.
      </p>
    {:else}
      <p class="hint">« Suivre Windows » coupe toutes les animations si Windows est réglé sur « Réduire les animations ».</p>
    {/if}
  </div>

  <!-- Animations des notifications -->
  <div class="group group--ruled">
    <h3 class="group-title">Animations des notifications</h3>

    <div>
      <span class="label">Animation d'entrée</span>
      <div class="seg" role="group" aria-label="Animation d'entrée">
        {#each TOAST_ENTER_ANIMS as a}
          <button type="button" class="seg-btn" class:seg-btn--on={prefs.enter === a} aria-pressed={prefs.enter === a}
            onclick={() => { appearance.setToast({ enter: a }); preview(); }}>{ENTER_LABEL[a]}</button>
        {/each}
      </div>
    </div>

    <div>
      <span class="label">Animation de sortie</span>
      <div class="seg" role="group" aria-label="Animation de sortie">
        {#each TOAST_EXIT_ANIMS as a}
          <button type="button" class="seg-btn" class:seg-btn--on={prefs.exit === a} aria-pressed={prefs.exit === a}
            onclick={() => { appearance.setToast({ exit: a }); preview(); }}>{EXIT_LABEL[a]}</button>
        {/each}
      </div>
    </div>

    <div>
      <span class="label">Vitesse des animations</span>
      <div class="seg" role="group" aria-label="Vitesse des animations">
        {#each SPEEDS as o}
          <button type="button" class="seg-btn" class:seg-btn--on={prefs.speed === o.id} aria-pressed={prefs.speed === o.id}
            onclick={() => { appearance.setToast({ speed: o.id }); preview(); }}>{o.label} <span class="seg-hint">{o.hint}</span></button>
        {/each}
      </div>
    </div>

    <div>
      <button type="button" class="act" onclick={preview}><Play size={12} /> Aperçu</button>
    </div>
  </div>
</section>

<style>
  .content-section { padding: 28px 32px; display: flex; flex-direction: column; gap: 20px; }
  .section-header {
    display: flex; align-items: flex-start; justify-content: space-between; gap: 16px;
    margin-bottom: 4px; padding-bottom: 20px; border-bottom: 1px solid var(--color-border);
  }
  .section-title { font-size: var(--fs-lg); font-weight: 600; color: var(--color-text); letter-spacing: -0.02em; margin: 0 0 6px; }
  .section-desc { font-size: var(--fs-sm); color: var(--color-subtext); line-height: 1.6; max-width: 380px; margin: 0; }

  .group { display: flex; flex-direction: column; gap: 14px; }
  .group--ruled { padding-top: 20px; border-top: 1px solid var(--color-border); }
  .group-title { margin: 0; font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .group-desc { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .label { display: block; margin-bottom: 6px; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext); }
  .hint { margin: 0; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); opacity: 0.8; }
  .warn { margin: 0; padding: 8px 10px; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-text); background: color-mix(in srgb, var(--color-warning) 12%, var(--color-surface)); border: 1px solid color-mix(in srgb, var(--color-warning) 45%, var(--color-border)); border-radius: var(--radius-sm); }

  .seg { display: flex; flex-wrap: wrap; gap: 6px; }
  .seg-btn {
    padding: 6px 10px; font-family: var(--font-mono), monospace; font-size: var(--fs-xs);
    color: var(--color-subtext); background: var(--color-surface);
    border: 1px solid var(--color-border); border-radius: var(--radius-sm); cursor: pointer;
    transition: border-color 0.12s, color 0.12s, background 0.12s;
  }
  .seg-btn:hover { border-color: var(--color-accent); color: var(--color-text); }
  .seg-btn--on { color: var(--color-text); border-color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 12%, var(--color-surface)); }
  .seg-hint { margin-left: 4px; opacity: 0.6; }

  .act {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    padding: 6px 10px; font-family: var(--font-mono), monospace; font-size: var(--fs-xs);
    color: var(--color-subtext); background: transparent;
    border: 1px solid var(--color-border); border-radius: var(--radius-sm); cursor: pointer;
    white-space: nowrap; transition: border-color 0.12s, color 0.12s;
  }
  .act:hover { border-color: var(--color-accent); color: var(--color-text); }
</style>

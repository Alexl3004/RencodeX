<script lang="ts">
  import { RotateCcw } from "@lucide/svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import AppearanceSection from "./AppearanceSection.svelte";
  import ThemePicker from "./ThemePicker.svelte";
  import ResetPanel from "./ResetPanel.svelte";

  type SavedConfig = {
    nav_layout: "vertical" | "horizontal";
    inner_nav_layout: "vertical" | "horizontal";
  };

  let {
    form,
    confirmReset,
    resetting = false,
    onReset,
    onResetPartDone,
    onSave,
  }: {
    form: SavedConfig;
    confirmReset: boolean;
    /** Remise à zéro totale en cours (redémarrage imminent). */
    resetting?: boolean;
    onReset: () => void;
    /** Une ou plusieurs parties viennent d'être remises à zéro : recharger l'écran. */
    onResetPartDone?: () => void;
    onSave: () => void;
  } = $props();
</script>

<section class="content-section">
  <header class="section-header">
    <div>
      <h2 class="section-title">Interface</h2>
      <p class="section-desc">Personnalisez l'apparence de l'application.</p>
    </div>
  </header>

  <!-- Thème -->
  <div class="group">
    <h3 class="group-title">Thème</h3>
    <p class="group-desc">Cliquez sur un thème pour l'appliquer. Le menu « ⋯ » de chaque carte permet de le modifier, le dupliquer ou le supprimer.</p>
    <ThemePicker />
  </div>

  <!-- Navigation -->
  <div class="group group--ruled">
    <h3 class="group-title">Navigation</h3>
    <div class="group-body">
  <!-- Navigation globale -->
  <div>
    <span class="field-label">Navigation globale</span>
    <p class="field-hint">
      Disposition de la barre de navigation principale de l'application.
    </p>
    <div class="flex gap-2">
      <button
        type="button"
        onclick={() => {
          form.nav_layout = "vertical";
          encoder.navLayout = "vertical";
          onSave();
        }}
        class="layout-btn {form.nav_layout === 'vertical'
          ? 'layout-btn--active'
          : ''}"
        aria-pressed={form.nav_layout === "vertical"}
      >
        <svg
          width="36"
          height="28"
          viewBox="0 0 36 28"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <rect
            x="0.5"
            y="0.5"
            width="35"
            height="27"
            rx="3.5"
            stroke="currentColor"
            stroke-opacity="0.3"
          />
          <rect
            x="2"
            y="2"
            width="8"
            height="24"
            rx="2"
            fill="currentColor"
            fill-opacity="0.15"
          />
          <rect
            x="3"
            y="4"
            width="6"
            height="2"
            rx="1"
            fill="currentColor"
            fill-opacity="0.5"
          />
          <rect
            x="3"
            y="8"
            width="6"
            height="2"
            rx="1"
            fill="currentColor"
            fill-opacity="0.5"
          />
          <rect
            x="3"
            y="12"
            width="6"
            height="2"
            rx="1"
            fill="currentColor"
            fill-opacity="0.5"
          />
        </svg>
        <span>Verticale</span>
      </button>
      <button
        type="button"
        onclick={() => {
          form.nav_layout = "horizontal";
          encoder.navLayout = "horizontal";
          onSave();
        }}
        class="layout-btn {form.nav_layout === 'horizontal'
          ? 'layout-btn--active'
          : ''}"
        aria-pressed={form.nav_layout === "horizontal"}
      >
        <svg
          width="36"
          height="28"
          viewBox="0 0 36 28"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <rect
            x="0.5"
            y="0.5"
            width="35"
            height="27"
            rx="3.5"
            stroke="currentColor"
            stroke-opacity="0.3"
          />
          <rect
            x="2"
            y="2"
            width="32"
            height="7"
            rx="2"
            fill="currentColor"
            fill-opacity="0.15"
          />
          <rect
            x="4"
            y="3.5"
            width="5"
            height="2"
            rx="1"
            fill="currentColor"
            fill-opacity="0.5"
          />
          <rect
            x="11"
            y="3.5"
            width="5"
            height="2"
            rx="1"
            fill="currentColor"
            fill-opacity="0.5"
          />
          <rect
            x="18"
            y="3.5"
            width="5"
            height="2"
            rx="1"
            fill="currentColor"
            fill-opacity="0.5"
          />
        </svg>
        <span>Horizontale</span>
      </button>
    </div>
  </div>

  <!-- Navigation interne -->
  <div>
    <span class="field-label">Navigation des pages</span>
    <p class="field-hint">
      Disposition des menus de navigation dans chaque page (Encodage, Renommage,
      etc.).
    </p>
    <div class="flex gap-2">
      <button
        type="button"
        onclick={() => {
          form.inner_nav_layout = "vertical";
          encoder.innerNavLayout = "vertical";
          onSave();
        }}
        class="layout-btn {form.inner_nav_layout === 'vertical'
          ? 'layout-btn--active'
          : ''}"
        aria-pressed={form.inner_nav_layout === "vertical"}
      >
        <svg
          width="36"
          height="28"
          viewBox="0 0 36 28"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <rect
            x="0.5"
            y="0.5"
            width="35"
            height="27"
            rx="3.5"
            stroke="currentColor"
            stroke-opacity="0.3"
          />
          <rect
            x="2"
            y="2"
            width="8"
            height="24"
            rx="2"
            fill="currentColor"
            fill-opacity="0.15"
          />
          <rect
            x="3"
            y="4"
            width="6"
            height="2"
            rx="1"
            fill="currentColor"
            fill-opacity="0.5"
          />
          <rect
            x="3"
            y="8"
            width="6"
            height="2"
            rx="1"
            fill="currentColor"
            fill-opacity="0.5"
          />
          <rect
            x="3"
            y="12"
            width="6"
            height="2"
            rx="1"
            fill="currentColor"
            fill-opacity="0.5"
          />
        </svg>
        <span>Verticale</span>
      </button>
      <button
        type="button"
        onclick={() => {
          form.inner_nav_layout = "horizontal";
          encoder.innerNavLayout = "horizontal";
          onSave();
        }}
        class="layout-btn {form.inner_nav_layout === 'horizontal'
          ? 'layout-btn--active'
          : ''}"
        aria-pressed={form.inner_nav_layout === "horizontal"}
      >
        <svg
          width="36"
          height="28"
          viewBox="0 0 36 28"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <rect
            x="0.5"
            y="0.5"
            width="35"
            height="27"
            rx="3.5"
            stroke="currentColor"
            stroke-opacity="0.3"
          />
          <rect
            x="2"
            y="2"
            width="32"
            height="7"
            rx="2"
            fill="currentColor"
            fill-opacity="0.15"
          />
          <rect
            x="4"
            y="3.5"
            width="5"
            height="2"
            rx="1"
            fill="currentColor"
            fill-opacity="0.5"
          />
          <rect
            x="11"
            y="3.5"
            width="5"
            height="2"
            rx="1"
            fill="currentColor"
            fill-opacity="0.5"
          />
          <rect
            x="18"
            y="3.5"
            width="5"
            height="2"
            rx="1"
            fill="currentColor"
            fill-opacity="0.5"
          />
        </svg>
        <span>Horizontale</span>
      </button>
    </div>
  </div>
    </div>
  </div>

  <AppearanceSection />

  <!-- Remise à zéro : par parties, ou totale (redémarre l'application) -->
  <ResetPanel onDone={onResetPartDone} />

  <button
    onclick={onReset}
    disabled={encoder.encoding || encoder.extractingSubs || resetting}
    class="w-full btn font-mono text-[length:var(--fs-xs)] justify-center gap-1.5"
    class:btn-danger={confirmReset}
    aria-label={confirmReset
      ? "Confirmer la remise à zéro complète"
      : "Remettre toute l'application à zéro"}
  >
    <RotateCcw class="w-3.5 h-3.5 shrink-0" />
    {#if resetting}
      REMISE À ZÉRO…
    {:else if confirmReset}
      CONFIRMER : TOUT REMETTRE À ZÉRO ET REDÉMARRER ?
    {:else}
      TOUT RÉINITIALISER
    {/if}
  </button>
  <p class="reset-full-note">
    Remet toute l'application à zéro (réglages, presets, raccourcis, apparence, Discord y compris
    le token, listes de nommage, chemins) puis la redémarre. L'historique et les statistiques sont conservés.
  </p>
</section>

<style>
  .reset-full-note {
    margin: 0;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
    line-height: 1.4;
  }
  .field-label {
    display: block;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    margin-bottom: 4px;
  }
  .field-hint {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    margin: 2px 0 6px;
    opacity: 0.7;
  }

  .content-section {
    padding: 28px 32px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  .section-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 4px;
    padding-bottom: 20px;
    border-bottom: 1px solid var(--color-border);
  }
  .section-title {
    font-size: var(--fs-lg);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
    margin: 0 0 6px;
  }
  .section-desc {
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    line-height: 1.6;
    max-width: 380px;
    margin: 0;
  }

  .layout-btn {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    padding: 8px 12px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext);
    cursor: pointer;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    transition:
      border-color calc(0.15s * var(--motion-scale, 1)),
      color calc(0.15s * var(--motion-scale, 1)),
      background calc(0.15s * var(--motion-scale, 1));
  }
  .layout-btn:hover {
    border-color: var(--color-accent);
    color: var(--color-text);
  }
  .layout-btn--active {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
    color: var(--color-accent);
  }

  .group { display: flex; flex-direction: column; gap: 10px; }
  .group--ruled { padding-top: 20px; border-top: 1px solid var(--color-border); }
  .group-body { display: flex; flex-direction: column; gap: 20px; }
  .group-title { margin: 0; font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .group-desc { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
</style>
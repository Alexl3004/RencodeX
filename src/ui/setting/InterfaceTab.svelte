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
  <div class="group">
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
  <div class="group group--danger">
    <h3 class="group-title">Réinitialisation</h3>
    <ResetPanel onDone={onResetPartDone} />

    <button
      onclick={onReset}
      disabled={encoder.encoding || encoder.extractingSubs || resetting}
      class="btn reset-all justify-center gap-1.5"
      class:btn-danger={confirmReset}
      aria-label={confirmReset
        ? "Confirmer la remise à zéro complète"
        : "Remettre toute l'application à zéro"}
    >
      <RotateCcw class="w-3.5 h-3.5 shrink-0" />
      {#if resetting}
        Remise à zéro…
      {:else if confirmReset}
        Confirmer : tout remettre à zéro et redémarrer ?
      {:else}
        Tout réinitialiser
      {/if}
    </button>
    <p class="reset-full-note">
      Remet toute l'application à zéro (réglages, presets, raccourcis, apparence, Discord y compris
      le token, listes de nommage, chemins) puis la redémarre. L'historique et les statistiques sont conservés.
    </p>
  </div>
</section>

<style>
  .content-section { padding: 28px 32px; display: flex; flex-direction: column; gap: 16px; }
  .section-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 4px; padding-bottom: 20px; border-bottom: 1px solid var(--color-border); }
  .section-title { font-size: var(--fs-lg); font-weight: 600; color: var(--color-text); letter-spacing: -0.02em; margin: 0 0 6px; }
  .section-desc { font-size: var(--fs-sm); color: var(--color-subtext); line-height: 1.6; max-width: 380px; margin: 0; }

  /* Cartes de groupe, comme les blocs de l'onglet Encodage. */
  .group { display: flex; flex-direction: column; gap: 8px; padding: 18px 20px; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
  .group-title { display: flex; align-items: center; gap: 9px; margin: 0; font-size: var(--fs-md); font-weight: 600; letter-spacing: -0.01em; color: var(--color-text); }
  .group-title::before { content: ""; width: 3px; height: 14px; border-radius: 1px; background: var(--color-accent); }
  .group-desc { margin: 0 0 6px; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .group--danger .group-title::before { background: var(--color-danger); }
  .group-body { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 20px; margin-top: 6px; }

  .field-label { display: block; margin-bottom: 4px; font-family: var(--font-ui), sans-serif; font-size: var(--fs-sm); font-weight: 500; color: var(--color-text); }
  .field-hint { margin: 0 0 10px; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }

  /* Choix de disposition : vignettes cliquables avec coche sur l'option active. */
  .layout-btn {
    position: relative; display: flex; flex-direction: column; align-items: center; gap: 8px; min-width: 96px; padding: 12px 14px;
    border-radius: var(--radius-sm); border: 1px solid var(--color-border);
    background: var(--color-field, var(--color-surface)); color: var(--color-subtext); cursor: pointer;
    font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); font-weight: 500;
    transition: border-color calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1));
  }
  .layout-btn svg { width: 56px; height: 44px; }
  .layout-btn:hover { border-color: var(--color-subtext2); color: var(--color-text); }
  .layout-btn--active, .layout-btn--active:hover {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 7%, var(--color-surface));
    color: var(--color-text);
  }
  .layout-btn--active svg { color: var(--color-accent); }
  .layout-btn--active::after {
    content: ""; position: absolute; top: 7px; right: 7px; width: 8px; height: 8px; border-radius: 50%; background: var(--color-accent);
  }

  .reset-all { width: 100%; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); font-weight: 500; }
  .reset-full-note { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); line-height: 1.5; }
</style>

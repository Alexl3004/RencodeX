<script lang="ts">
  import { RotateCcw } from "@lucide/svelte";
  import { Button, SettingGroup, SettingRow } from "$components/base";
  import { encoder } from "$lib/stores/encoder.svelte";
  import AppearanceSection from "./AppearanceSection.svelte";
  import ThemePicker from "./ThemePicker.svelte";
  import ResetPanel from "./ResetPanel.svelte";

  type SavedConfig = {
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
  <SettingGroup
    title="Thème"
    description="Cliquez sur un thème pour l'appliquer. Le menu « ⋯ » de chaque carte permet de le modifier, le dupliquer ou le supprimer."
    padded
  >
    <ThemePicker />
  </SettingGroup>

  <!-- Navigation -->
  <SettingGroup title="Navigation">
    <SettingRow
      title="Navigation des pages"
      description="Disposition des menus de navigation dans chaque page (Encodage, Renommage, etc.)."
    >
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
    </SettingRow>
  </SettingGroup>

  <AppearanceSection />

  <!-- Remise à zéro : par parties, ou totale (redémarre l'application) -->
  <SettingGroup title="Réinitialisation" tone="danger" padded>
    <div class="reset-stack">
      <ResetPanel onDone={onResetPartDone} />

      <Button
        variant={confirmReset ? "danger" : "default"}
        class="w-full justify-center gap-1.5"
        onclick={onReset}
        disabled={encoder.encoding || encoder.extractingSubs || resetting}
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
      </Button>
      <p class="reset-full-note">
        Remet toute l'application à zéro (réglages, presets, raccourcis, apparence, Discord y compris
        le token, listes de nommage, chemins) puis la redémarre. L'historique et les statistiques sont conservés.
      </p>
    </div>
  </SettingGroup>
</section>

<style>
  .content-section { padding: 28px 32px; display: flex; flex-direction: column; gap: 24px; }
  .section-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 4px; padding-bottom: 20px; border-bottom: 1px solid var(--color-border); }
  .section-title { font-size: var(--fs-lg); font-weight: 600; color: var(--color-text); letter-spacing: -0.02em; margin: 0 0 6px; }
  .section-desc { font-size: var(--fs-sm); color: var(--color-subtext); line-height: 1.6; max-width: 380px; margin: 0; }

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

  .reset-stack { display: flex; flex-direction: column; gap: var(--sp-4); }
  .reset-full-note { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); line-height: 1.5; }
</style>

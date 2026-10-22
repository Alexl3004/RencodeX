<!-- AppearanceNavGroup.svelte — Paramètres › Apparence › Navigation :
     disposition des menus de page, largeur du menu latéral, descriptions sous les onglets.
     Les titres de ligne sont les libellés de settingsIndex.ts : ne pas les renommer. -->
<script lang="ts">
  import { SettingGroup, SettingRow, Switch } from "$components/base";
  import { appearance } from "$lib/stores/appearance/appearance.svelte";
  import { SIDEBAR_RANGE } from "$lib/stores/appearance/appearanceModel";
  import { encoder } from "$lib/stores/encoder.svelte";

  type SavedConfig = {
    inner_nav_layout: "vertical" | "horizontal";
  };

  let { form, onSave }: { form: SavedConfig; onSave: () => void } = $props();
</script>

<SettingGroup title="Navigation" description="Menus des pages et menu latéral.">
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

  <SettingRow title="Barre latérale" description="Largeur du menu latéral des pages (navigation verticale).">
    <div class="slider-row">
      <input
        type="range"
        min={SIDEBAR_RANGE.min}
        max={SIDEBAR_RANGE.max}
        step="10"
        value={appearance.sidebarWidth}
        aria-label="Largeur de la barre latérale"
        oninput={(e) => appearance.setSidebarWidth(+(e.currentTarget as HTMLInputElement).value)}
      />
      <span class="slider-val">{appearance.sidebarWidth} px</span>
    </div>
  </SettingRow>

  <SettingRow title="Afficher la description sous chaque onglet">
    <Switch
      label="Afficher la description sous chaque onglet"
      checked={appearance.showNavDesc}
      onchange={(v) => appearance.setShowNavDesc(v)}
    />
  </SettingRow>
</SettingGroup>

<style>
  .slider-row { display: flex; align-items: center; gap: var(--sp-5); width: 280px; max-width: 100%; }
  .slider-row input[type="range"] { flex: 1 1 0; min-width: 0; accent-color: var(--color-accent); }
  .slider-val {
    min-width: 52px; padding: 2px var(--sp-4); text-align: center;
    font-size: var(--fs-xs); color: var(--color-text);
    background: var(--color-field); border: 1px solid var(--color-border2); border-radius: var(--r-ctl);
  }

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
</style>

<!-- AppearanceSection.svelte — personnalisation avancée de l'interface :
     zoom, densité, arrondi, barre latérale, polices et couleurs d'état.
     (Les thèmes sont gérés dans ThemePicker.) Rendu à la suite des réglages de InterfaceTab. -->
<script lang="ts">
  import { RotateCcw } from "@lucide/svelte";
  import { appearance } from "$lib/stores/appearance/appearance.svelte";
  import { UI_SCALES, RADIUS_RANGE, SIDEBAR_RANGE, type Density, type FontScale } from "$lib/stores/appearance/appearanceModel";

  const DENSITIES: { id: Density; label: string; hint: string }[] = [
    { id: "compact",     label: "Compact",     hint: "−15 %" },
    { id: "normal",      label: "Normal",      hint: "100 %" },
    { id: "comfortable", label: "Confortable", hint: "+15 %" },
  ];

  const FONT_SCALES: { id: FontScale; label: string; hint: string }[] = [
    { id: "small",  label: "Petit",      hint: "−8 %" },
    { id: "normal", label: "Normal",     hint: "100 %" },
    { id: "large",  label: "Grand",      hint: "+10 %" },
    { id: "xlarge", label: "Très grand", hint: "+20 %" },
  ];

  const RADIUS_PRESETS = [
    { label: "Carré", v: 0 }, { label: "Net", v: 3 }, { label: "Standard", v: 6 },
    { label: "Arrondi", v: 10 }, { label: "Très arrondi", v: 14 },
  ];

  const STATUS = [
    { key: "success", label: "Succès" },
    { key: "warning", label: "Avertissement" },
    { key: "danger",  label: "Erreur" },
  ] as const;

  // Suggestions de polices courantes ; n'importe quelle police installée est acceptée.
  const UI_FONTS = ["Segoe UI", "Segoe UI Variable Text", "Inter", "Roboto", "Arial", "Verdana", "Tahoma", "Calibri", "Trebuchet MS", "Georgia"];
  const MONO_FONTS = ["Cascadia Mono", "Cascadia Code", "Consolas", "JetBrains Mono", "Fira Code", "Source Code Pro", "Courier New", "Lucida Console"];
</script>

<div class="ap">
  <h3 class="ap-title">Personnalisation avancée</h3>

  <!-- Taille -->
  <div>
    <span class="ap-label">Taille de l'interface</span>
    <div class="seg" role="group" aria-label="Taille de l'interface">
      {#each UI_SCALES as v}
        <button type="button" class="seg-btn" class:seg-btn--on={appearance.uiScale === v}
          aria-pressed={appearance.uiScale === v} onclick={() => appearance.setUiScale(v)}>{v} %</button>
      {/each}
    </div>
  </div>

  <!-- Taille du texte -->
  <div>
    <span class="ap-label">Taille du texte</span>
    <div class="seg" role="group" aria-label="Taille du texte">
      {#each FONT_SCALES as f}
        <button type="button" class="seg-btn" class:seg-btn--on={appearance.fontScale === f.id}
          aria-pressed={appearance.fontScale === f.id} onclick={() => appearance.setFontScale(f.id)}>
          {f.label} <span class="seg-hint">{f.hint}</span>
        </button>
      {/each}
    </div>
    <p class="ap-hint">Agrandit ou réduit uniquement les textes, sans modifier les icônes, les boutons ni les marges (contrairement à la taille de l'interface).</p>
  </div>

  <!-- Densité -->
  <div>
    <span class="ap-label">Densité</span>
    <div class="seg" role="group" aria-label="Densité">
      {#each DENSITIES as d}
        <button type="button" class="seg-btn" class:seg-btn--on={appearance.density === d.id}
          aria-pressed={appearance.density === d.id} onclick={() => appearance.setDensity(d.id)}>
          {d.label} <span class="seg-hint">{d.hint}</span>
        </button>
      {/each}
    </div>
    <p class="ap-hint">Hauteur des onglets de navigation et des lignes de la liste de fichiers.</p>
  </div>

  <!-- Arrondi -->
  <div>
    <span class="ap-label">Arrondi des coins</span>
    <div class="seg" role="group" aria-label="Préréglages d'arrondi">
      {#each RADIUS_PRESETS as p}
        <button type="button" class="seg-btn" class:seg-btn--on={appearance.radius === p.v}
          aria-pressed={appearance.radius === p.v} onclick={() => appearance.setRadius(p.v)}>{p.label}</button>
      {/each}
    </div>
    <div class="slider-row">
      <input type="range" min={RADIUS_RANGE.min} max={RADIUS_RANGE.max} step="1"
        value={appearance.radius} aria-label="Rayon des coins"
        oninput={(e) => appearance.setRadius(+(e.currentTarget as HTMLInputElement).value)} />
      <span class="slider-val">{appearance.radius} px</span>
      <span class="radius-sample" aria-hidden="true"></span>
    </div>
  </div>

  <!-- Barre latérale -->
  <div>
    <span class="ap-label">Barre latérale</span>
    <div class="slider-row">
      <input type="range" min={SIDEBAR_RANGE.min} max={SIDEBAR_RANGE.max} step="10"
        value={appearance.sidebarWidth} aria-label="Largeur de la barre latérale"
        oninput={(e) => appearance.setSidebarWidth(+(e.currentTarget as HTMLInputElement).value)} />
      <span class="slider-val">{appearance.sidebarWidth} px</span>
    </div>
    <label class="sw-row">
      <span class="sw-text">Afficher la description sous chaque onglet</span>
      <button type="button" role="switch" aria-checked={appearance.showNavDesc} aria-label="Afficher la description sous chaque onglet"
        class="toggle" class:on={appearance.showNavDesc}
        onclick={() => appearance.setShowNavDesc(!appearance.showNavDesc)}></button>
    </label>
  </div>

  <!-- Polices -->
  <div>
    <span class="ap-label">Polices</span>
    <div class="font-grid">
      <label class="font-field">
        <span>Interface</span>
        <input class="ap-input" list="ap-fonts-ui" placeholder="Par défaut" spellcheck="false"
          value={appearance.fontUi} onchange={(e) => appearance.setFontUi((e.currentTarget as HTMLInputElement).value)} />
      </label>
      <label class="font-field">
        <span>Code / valeurs</span>
        <input class="ap-input" list="ap-fonts-mono" placeholder="Par défaut" spellcheck="false"
          value={appearance.fontMono} onchange={(e) => appearance.setFontMono((e.currentTarget as HTMLInputElement).value)} />
      </label>
      <datalist id="ap-fonts-ui">{#each UI_FONTS as f}<option value={f}></option>{/each}</datalist>
      <datalist id="ap-fonts-mono">{#each MONO_FONTS as f}<option value={f}></option>{/each}</datalist>
    </div>
    <p class="ap-hint">Saisissez le nom d'une police installée sur cet ordinateur. Champ vide = police par défaut.</p>
  </div>

  <!-- Couleurs d'état -->
  <div>
    <span class="ap-label">Couleurs d'état</span>
    <div class="status-row">
      {#each STATUS as st}
        {@const color = appearance.statusColor(st.key)}
        <label class="status-item" title={st.label}>
          <span class="swatch" style="background: {color};">
            <input type="color" value={color} aria-label="Couleur : {st.label}"
              oninput={(e) => appearance.setStatus(st.key, (e.currentTarget as HTMLInputElement).value)} />
          </span>
          <span>{st.label}</span>
        </label>
      {/each}
      {#if Object.keys(appearance.status).length}
        <button type="button" class="ghost" onclick={() => appearance.clearStatus()} title="Rétablir les couleurs d'état">
          <RotateCcw size={12} /> Rétablir
        </button>
      {/if}
    </div>
  </div>

  <button type="button" class="act act--wide" onclick={() => { appearance.reset(); }}>
    <RotateCcw size={12} /> Réinitialiser l'apparence (taille, densité, arrondi, polices…)
  </button>
</div>

<style>
  /* Carte, comme les blocs de l'onglet Encodage ; chaque réglage est séparé par un filet. */
  .ap { display: flex; flex-direction: column; padding: 18px 20px; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
  .ap > * + * { margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--color-border); }
  .ap-title { display: flex; align-items: center; gap: 9px; margin: 0 0 16px; font-size: var(--fs-md); font-weight: 600; letter-spacing: -0.01em; color: var(--color-text); }
  .ap-title::before { content: ""; width: 3px; height: 14px; border-radius: 1px; background: var(--color-accent); }
  .ap > .ap-title + * { margin-top: 0; padding-top: 0; border-top: 0; }
  .ap-label { display: block; margin-bottom: 8px; font-family: var(--font-ui), sans-serif; font-size: var(--fs-sm); font-weight: 500; color: var(--color-text); }
  .ap-hint  { margin: 8px 0 0; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }

  .seg { display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 3px; background: var(--color-field, var(--color-surface)); border: 1px solid var(--color-border); border-radius: var(--radius-md); }
  .seg-btn {
    padding: 5px 12px; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); font-weight: 500; white-space: nowrap;
    color: var(--color-subtext); background: transparent; border: 1px solid transparent; border-radius: var(--radius-sm); cursor: pointer;
    transition: color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1)), border-color calc(0.12s * var(--motion-scale, 1));
  }
  .seg-btn:hover { color: var(--color-text); background: color-mix(in srgb, var(--color-accent) 8%, transparent); }
  .seg-btn--on, .seg-btn--on:hover { color: var(--color-text); background: color-mix(in srgb, var(--color-accent) 16%, var(--color-surface)); border-color: color-mix(in srgb, var(--color-accent) 45%, transparent); }
  .seg-hint { margin-left: 4px; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); opacity: 0.6; }

  .slider-row { display: flex; align-items: center; gap: 12px; margin-top: 8px; }
  .slider-row input[type="range"] { flex: 1 1 0; min-width: 0; accent-color: var(--color-accent); }
  .slider-val { min-width: 48px; padding: 2px 8px; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text); text-align: center; background: var(--color-field, var(--color-surface)); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
  .radius-sample { width: 28px; height: 28px; flex-shrink: 0; background: var(--color-accent); border-radius: var(--radius-md); opacity: 0.85; }

  .sw-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-top: 12px; cursor: pointer; }
  .sw-text { font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); color: var(--color-subtext); }

  .ap-input {
    min-width: 0; padding: 6px 10px; font-family: var(--font-mono), monospace; font-size: var(--fs-xs);
    color: var(--color-text); background: var(--color-field, var(--color-surface));
    border: 1px solid var(--color-border); border-radius: var(--radius-sm); outline: none;
    transition: border-color calc(0.12s * var(--motion-scale, 1));
  }
  .ap-input:focus { border-color: var(--color-accent); }

  .font-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .font-field { display: flex; flex-direction: column; gap: 4px; font-size: var(--fs-xs); color: var(--color-subtext); }
  @media (max-width: 560px) { .font-grid { grid-template-columns: minmax(0, 1fr); } }

  .status-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .status-item { display: inline-flex; align-items: center; gap: 8px; padding: 4px 10px 4px 4px; font-size: var(--fs-xs); color: var(--color-text); cursor: pointer; background: var(--color-field, var(--color-surface)); border: 1px solid var(--color-border); border-radius: var(--radius-full); }
  .swatch {
    position: relative; width: 20px; height: 20px; overflow: hidden; flex-shrink: 0;
    border: 1px solid var(--color-border2); border-radius: 50%;
  }
  .swatch input { position: absolute; inset: -4px; width: calc(100% + 8px); height: calc(100% + 8px); opacity: 0; cursor: pointer; border: none; padding: 0; }

  .act, .ghost {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    padding: 6px 12px; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); font-weight: 500;
    color: var(--color-subtext); background: transparent;
    border: 1px solid var(--color-border); border-radius: var(--radius-sm); cursor: pointer;
    white-space: nowrap; transition: border-color calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1));
  }
  .act:hover:not(:disabled), .ghost:hover { border-color: var(--color-accent); color: var(--color-text); background: color-mix(in srgb, var(--color-accent) 7%, transparent); }
  .act:disabled { opacity: 0.4; cursor: default; }
  .act--wide { width: 100%; white-space: normal; }
  .ghost { border-color: transparent; }
</style>

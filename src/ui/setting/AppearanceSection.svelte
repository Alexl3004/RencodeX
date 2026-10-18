<!-- AppearanceSection.svelte — personnalisation avancée de l'interface :
     zoom, densité, arrondi, barre latérale, polices et couleurs d'état.
     (Les thèmes sont gérés dans ThemePicker.) Rendu à la suite des réglages de InterfaceTab.
     Mise en page : SettingGroup + SettingRow (src/ui/base). Les titres de ligne sont les libellés de
     settingsIndex.ts : la recherche retrouve la ligne par son texte, ne pas les renommer. -->
<script lang="ts">
  import { RotateCcw } from "@lucide/svelte";
  import { Button, Field, SettingGroup, SettingRow, Segmented, Switch } from "$components/base";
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

<SettingGroup title="Personnalisation avancée">
  <SettingRow title="Taille de l'interface" description="Zoom global de toute l'interface.">
    <Segmented
      label="Taille de l'interface"
      options={UI_SCALES.map((v) => ({ id: v, label: `${v} %` }))}
      value={appearance.uiScale}
      onchange={(v) => appearance.setUiScale(v)}
    />
  </SettingRow>

  <SettingRow
    title="Taille du texte"
    description="Agrandit ou réduit uniquement les textes, sans modifier les icônes, les boutons ni les marges (contrairement à la taille de l'interface)."
  >
    <Segmented
      label="Taille du texte"
      options={FONT_SCALES}
      value={appearance.fontScale}
      onchange={(v) => appearance.setFontScale(v)}
    />
  </SettingRow>

  <SettingRow title="Densité" description="Hauteur des onglets de navigation et des lignes de la liste de fichiers.">
    <Segmented
      label="Densité"
      options={DENSITIES}
      value={appearance.density}
      onchange={(v) => appearance.setDensity(v)}
    />
  </SettingRow>

  <SettingRow title="Arrondi des coins" description="Préréglages du rayon des angles.">
    <Segmented
      label="Préréglages d'arrondi"
      options={RADIUS_PRESETS.map((p) => ({ id: p.v, label: p.label }))}
      value={appearance.radius}
      onchange={(v) => appearance.setRadius(v)}
    />
  </SettingRow>

  <SettingRow title="Rayon des coins" description="Réglage précis, de carré à très arrondi.">
    <div class="slider-row">
      <input
        type="range"
        min={RADIUS_RANGE.min}
        max={RADIUS_RANGE.max}
        step="1"
        value={appearance.radius}
        aria-label="Rayon des coins"
        oninput={(e) => appearance.setRadius(+(e.currentTarget as HTMLInputElement).value)}
      />
      <span class="slider-val">{appearance.radius} px</span>
      <span class="radius-sample" aria-hidden="true"></span>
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

  <SettingRow
    title="Polices"
    description="Saisissez le nom d'une police installée sur cet ordinateur. Champ vide = police par défaut."
    stacked
  >
    <div class="font-grid">
      <label class="font-field">
        <span>Interface</span>
        <Field
          mono
          list="ap-fonts-ui"
          placeholder="Par défaut"
          spellcheck={false}
          value={appearance.fontUi}
          onchange={(e) => appearance.setFontUi((e.currentTarget as HTMLInputElement).value)}
        />
      </label>
      <label class="font-field">
        <span>Code / valeurs</span>
        <Field
          mono
          list="ap-fonts-mono"
          placeholder="Par défaut"
          spellcheck={false}
          value={appearance.fontMono}
          onchange={(e) => appearance.setFontMono((e.currentTarget as HTMLInputElement).value)}
        />
      </label>
      <datalist id="ap-fonts-ui">{#each UI_FONTS as f}<option value={f}></option>{/each}</datalist>
      <datalist id="ap-fonts-mono">{#each MONO_FONTS as f}<option value={f}></option>{/each}</datalist>
    </div>
  </SettingRow>

  <SettingRow title="Couleurs d'état" description="Succès, avertissement et erreur : cliquez sur une pastille pour la modifier.">
    <div class="status-row">
      {#each STATUS as st}
        {@const color = appearance.statusColor(st.key)}
        <label class="status-item" title={st.label}>
          <span class="swatch" style="background: {color};">
            <input
              type="color"
              value={color}
              aria-label="Couleur : {st.label}"
              oninput={(e) => appearance.setStatus(st.key, (e.currentTarget as HTMLInputElement).value)}
            />
          </span>
          <span>{st.label}</span>
        </label>
      {/each}
      {#if Object.keys(appearance.status).length}
        <Button size="sm" variant="ghost" onclick={() => appearance.clearStatus()} title="Rétablir les couleurs d'état">
          <RotateCcw size={12} /> Rétablir
        </Button>
      {/if}
    </div>
  </SettingRow>

  <SettingRow title="Réinitialiser l'apparence" description="Taille, densité, arrondi, polices…">
    <Button variant="secondary" onclick={() => appearance.reset()}>
      <RotateCcw size={12} /> Réinitialiser
    </Button>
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
  .radius-sample { width: 24px; height: 24px; flex-shrink: 0; background: var(--color-accent); border-radius: var(--radius-md); opacity: 0.85; }

  .font-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-5); width: 100%; }
  .font-field { display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  @media (max-width: 560px) { .font-grid { grid-template-columns: minmax(0, 1fr); } }

  .status-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--sp-4); }
  .status-item {
    display: inline-flex; align-items: center; gap: var(--sp-4); padding: 2px 10px 2px 3px;
    font-size: var(--fs-sm); color: var(--color-text); cursor: pointer;
    background: var(--color-field); border: 1px solid var(--color-border2); border-radius: var(--r-ctl);
  }
  .swatch { position: relative; width: 20px; height: 20px; overflow: hidden; flex-shrink: 0; border: 1px solid var(--color-border2); border-radius: 50%; }
  .swatch input { position: absolute; inset: -4px; width: calc(100% + 8px); height: calc(100% + 8px); opacity: 0; cursor: pointer; border: none; padding: 0; }
</style>

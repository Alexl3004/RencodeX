<!-- AppearanceSizeGroup.svelte — Paramètres › Apparence › Taille & densité :
     zoom, taille du texte, densité, arrondi des coins et polices.
     Mise en page : SettingGroup + SettingRow (src/ui/base). Les titres de ligne sont les libellés de
     settingsIndex.ts : la recherche retrouve la ligne par son texte, ne pas les renommer. -->
<script lang="ts">
  import { Field, SettingGroup, SettingRow, Segmented, Select } from "#components/base";
  import { fromSegments } from "#lib/ui/selectModel";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import GridSizeControls from "#components/fileTable/GridSizeControls.svelte";
  import { UI_SCALES, RADIUS_RANGE, type Density, type FontScale, type ListLines } from "#lib/stores/appearance/appearanceModel";

  const DENSITIES: { id: Density; label: string; hint: string }[] = [
    { id: "compact",     label: "Compact",     hint: "−15 %" },
    { id: "normal",      label: "Normal",      hint: "100 %" },
    { id: "comfortable", label: "Confortable", hint: "+15 %" },
  ];

  const LIST_LINES: { id: ListLines; label: string }[] = [
    { id: "two", label: "Deux lignes" },
    { id: "one", label: "Une ligne" },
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

  // Suggestions de polices courantes ; n'importe quelle police installée est acceptée.
  const UI_FONTS = ["Segoe UI", "Segoe UI Variable Text", "Inter", "Roboto", "Arial", "Verdana", "Tahoma", "Calibri", "Trebuchet MS", "Georgia"];
  const MONO_FONTS = ["Cascadia Mono", "Cascadia Code", "Consolas", "JetBrains Mono", "Fira Code", "Source Code Pro", "Courier New", "Lucida Console"];
</script>

<SettingGroup boxed wide title="Taille & densité" description="Zoom, textes, coins et polices de l'interface.">
  <SettingRow title="Taille de l'interface" description="Zoom global de toute l'interface.">
    <Select size="sm" class="w-48"
      aria-label="Taille de l'interface"
      options={fromSegments(UI_SCALES.map((v) => ({ id: v, label: `${v} %` })))}
      value={appearance.uiScale}
      onchange={(v) => appearance.setUiScale(v)}
    />
  </SettingRow>

  <SettingRow
    title="Taille du texte"
    description="Agrandit ou réduit uniquement les textes, sans modifier les icônes, les boutons ni les marges (contrairement à la taille de l'interface)."
  >
    <Select size="sm" class="w-48"
      aria-label="Taille du texte"
      options={fromSegments(FONT_SCALES)}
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

  <SettingRow title="Lignes de la liste" description="Une ligne : le nom seul (32 px), façon Explorateur ; le type de média, la résolution et le nom source restent dans l'infobulle. Deux lignes : nom et détails (56 px).">
    <Segmented
      label="Lignes de la liste"
      options={LIST_LINES}
      value={appearance.listLines}
      onchange={(v) => appearance.setListLines(v)}
    />
  </SettingRow>

  <SettingRow title="Éléments par ligne" description="File d'attente en grille : automatique (selon la taille et la largeur) ou un nombre fixe de vignettes par ligne.">
    <GridSizeControls part="cols" />
  </SettingRow>

  <SettingRow title="Taille des éléments" description="File d'attente en grille : en automatique, la largeur des vignettes ; avec un nombre fixe par ligne, la taille de l'image.">
    <GridSizeControls part="scale" />
  </SettingRow>

  <SettingRow title="Arrondi des coins" description="Préréglages du rayon des angles.">
    <Select size="sm" class="w-48"
      aria-label="Préréglages d'arrondi"
      options={fromSegments(RADIUS_PRESETS.map((p) => ({ id: p.v, label: p.label })))}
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
</SettingGroup>

<style>
  .slider-row { display: flex; align-items: center; gap: var(--sp-5); width: 280px; max-width: 100%; }
  .slider-row input[type="range"] { flex: 1 1 0; min-width: 0; accent-color: var(--color-accent); }
  .slider-val {
    min-width: 52px; padding: 2px var(--sp-4); text-align: center;
    font-size: var(--fs-xs); color: var(--color-text);
    background: var(--color-field); border: 1px solid var(--color-border2); border-radius: var(--r-ctl);
  }
  .radius-sample { width: 24px; height: 24px; flex-shrink: 0; background: var(--color-accent-fill); border-radius: var(--radius-md); opacity: 0.85; }

  .font-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-5); width: 100%; }
  .font-field { display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  @media (max-width: 560px) { .font-grid { grid-template-columns: minmax(0, 1fr); } }
</style>

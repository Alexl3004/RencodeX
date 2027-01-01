<!-- AppearanceSizeGroup.svelte — Paramètres › Apparence › Taille et textes :
     zoom, taille du texte, densité, coins, polices ; lignes de la file, grille et page Calendrier. Les libellés sont ceux de
     settingsIndex.ts : la recherche retrouve la ligne par son texte, ne pas les renommer. -->
<script lang="ts">
  import { Field, Segmented, Select, Switch } from "#components/base";
  import { fromSegments } from "#lib/ui/selectModel";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import GridSizeControls from "#components/fileTable/GridSizeControls.svelte";
  import { calendarPage } from "#lib/stores/app/calendarPage.svelte";
  import ServiceGrid from "./service/ServiceGrid.svelte";
  import ServicePanel from "./service/ServicePanel.svelte";
  import ServiceRow from "./service/ServiceRow.svelte";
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

  const RADIUS_NAMES: [number, string][] = [[0, "carré"], [3, "net"], [6, "standard"], [10, "arrondi"], [14, "très arrondi"]];
  /** Nom du style le plus proche. */
  const radiusName = $derived(RADIUS_NAMES.reduce((a, b) => (Math.abs(b[0] - appearance.radius) < Math.abs(a[0] - appearance.radius) ? b : a))[1]);

  // Suggestions de polices courantes ; n'importe quelle police installée est acceptée.
  const UI_FONTS = ["Segoe UI", "Segoe UI Variable Text", "Inter", "Roboto", "Arial", "Verdana", "Tahoma", "Calibri", "Trebuchet MS", "Georgia"];
  const MONO_FONTS = ["Cascadia Mono", "Cascadia Code", "Consolas", "JetBrains Mono", "Fira Code", "Source Code Pro", "Courier New", "Lucida Console"];
</script>

<ServiceGrid>
  <ServicePanel title="Interface">
    <ServiceRow label="Taille de l'interface" detail="Zoom de toute l'interface" wrap>
      <Select class="w-48" aria-label="Taille de l'interface" options={fromSegments(UI_SCALES.map((v) => ({ id: v, label: `${v} %` })))}
        value={appearance.uiScale} onchange={(v) => appearance.setUiScale(v)} />
    </ServiceRow>
    <ServiceRow label="Taille du texte" detail="Les textes seulement : icônes, boutons et marges ne changent pas" wrap>
      <Select class="w-48" aria-label="Taille du texte" options={fromSegments(FONT_SCALES)} value={appearance.fontScale} onchange={(v) => appearance.setFontScale(v)} />
    </ServiceRow>
    <ServiceRow label="Densité" detail="Navigation et lignes de la file" wrap>
      <Segmented label="Densité" options={DENSITIES.map(({ id, label }) => ({ id, label }))} value={appearance.density} onchange={(v) => appearance.setDensity(v)} />
    </ServiceRow>
    <ServiceRow label="Arrondi des coins" detail="{appearance.radius} px, {radiusName}">
      <span class="slider">
        <input type="range" min={RADIUS_RANGE.min} max={RADIUS_RANGE.max} step="1" value={appearance.radius} aria-label="Arrondi des coins"
          aria-valuetext="{appearance.radius} px, {radiusName}" oninput={(e) => appearance.setRadius(+(e.currentTarget as HTMLInputElement).value)} />
        <span class="sample" aria-hidden="true"></span>
      </span>
    </ServiceRow>
    <ServiceRow label="Police de l'interface" detail="Une police installée sur ce PC. Vide : police par défaut." wrap>
      <span class="font"><Field mono list="ap-fonts-ui" placeholder="Par défaut" spellcheck={false} aria-label="Police de l'interface" value={appearance.fontUi}
        onchange={(e) => appearance.setFontUi((e.currentTarget as HTMLInputElement).value)} /></span>
    </ServiceRow>
    <ServiceRow label="Police du code et des valeurs" detail="Vide : police par défaut" wrap>
      <span class="font"><Field mono list="ap-fonts-mono" placeholder="Par défaut" spellcheck={false} aria-label="Police du code et des valeurs" value={appearance.fontMono}
        onchange={(e) => appearance.setFontMono((e.currentTarget as HTMLInputElement).value)} /></span>
    </ServiceRow>
    <datalist id="ap-fonts-ui">{#each UI_FONTS as f}<option value={f}></option>{/each}</datalist>
    <datalist id="ap-fonts-mono">{#each MONO_FONTS as f}<option value={f}></option>{/each}</datalist>
  </ServicePanel>

  <ServicePanel title="Listes et navigation">
    <ServiceRow label="Lignes de la liste" detail="Une ligne : le nom seul, le reste dans l'infobulle. Deux lignes : nom et détails." wrap>
      <Segmented label="Lignes de la liste" options={LIST_LINES} value={appearance.listLines} onchange={(v) => appearance.setListLines(v)} />
    </ServiceRow>
    <ServiceRow label="Éléments par ligne" detail="File en grille. Taille fixe : tous les éléments ont la taille choisie. Auto : chaque œuvre remplit sa ligne." wrap><GridSizeControls part="cols" size="md" /></ServiceRow>
    <ServiceRow label="Taille des éléments" detail="File en grille : taille des éléments, ou de leur image avec un nombre par ligne" wrap><GridSizeControls part="scale" /></ServiceRow>
    <ServiceRow label="Page Calendrier" detail="Les sorties à venir, dans la barre de gauche. Masquée, elle reste accessible par la recherche." wrap>
      <Switch checked={calendarPage.shown} onchange={(v) => calendarPage.set(v)} label="Afficher la page Calendrier" />
    </ServiceRow>
  </ServicePanel>
</ServiceGrid>

<style>
  .slider { flex: none; display: flex; align-items: center; gap: var(--sp-5); width: calc(var(--ctl-h-lg) * 5); }
  .slider input { flex: 1 1 0; min-width: 0; accent-color: var(--color-accent-fill); }
  .sample { flex: none; width: var(--ctl-h-sm); height: var(--ctl-h-sm); background: var(--color-accent-fill); border-radius: var(--radius-md); }
  .font { flex: 0 1 calc(var(--ctl-h-lg) * 5); min-width: 0; }
  .font :global(.ctl-input) { width: 100%; }
</style>

<!--
  StyleFields — réglages d'un style de sous-titre (police, taille, gras / italique, couleurs, contour ou fond opaque,
  ombre, position 3×3, marge verticale). Partagé par l'éditeur de styles du calage (StyleEditor) et par le style
  appliqué à l'encodage (Paramètres › Préréglages › Sous-titres). `onchange` reçoit seulement les champs modifiés.
-->
<script lang="ts">
  import { Button, Field, Select, Switch } from "#components/base";
  import { COMMON_FONTS, assToCss, cssToAss, type AssStyle } from "#lib/subtitles/assModel";

  let { style, onchange }: { style: AssStyle; onchange: (patch: Partial<Omit<AssStyle, "name">>) => void } = $props();

  const fontOptions = $derived.by(() => {
    const list: string[] = [...COMMON_FONTS];
    if (!list.includes(style.fontname)) list.unshift(style.fontname);
    return list.map((f) => ({ value: f, label: f }));
  });

  const setNum = (key: "fontsize" | "outline" | "shadow" | "marginV", v: string, min: number, max: number) => {
    const n = Number.parseFloat(v.replace(",", "."));
    if (Number.isFinite(n)) onchange({ [key]: Math.min(max, Math.max(min, n)) });
  };
  const colour = (c: string) => assToCss(c).hex;
  /** Nouvelle couleur : l'opacité d'origine (canal alpha ASS) est conservée. */
  const setColour = (key: "primaryColour" | "outlineColour", hex: string) => onchange({ [key]: cssToAss(hex, assToCss(style[key]).opacity) });

  /** Pavé 3×3, dans l'ordre d'affichage (haut gauche → bas droite). */
  const GRID = [7, 8, 9, 4, 5, 6, 1, 2, 3] as const;
  const GRID_LABELS: Record<number, string> = {
    7: "En haut à gauche", 8: "En haut au centre", 9: "En haut à droite",
    4: "Au milieu à gauche", 5: "Au centre", 6: "Au milieu à droite",
    1: "En bas à gauche", 2: "En bas au centre", 3: "En bas à droite",
  };
  const box = $derived(style.borderStyle === 3);
</script>

<div class="sf">
  <span class="sf-lbl">Police</span>
  <Select size="sm" aria-label="Police" value={style.fontname} options={fontOptions} onchange={(v) => onchange({ fontname: v })} />

  <span class="sf-lbl">Taille</span>
  <div class="sf-row">
    <Field size="sm" type="number" min="4" max="400" step="1" class="sf-num" aria-label="Taille du texte" value={String(style.fontsize)} onchange={(e) => setNum("fontsize", e.currentTarget.value, 4, 400)} />
    <span class="sf-gap"></span>
    <Switch checked={style.bold} onchange={(v: boolean) => onchange({ bold: v })} label="Gras" /><span class="sf-sub">Gras</span>
    <Switch checked={style.italic} onchange={(v: boolean) => onchange({ italic: v })} label="Italique" /><span class="sf-sub">Italique</span>
  </div>

  <span class="sf-lbl">Texte</span>
  <div class="sf-row">
    <input class="sf-color" type="color" aria-label="Couleur du texte" value={colour(style.primaryColour)} oninput={(e) => setColour("primaryColour", e.currentTarget.value)} />
  </div>

  <span class="sf-lbl">{box ? "Fond" : "Contour"}</span>
  <div class="sf-row">
    <input class="sf-color" type="color" aria-label={box ? "Couleur du fond" : "Couleur du contour"} value={colour(style.outlineColour)} oninput={(e) => setColour("outlineColour", e.currentTarget.value)} />
    <Field size="sm" type="number" min="0" max="40" step="0.5" class="sf-num" aria-label={box ? "Marge du fond" : "Épaisseur du contour"} value={String(style.outline)} onchange={(e) => setNum("outline", e.currentTarget.value, 0, 40)} />
    <span class="sf-gap"></span>
    <Switch checked={box} onchange={(v: boolean) => onchange({ borderStyle: v ? 3 : 1 })} label="Fond opaque" /><span class="sf-sub">Fond opaque</span>
  </div>

  {#if !box}
    <span class="sf-lbl">Ombre</span>
    <div class="sf-row">
      <Field size="sm" type="number" min="0" max="40" step="0.5" class="sf-num" aria-label="Ombre" value={String(style.shadow)} onchange={(e) => setNum("shadow", e.currentTarget.value, 0, 40)} />
    </div>
  {/if}

  <span class="sf-lbl">Position</span>
  <div class="sf-row">
    <div class="sf-pad" role="group" aria-label="Position">
      {#each GRID as a (a)}
        <Button size="sm" variant={style.alignment === a ? "secondary" : "ghost"} class="sf-cell" aria-label={GRID_LABELS[a]} aria-pressed={style.alignment === a} title={GRID_LABELS[a]} onclick={() => onchange({ alignment: a })}>
          <span class="sf-dot" class:on={style.alignment === a}></span>
        </Button>
      {/each}
    </div>
    <span class="sf-gap"></span>
    <span class="sf-sub">Marge</span>
    <Field size="sm" type="number" min="0" max="1000" step="1" class="sf-num" aria-label="Marge verticale" value={String(style.marginV)} onchange={(e) => setNum("marginV", e.currentTarget.value, 0, 1000)} />
  </div>
</div>

<style>
  .sf { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: var(--sp-3) var(--sp-4); }
  .sf-lbl { font-size: var(--fs-xs); color: var(--color-subtext); }
  .sf-row { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }
  .sf-gap { flex: 1 1 auto; }
  .sf-sub { font-size: var(--fs-xs); color: var(--color-subtext); }
  .sf :global(input.sf-num) { width: 64px; }
  .sf-color {
    flex: none; width: var(--ctl-h-sm); height: var(--ctl-h-sm); padding: 2px; border: 1px solid var(--color-control-stroke);
    border-radius: var(--r-ctl); background: var(--color-field);
  }
  .sf-color::-webkit-color-swatch-wrapper { padding: 0; }
  .sf-color::-webkit-color-swatch { border: none; border-radius: 2px; }
  .sf-color:focus-visible { outline: none; box-shadow: var(--sh-focus-ring); }
  .sf-pad { display: grid; grid-template-columns: repeat(3, var(--ctl-h-sm)); gap: 2px; }
  .sf-pad :global(.sf-cell) { width: var(--ctl-h-sm); min-width: 0; padding: 0; }
  .sf-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--color-subtext2); }
  .sf-dot.on { background: var(--color-accent); }
</style>

<!--
  PreviewDisplay — apparence du sous-titre en surimpression (panneau du calage). Ne change que l'aperçu : ni les instants
  ni le texte. Rien n'est enregistré (valeurs par défaut à chaque ouverture), comme l'ancien réglage d'affichage.
-->
<script lang="ts">
  import { Select, Switch } from "#components/base";
  import { DISPLAY_OPTIONS, type DisplaySettings } from "#lib/subtitles/syncModel";

  let { display, onchange }: { display: Readonly<DisplaySettings>; onchange: (patch: Partial<DisplaySettings>) => void } = $props();

  const opts = (list: readonly { id: string; label: string }[]) => list.map((o) => ({ value: o.id, label: o.label }));
</script>

<div class="pd">
  <div class="pd-row"><span class="pd-lbl">Taille</span>
    <Select size="sm" class="pd-sel" aria-label="Taille du texte" value={display.size} options={opts(DISPLAY_OPTIONS.size)} onchange={(v) => { if (v) onchange({ size: v as DisplaySettings["size"] }); }} /></div>
  <div class="pd-row"><span class="pd-lbl">Couleur</span>
    <Select size="sm" class="pd-sel" aria-label="Couleur du texte" value={display.color} options={opts(DISPLAY_OPTIONS.color)} onchange={(v) => { if (v) onchange({ color: v as DisplaySettings["color"] }); }} /></div>
  <div class="pd-row"><span class="pd-lbl">Fond</span>
    <Select size="sm" class="pd-sel" aria-label="Fond du texte" value={display.background} options={opts(DISPLAY_OPTIONS.background)} onchange={(v) => { if (v) onchange({ background: v as DisplaySettings["background"] }); }} /></div>
  <div class="pd-row"><span class="pd-lbl">Position</span>
    <Select size="sm" class="pd-sel" aria-label="Position du texte" value={display.position} options={opts(DISPLAY_OPTIONS.position)} onchange={(v) => { if (v) onchange({ position: v as DisplaySettings["position"] }); }} /></div>
  <div class="pd-row"><span class="pd-lbl">Contour</span>
    <Switch checked={display.outline} label="Contour noir du texte" onchange={(v) => onchange({ outline: v })} /></div>
</div>

<style>
  .pd { display: flex; flex-direction: column; gap: var(--sp-3); }
  .pd-row { display: flex; align-items: center; gap: var(--sp-4); }
  .pd-lbl { flex: none; width: 5rem; font-size: var(--fs-xs); color: var(--color-subtext); }
  .pd-row :global(.pd-sel) { flex: 1 1 0; min-width: 0; }
</style>

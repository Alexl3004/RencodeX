<!--
  SelCheck.svelte — case à cocher d'une ligne d'historique (ou de l'en-tête : `state` « some » = tiret, indéterminé).
  Maj + clic sur une ligne coche ou décoche la plage depuis la dernière case cliquée (géré par le parent via `shift`).
  Les cases natives sont stylées globalement (app.css) : accent de surface, coche calculée pour le contraste.
-->
<script lang="ts">
  import type { SelState } from "#lib/stores/app/historyDelete";

  let { state, label, ontoggle }: {
    state: SelState;
    label: string;
    ontoggle: (shift: boolean) => void;
  } = $props();

  /** Maj retenu au clic (l'évènement `change` ne le porte pas). */
  let shift = false;
</script>

<input
  type="checkbox"
  class="sel-chk"
  checked={state === "all"}
  aria-label={label}
  title={label}
  {@attach (el) => { el.indeterminate = state === "some"; }}
  onclick={(e) => { shift = e.shiftKey; e.stopPropagation(); }}
  onchange={() => { ontoggle(shift); shift = false; }}
/>

<style>
  .sel-chk { display: block; margin: 0; }
</style>

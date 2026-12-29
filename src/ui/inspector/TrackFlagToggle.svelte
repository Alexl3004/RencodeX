<!--
  TrackFlagToggle — bascule d'un clic : étoile = piste par défaut, drapeau = affichage forcé (TrackLines, PisteTable).
  Éteint : contour pâle ; allumé : plein ; posé sur une piste retirée : barré (gardé, mais sans effet).
  Lecture seule : l'icône seulement si le drapeau est posé.
-->
<script lang="ts">
  import { Flag, Star } from "@lucide/svelte";
  import { Button } from "#components/base";

  let { flag, on, partly = "", excluded = false, editable, changed = false, onToggle }: {
    flag: "default" | "forced";
    on: boolean;
    /** Plusieurs fichiers : posé dans une partie seulement (« dans 5 fichiers sur 6 ») ; un clic le pose partout. */
    partly?: string;
    /** Piste retirée du fichier final. */
    excluded?: boolean;
    editable: boolean;
    /** Différent de la source (mode Différences). */
    changed?: boolean;
    onToggle: (value: boolean) => void;
  } = $props();

  const inert = $derived(on && excluded);
  const tip = $derived(
    inert ? (flag === "default" ? "Piste exclue : ne sera pas la piste par défaut" : "Piste exclue : ne sera pas forcée")
    : `${flag === "default" ? "Piste par défaut" : "Affichage forcé"}${partly ? ` ${partly}` : ""}`,
  );
  const Icon = $derived(flag === "default" ? Star : Flag);
</script>

<span class="tf">
  {#if editable}
    <Button variant="bare" class="flag {changed ? 'flag--changed' : ''}" role={partly ? "checkbox" : "switch"} aria-checked={partly ? "mixed" : on} aria-label={tip} title={tip}
      onclick={(e) => { e.stopPropagation(); onToggle(!on); }} ondblclick={(e) => e.stopPropagation()}>
      <span class={["flag-glyph", on && !inert && "flag-glyph--on", inert && "flag-glyph--inert", partly && "flag-glyph--partly"]} aria-hidden="true"><Icon class="ico-sm" /></span>
    </Button>
  {:else}
    <span class={["flag flag--ro", changed && "flag--changed"]}>
      {#if on}
        <span class={["flag-glyph", inert ? "flag-glyph--inert" : "flag-glyph--on"]} title={inert ? tip : undefined} aria-hidden="true"><Icon class="ico-sm" /></span>
        <span class="sr-only">{inert ? tip : "Oui"}</span>
      {:else}<span class="sr-only">Non</span>{/if}
    </span>
  {/if}
</span>

<style>
  .tf { display: inline-flex; align-items: center; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  /* .flag : bouton (<Button variant="bare">) ou span en lecture seule ; ciblé en :global sous .tf. */
  .tf :global(.flag) {
    display: inline-flex; align-items: center; gap: 4px;
    padding: 2px; margin: -2px; border: 0; border-radius: 3px;
    background: transparent; color: inherit; font: inherit;
  }
  .tf :global(.flag:hover) { background: color-mix(in srgb, var(--color-text) 10%, transparent); }
  /* Bascule icône : étoile = défaut, drapeau = forcé. Éteint : contour pâle (affordance) ; allumé : plein, couleur du texte. */
  .flag-glyph { display: inline-flex; color: var(--color-control-stroke); } /* éteint : contour ≥ 3:1 (jeton des contrôles), sans opacité */
  .flag-glyph--on { color: var(--color-text); }
  .flag-glyph--partly { color: var(--color-text); } /* une partie des fichiers : contour net, sans remplissage */
  .flag-glyph--on :global(svg) { fill: currentColor; }
  :global(.flag:hover) .flag-glyph:not(.flag-glyph--on) { color: var(--color-subtext); }
  /* Appui : l'icône se tasse sous le clic puis revient (120 ms × vitesse) ; « Survol » instantané ou « Aucun » : sans retour animé. */
  .flag-glyph { transition: transform var(--dur-fast) var(--ease); }
  :global(.btn-bare.flag:active) .flag-glyph { transform: scale(0.85); transition-duration: 0s; }
  :global(html:is([data-m-hover="instant"], [data-motion="none"])) .flag-glyph { transition: none; }
  /* Drapeau posé sur une piste exclue : contour éteint barré d'un trait — l'état est gardé mais n'aura pas d'effet. */
  .flag-glyph--inert { position: relative; color: var(--color-subtext); }
  .flag-glyph--inert::after {
    content: ""; position: absolute; left: -1px; right: -1px; top: 50%;
    height: 1px; background: currentColor; transform: rotate(-45deg);
  }
  .tf :global(.flag--ro) { cursor: default; }
  .tf :global(.flag--ro:hover) { background: transparent; }
  .tf :global(.flag--changed) { box-shadow: var(--shadow-mark); }
</style>

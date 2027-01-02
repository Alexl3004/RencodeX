<!-- MotionOption.svelte — une ligne de réglage de Paramètres › Animations (ServiceRow + liste, segments ou interrupteur) :
     libellé, liste de choix, aide et mention « limité par le niveau ».
     Générique : `value` et `onpick` portent le type de l'option (« fade », « slide »…). -->
<script lang="ts" generics="T extends string | boolean">
  import { Button, Segmented, Select, Switch } from "#components/base";
  import ServiceRow from "./service/ServiceRow.svelte";
  import { fromSegments } from "#lib/ui/selectModel";

  type Opt = { id: T; label: string; hint?: string };

  let {
    label,
    options = [],
    value,
    onpick,
    hint,
    limited = false,
    limitedNote = "",
    segmented = false,
    help,
    ontry,
  }: {
    label: string;
    /** Inutile pour un interrupteur (`value` booléen). */
    options?: readonly Opt[];
    value: T;
    onpick: (v: T) => void;
    /** Aide sous le libellé. */
    hint?: string;
    /** Le niveau global (Réduit / Aucun) neutralise ce réglage : choix atténués + mention. */
    limited?: boolean;
    limitedNote?: string;
    /** Deux ou trois choix courts côte à côte au lieu d'une liste. */
    segmented?: boolean;
    /** Détail dans une bulle. */
    help?: string;
    /** Bouton « Essayer » : joue l'effet dans le cadre commun. */
    ontry?: () => void;
  } = $props();

  const note = $derived(limited && limitedNote ? limitedNote : hint);
</script>

<ServiceRow {label} detail={note} {help} wrap tone={limited && limitedNote ? "warn" : undefined}>
  <div class:dim={limited}>
    {#if typeof value === "boolean"}<Switch {label} checked={value} onchange={(v) => onpick(v as T)} />
    {:else if segmented}<Segmented {label} {options} {value} onchange={onpick} />
    {:else}<Select class="w-40" options={fromSegments(options)} {value} onchange={onpick} aria-label={label} />{/if}
  </div>
  {#if ontry}<Button variant="secondary" disabled={limited && value === "none"} onclick={ontry} aria-label="Essayer : {label}">Essayer</Button>{/if}
</ServiceRow>

<style>
  .dim { opacity: 0.55; }
</style>

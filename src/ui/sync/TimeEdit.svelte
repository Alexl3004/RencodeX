<!--
  TimeEdit — un temps à régler dans le Studio : ‹ champ › et « Ici » (image affichée). ‹ › : une image par clic, 100 ms
  avec Maj. Le champ accepte « 1:20,5 » ou « 1:02:03,250 » ; Entrée valide, Échap annule.
-->
<script lang="ts">
  import { ChevronLeft, ChevronRight } from "@lucide/svelte";
  import { Button, Field } from "#components/base";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { parseTimeInput } from "#lib/subtitles/syncModel";
  import { clock } from "#lib/sync/studioRows";

  let { label, of, ms, frameMs, disabled = false, onset, onhere }: {
    label: string;
    /** Élément réglé, pour les lecteurs d'écran (« de la réplique 3 »). */
    of: string;
    ms: number;
    frameMs: number;
    disabled?: boolean;
    onset: (ms: number) => void;
    onhere: () => void;
  } = $props();

  let text = $state<string | null>(null);
  function commit() {
    const raw = text;
    text = null;
    if (raw === null || raw === clock(ms, 3)) return;
    const v = parseTimeInput(raw);
    if (v === null) notice.show(`Temps illisible : « ${raw.trim()} ». Exemples : 1:20,5 ou 1:02:03,250.`);
    else onset(v);
  }
  const step = (e: MouseEvent, dir: 1 | -1) => onset(ms + dir * (e.shiftKey ? 100 : frameMs));
</script>

<span class="te" role="group" aria-label="{label} {of}">
  <span class="ep-k">{label}</span>
  <Button size="sm" variant="ghost" class="te-step" {disabled} title="−1 image ; Maj : −100 ms" aria-label="{label} : −1 image" onclick={(e) => step(e, -1)}><ChevronLeft class="ico-sm" aria-hidden="true" /></Button>
  <Field size="sm" mono class="te-field" {disabled} aria-label="{label} {of}" value={text ?? clock(ms, 3)}
    oninput={(e) => (text = e.currentTarget.value)} onblur={commit}
    onkeydown={(e) => {
      if (e.key === "Enter") { e.preventDefault(); commit(); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); text = null; e.currentTarget.blur(); }
    }} />
  <Button size="sm" variant="ghost" class="te-step" {disabled} title="+1 image ; Maj : +100 ms" aria-label="{label} : +1 image" onclick={(e) => step(e, 1)}><ChevronRight class="ico-sm" aria-hidden="true" /></Button>
  <Button size="sm" variant="secondary" class="te-here" {disabled} title="{label} à l'image affichée" onclick={onhere}>Ici</Button>
</span>

<style>
  .te { display: inline-flex; align-items: center; gap: var(--sp-1); min-width: 0; }
  .te .ep-k { margin-right: var(--sp-2); }
  .te :global(.btn.te-step) { width: 18px; padding: 0; justify-content: center; }
  .te :global(input.te-field) { width: 5.6rem; padding-inline: var(--sp-3); text-align: right; font-size: var(--fs-xs); }
  .te :global(.btn.te-here) { padding-inline: var(--sp-3); margin-left: var(--sp-1); }
</style>

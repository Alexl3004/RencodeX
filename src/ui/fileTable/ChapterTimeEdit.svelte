<script lang="ts">
  // Début de chapitre éditable en place : double-clic → champ de saisie (« 1:02:03.250 »).
  // Entrée / perte de focus = valider, Échap = annuler. `onsave` reçoit le timecode saisi en secondes
  // (la validation métier — voisins, durée du fichier — reste côté appelant).
  import { tick } from "svelte";
  import { Button } from "#components/base";
  import { formatTimecode, formatTimecodeMs, parseTimecode } from "#lib/stores/encoding/chapterEdits";

  type Props = {
    /** Début actuel en secondes. */
    secs: number;
    editable?: boolean;
    /** Saisie illisible (« abc », « 1:75 »…) : l'appelant peut le signaler. */
    oninvalid?: (text: string) => void;
    onsave: (secs: number) => void;
  };
  let { secs, editable = true, oninvalid, onsave }: Props = $props();

  let editing = $state(false);
  let input = $state<HTMLInputElement | null>(null);
  let cancelled = false;

  /** Passe en saisie (utilisable via `bind:this` : le menu contextuel des chapitres ouvre l'édition du début). */
  export async function start() {
    if (!editable) return;
    cancelled = false;
    editing = true;
    await tick();
    input?.focus();
    input?.select();
  }

  function commit() {
    if (!editing) return;
    editing = false;
    if (cancelled) return;
    const text = (input?.value ?? "").trim();
    const next = parseTimecode(text);
    if (next === null) { oninvalid?.(text); return; }
    if (Math.abs(next - secs) >= 0.0005) onsave(next);
  }
</script>

{#if editing}
  <input
    bind:this={input}
    type="text"
    class="cti-input"
    value={formatTimecodeMs(secs)}
    inputmode="decimal"
    spellcheck="false"
    aria-label="Début du chapitre (h:mm:ss)"
    onclick={(e) => e.stopPropagation()}
    ondblclick={(e) => e.stopPropagation()}
    onblur={commit}
    onkeydown={(e) => {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); input?.blur(); }
      else if (e.key === "Escape") { e.preventDefault(); cancelled = true; input?.blur(); }
    }}
  />
{:else}
  <Button
    variant="bare"
    class="cti-text {editable ? 'cti-text--editable' : ''}"
    disabled={!editable}
    title={editable ? `${formatTimecodeMs(secs)} — double-clic pour décaler le début` : formatTimecodeMs(secs)}
    ondblclick={(e) => { e.stopPropagation(); start(); }}
    onkeydown={(e) => { if (editable && (e.key === "F2" || e.key === "Enter")) { e.preventDefault(); e.stopPropagation(); start(); } }}
  >{formatTimecode(secs)}</Button>
{/if}

<style>
  /* Le texte cliquable est rendu par <Button variant="bare"> : ses classes se ciblent en :global, préfixées .btn-bare. */
  :global(.btn-bare.cti-text),
  .cti-input {
    flex: none;
    box-sizing: border-box;
    min-width: 50px;
    padding: 0 4px;
    margin: 0;
    font: inherit;
    font-variant-numeric: tabular-nums;
    line-height: 1.4;
    border-radius: var(--radius-xs);
    border: 1px solid transparent;
  }
  :global(.btn-bare.cti-text) {
    color: var(--color-accent);
    background: transparent;
    text-align: left;
    user-select: none;
  }
  :global(.btn-bare.cti-text:disabled) { cursor: default; opacity: 1; }
  :global(.btn-bare.cti-text--editable) { cursor: text; }
  :global(.btn-bare.cti-text--editable:hover),
  :global(.btn-bare.cti-text--editable:focus-visible) {
    background: color-mix(in srgb, var(--color-accent) 8%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 25%, transparent);
  }
  .cti-input {
    width: 96px;
    color: var(--color-text);
    background: var(--color-surface);
    border-color: var(--color-accent);
    box-shadow: var(--shadow-focus);
  }
</style>

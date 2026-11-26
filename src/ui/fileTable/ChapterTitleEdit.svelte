<script lang="ts">
  // Titre de chapitre éditable en place : double-clic → champ de saisie.
  // Entrée / perte de focus = valider, Échap = annuler. Partagé par le panneau de pistes
  // et la fiche d'informations du fichier (aucune fenêtre supplémentaire).
  import { tick } from "svelte";
  import { Button } from "#components/base";

  type Props = {
    /** Titre actuel (vide = chapitre sans titre, affiché via `placeholder`). */
    title: string;
    /** Libellé de repli affiché en atténué quand le titre est vide (« Chapitre 3 »). */
    placeholder: string;
    editable?: boolean;
    onsave: (title: string) => void;
  };
  let { title, placeholder, editable = true, onsave }: Props = $props();

  let editing = $state(false);
  let input = $state<HTMLInputElement | null>(null);
  let cancelled = false;

  /** Passe en saisie (utilisable via `bind:this` : le parent peut ouvrir l'édition d'un titre qu'il vient de créer). */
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
    const next = (input?.value ?? title).trim();
    if (next !== title.trim()) onsave(next);
  }
</script>

{#if editing}
  <input
    bind:this={input}
    type="text"
    class="cte-input"
    value={title}
    {placeholder}
    spellcheck="false"
    aria-label="Titre du chapitre"
    onclick={(e) => e.stopPropagation()}
    ondblclick={(e) => e.stopPropagation()}
    onblur={commit}
    onkeydown={(e) => {
      // Évite les raccourcis globaux (flèches, espace, Échap qui fermerait la fiche…).
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); input?.blur(); }
      else if (e.key === "Escape") { e.preventDefault(); cancelled = true; input?.blur(); }
    }}
  />
{:else}
  <Button
    variant="bare"
    class="cte-text {!title.trim() ? 'cte-text--empty' : ''} {editable ? 'cte-text--editable' : ''}"
    disabled={!editable}
    title={editable ? `${title.trim() || placeholder} — double-clic pour renommer` : title.trim() || placeholder}
    ondblclick={(e) => { e.stopPropagation(); start(); }}
    onkeydown={(e) => { if (editable && (e.key === "F2" || e.key === "Enter")) { e.preventDefault(); e.stopPropagation(); start(); } }}
  >{title.trim() || placeholder}</Button>
{/if}

<style>
  /* Le texte cliquable est rendu par <Button variant="bare"> : ses classes se ciblent en :global, préfixées .btn-bare. */
  :global(.btn-bare.cte-text),
  .cte-input {
    min-width: 0;
    max-width: 220px;
    box-sizing: border-box;
    padding: 1px 6px;
    margin: 0;
    font: inherit;
    line-height: 1.4;
    border-radius: var(--radius-xs);
    border: 1px solid transparent;
  }
  :global(.btn-bare.cte-text) {
    flex: 0 1 auto;
    color: var(--color-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    user-select: none;
    text-align: left;
    background: transparent;
  }
  :global(.btn-bare.cte-text:disabled) { cursor: default; opacity: 1; }
  :global(.btn-bare.cte-text--empty) { color: var(--color-subtext2); font-style: italic; }
  :global(.btn-bare.cte-text--editable) { cursor: text; }
  :global(.btn-bare.cte-text--editable:hover),
  :global(.btn-bare.cte-text--editable:focus-visible) {
    background: color-mix(in srgb, var(--color-accent) 8%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 25%, transparent);
  }
  .cte-input {
    flex: 0 1 220px;
    width: 220px;
    color: var(--color-text);
    background: var(--color-surface);
    border-color: var(--color-accent);
    box-shadow: var(--shadow-focus);
  }
</style>

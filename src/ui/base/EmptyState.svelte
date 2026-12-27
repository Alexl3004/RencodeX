<!--
  EmptyState — état vide / chargement, sans icône décorative.
  « line » (défaut) : UNE ligne grise en haut à gauche (style Explorateur) — inspecteur, listes, journal.
  « zone »          : même texte, centré dans une zone entière (fenêtres Statistiques).
  Le vide de la TABLE de fichiers (`ui/fileTable/EmptyState.svelte`, raccourcis + formats) reste distinct.

  Chargement : `busy` ajoute le Loader de l'app ; `delay` (ms) n'affiche RIEN avant ce délai, pour qu'un
  chargement rapide ne produise aucun flash de « Chargement… » (200 ms recommandé).
-->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import Button from "./Button.svelte";
  import Loader from "../Loader.svelte";

  interface Props {
    title: string;
    description?: string;
    action?: { label: string; onClick: () => void };
    variant?: "line" | "zone";
    busy?: boolean;
    delay?: number;
  }

  let { title, description, action, variant = "line", busy = false, delay = 0 }: Props = $props();

  let visible = $state(untrack(() => delay <= 0));
  onMount(() => {
    if (visible) return;
    const t = setTimeout(() => (visible = true), delay);
    return () => clearTimeout(t);
  });
</script>

{#if visible}
  {#if variant === "zone"}
    <div class="ez" role="status">
      <p class="ez-title">{#if busy}<Loader size={12} />{/if}{title}</p>
      {#if description}<p class="ez-desc">{description}</p>{/if}
      {#if action}<Button size="sm" variant="secondary" onclick={action.onClick}>{action.label}</Button>{/if}
    </div>
  {:else}
    <div class="el flex flex-col items-start gap-1 py-2" role="status">
      <p class="m-0 text-subtext text-meta inline-flex items-center gap-1.5">{#if busy}<Loader size={10} />{/if}{title}</p>
      {#if description}<p class="m-0 text-subtext2 text-meta">{description}</p>{/if}
      {#if action}<Button size="sm" variant="ghost" onclick={action.onClick}>{action.label}</Button>{/if}
    </div>
  {/if}
{/if}

<style>
  /* Marge du conteneur : 12 px par défaut, réglable (--empty-pad) là où le reste est aligné à 16 px (inspecteur). */
  .el { padding-inline: var(--empty-pad, var(--sp-5)); }
  .ez {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 48px 24px;
    text-align: center;
  }
  .ez-title {
    margin: 0;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: var(--fs-sm);
    font-weight: 600;
    color: var(--color-text);
  }
  .ez-desc {
    margin: 0 0 8px;
    max-width: 360px;
    font-size: var(--fs-sm);
    line-height: 1.5;
    color: var(--color-subtext);
  }
</style>

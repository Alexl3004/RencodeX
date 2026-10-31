<!--
  ChapitreGroup — un fichier cible dans la vue multi de l'onglet Chapitre (lot C3), LECTURE SEULE.
  Même architecture que PisteGroup : en-tête cliquable (replie / déplie) avec nom (tronqué, infobulle)
  et « N chapitres » ; bouton « Éditer » à droite (libellé masqué sous 340 px) → bascule en mono.
  Sans chapitre : « pas de chapitres », pas de chevron, en-tête non cliquable, message dans le groupe.
  Lignes : n°, heure, titre en TEXTE STATIQUE sélectionnable (ChapterTimeEdit / ChapterTitleEdit ne
  sont pas utilisés : ils rendent un bouton non sélectionnable ; aucune modification de ces composants).
-->
<script lang="ts">
  import { ChevronDown, Pencil } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { slide } from "svelte/transition";
  import { motionMs } from "#lib/motion";
  import { chapterCountText, type FormattedChapter } from "#lib/inspector/chaptersModel";
  import type { AppFile } from "#lib/stores/types";

  type Props = {
    file: AppFile;
    chapters: FormattedChapter[];
    expanded: boolean;
    onToggle: () => void;
    onEditFile: () => void;
  };
  let { file, chapters, expanded, onToggle, onEditFile }: Props = $props();

  let width = $state(0);
  const compact = $derived(width > 0 && width < 340);
  const empty = $derived(chapters.length === 0);
  const bodyId = $derived(`chapitres-${file.path}`.replace(/\s+/g, "_"));
</script>

<section class="grp" bind:clientWidth={width} aria-label={file.filename}>
  <div class="grp-head">
    {#snippet title()}
      <span class="flex min-w-0 flex-1 flex-col">
        <span class="truncate text-body" title={file.filename}>{file.filename}</span>
        <span class="truncate text-meta text-subtext" title={chapterCountText(chapters.length)}>{chapterCountText(chapters.length)}</span>
      </span>
    {/snippet}

    {#if empty}
      <div class="flex min-w-0 flex-1 items-center gap-2 px-2 py-1 text-left">
        <span class="w-3.5 shrink-0"></span>
        {@render title()}
      </div>
    {:else}
      <Button
        variant="ghost"
        size="sm"
        class="min-w-0 flex-1"
        aria-expanded={expanded}
        aria-controls={bodyId}
        onclick={onToggle}
      >
        <span class="flex w-full min-w-0 items-center gap-2 text-left">
          <ChevronDown
            size={14}
            aria-hidden="true"
            class={["shrink-0 text-subtext transition-transform", !expanded && "-rotate-90"]}
          />
          {@render title()}
        </span>
      </Button>
    {/if}

    <Button
      variant="ghost"
      size="sm"
      class="shrink-0"
      title="Éditer ce fichier"
      aria-label={`Éditer ${file.filename}`}
      onclick={onEditFile}
    >
      <Pencil size={14} aria-hidden="true" />{#if !compact}Éditer{/if}
    </Button>
  </div>

  {#if empty}
    <p class="m-0 px-3 py-3 text-center text-meta text-subtext">Aucun chapitre pour ce fichier</p>
  {:else if expanded}
    <ol id={bodyId} class="m-0 flex list-none flex-col gap-1 px-3 py-2" transition:slide={{ duration: motionMs(120) }}>
      {#each chapters as c (c.num)}
        <li class="flex items-baseline gap-2 text-body">
          <span class="w-5 shrink-0 text-right text-subtext text-meta tabular-nums">{c.num}</span>
          <span class="w-14 shrink-0 text-accent-ink tabular-nums select-text">{c.time}</span>
          <span class={["min-w-0 flex-1 truncate select-text", c.hasTitle ? "text-text" : "text-subtext italic"]} title={c.title}>{c.title}</span>
        </li>
      {/each}
    </ol>
  {/if}
</section>

<style>
  /* Groupe par fichier : même gabarit que les sections de l'onglet Commande (pleine largeur, filet fin). */
  .grp { border-bottom: 1px solid var(--row-line); }
  .grp-head { display: flex; align-items: center; gap: var(--sp-3); padding: 0 var(--sp-4) 0 var(--sp-3); background: var(--sub-head-bg); min-height: 40px; }
  .grp-head :global(.btn) { border-radius: 0; }
</style>

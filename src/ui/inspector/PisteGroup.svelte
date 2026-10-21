<!--
  PisteGroup — un fichier cible dans la vue multi de l'onglet Pistes (lot B2b-3b).
  En-tête cliquable (replie / déplie le groupe) : nom (tronqué, infobulle), taille, nombre de pistes,
  avertissements (omis à zéro) ; bouton « Éditer » à droite (« Éditer ce fichier » : bascule en mono).
  Cartes : PisteCard `editable={false}` + `expanded` : lecture seule, AUCUN handler d'édition (no-op).
  L'avertissement reste visible sur chaque carte (icône + infobulle), comme en mono.
  Écart avec la spec (additions optionnelles, nécessaires aux modes Avant / Diff et aux infobulles) :
  `before` (vues source par index de flux) et `warningsOf` (messages d'une piste).
  En-tête sur deux lignes (nom / méta) : à 320 px, une seule ligne ne laisserait rien au nom.
-->
<script lang="ts">
  import { ChevronDown, Pencil } from "@lucide/svelte";
  import { Button } from "$components/base";
  import { slide } from "svelte/transition";
  import { motionMs } from "$lib/motion";
  import PisteCard from "./PisteCard.svelte";
  import type { PisteCardMode } from "$lib/inspector/pisteCardModel";
  import { computeDelta } from "$lib/inspector/trackDelta";
  import type { TrackView } from "$lib/inspector/tracksModel";
  import type { AppFile } from "$lib/stores/types";

  type Props = {
    file: AppFile;
    tracks: TrackView[];
    mode: PisteCardMode;
    expanded: boolean;
    onToggleGroup: () => void;
    onEditFile: () => void;
    warningsCount: number;
    /** Taille déjà formatée par le parent. */
    size: string;
    before?: ReadonlyMap<number, TrackView>;
    warningsOf?: (track: TrackView) => readonly string[];
    /** Nombre de pistes du fichier avant filtrage (l'en-tête annonce le fichier, pas le filtre). */
    trackTotal?: number;
  };

  let { file, tracks, mode, expanded, onToggleGroup, onEditFile, warningsCount, size, before, warningsOf, trackTotal }: Props =
    $props();

  let width = $state(0);
  const compact = $derived(width > 0 && width < 340);
  const total = $derived(trackTotal ?? tracks.length);
  const bodyId = $derived(`groupe-${file.path}`.replace(/\s+/g, "_"));

  const noop = () => {};
</script>

<section class="rounded-card border border-border bg-panel" bind:clientWidth={width} aria-label={file.filename}>
  <div class="flex items-center gap-1">
    <Button
      variant="ghost"
      size="sm"
      class="min-w-0 flex-1"
      aria-expanded={expanded}
      aria-controls={bodyId}
      onclick={onToggleGroup}
    >
      <span class="flex w-full min-w-0 items-center gap-2 text-left">
        <ChevronDown
          size={14}
          aria-hidden="true"
          class={["shrink-0 text-subtext transition-transform", !expanded && "-rotate-90"]}
        />
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="truncate text-body" title={file.filename}>{file.filename}</span>
          <span class="truncate text-meta text-subtext">
            {size} · {total} piste{total > 1 ? "s" : ""}{#if warningsCount > 0}
              · <span class="text-warning">{warningsCount} avertissement{warningsCount > 1 ? "s" : ""}</span>{/if}
          </span>
        </span>
      </span>
    </Button>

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

  {#if expanded}
    <div id={bodyId} class="flex flex-col gap-2 border-t border-border p-2" transition:slide={{ duration: motionMs(120) }}>
      {#each tracks as t (t.index)}
        {@const b = before?.get(t.index)}
        <PisteCard
          track={mode === "before" ? (b ?? t) : t}
          {mode}
          delta={mode === "diff" && b ? computeDelta(b, t) : undefined}
          editable={false}
          expanded={true}
          onToggle={noop}
          onChange={noop}
          onLangChange={noop}
          onNameChange={noop}
          onFlagChange={noop}
          warnings={mode === "before" ? undefined : warningsOf?.(t)}
        />
      {:else}
        <p class="m-0 py-2 text-center text-meta text-subtext">Aucune piste ne correspond au filtre.</p>
      {/each}
    </div>
  {/if}
</section>

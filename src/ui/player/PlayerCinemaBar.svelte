<!--
  PlayerCinemaBar — commandes du lecteur agrandi, posées sur le bas de l'image : barre à chapitres, lecture, temps,
  comparaison et loupe (fichier terminé), pistes en menus, volume. Présentation seule : tout l'état vient de MediaPlayer.
  Les largeurs sont fixes : changer de piste, de version ou d'état ne déplace rien.
-->
<script lang="ts">
  import { AudioLines, Captions, Columns2, Pause, Play, RotateCcw, RotateCw, Search } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { segmentAt, type ScrubSegment } from "#lib/inspector/playerScrub";
  import { playerTimecode } from "#lib/inspector/playerTracks";
  import PlayerScrub from "./PlayerScrub.svelte";
  import VolumeControl from "./VolumeControl.svelte";
  import type { PlayerLens } from "./playerLens.svelte";
  import "./onImage.css";

  let {
    segments, currentMs, totalMs, playing, blur, audioLabel, subLabel, audioCount, subCount, menuOpen, canCompare, comparing, lens,
    onseek, onjump, ontoggle, oncompare, onprepare, ontracks, thumb,
  }: {
    segments: ScrubSegment[];
    currentMs: number;
    totalMs: number;
    playing: boolean;
    blur: boolean;
    audioLabel: string;
    subLabel: string;
    /** Nombre de choix : aucun ou un seul = bouton grisé, à la même place. */
    audioCount: number;
    subCount: number;
    menuOpen: "audio" | "sub" | null;
    /** Fichier terminé : comparaison et loupe. */
    canCompare: boolean;
    comparing: boolean;
    lens: PlayerLens;
    onseek: (ms: number) => void;
    onjump: (deltaMs: number) => void;
    ontoggle: () => void;
    oncompare: () => void;
    /** Survol de « Comparer » : images préparées d'avance. */
    onprepare: () => void;
    ontracks: (e: MouseEvent, kind: "audio" | "sub") => void;
    thumb: (ms: number) => Promise<string | null>;
  } = $props();

  const chapter = $derived(segmentAt(segments, currentMs).title);
</script>

<div class="mp-ctrl pc on-image">
  <PlayerScrub {segments} {currentMs} {totalMs} {blur} {onseek} {thumb} />
  <div class="pc-bar" role="toolbar" aria-label="Lecture">
    <Button variant="ghost" class="pc-sq" aria-label="Reculer de 5 secondes" title="−5 s (←)" onclick={() => onjump(-5000)}><RotateCcw class="ico" aria-hidden="true" /></Button>
    <Button variant="bare" class="pc-play" aria-label={playing ? "Pause" : "Lecture"} title="{playing ? 'Pause' : 'Lecture'} (Espace)" onclick={ontoggle}>
      {#if playing}<Pause class="ico" fill="currentColor" aria-hidden="true" />{:else}<Play class="ico" fill="currentColor" aria-hidden="true" />{/if}
    </Button>
    <Button variant="ghost" class="pc-sq" aria-label="Avancer de 5 secondes" title="+5 s (→)" onclick={() => onjump(5000)}><RotateCw class="ico" aria-hidden="true" /></Button>
    <span class="pc-time"><b>{playerTimecode(currentMs)}</b> / {playerTimecode(totalMs)}</span>
    <span class="pc-chapter truncate" title={chapter || undefined}>{chapter}</span>
    {#if canCompare}
      <Button variant="secondary" class="pc-text" aria-pressed={comparing} title="Comparer la source et la sortie (C) · maintenir C : voir l'autre version" onclick={oncompare} onpointerenter={onprepare}>
        <Columns2 class="ico" aria-hidden="true" />Comparer
      </Button>
      <Button
        variant="ghost" class="pc-sq" aria-pressed={lens.on} aria-label="Loupe" aria-haspopup="menu"
        title="Loupe ×{lens.zoom} — molette : zoom · Maj + molette : taille · clic droit : réglages"
        onclick={() => lens.toggle()} oncontextmenu={(e) => lens.openMenu(e)}
      ><Search class="ico" aria-hidden="true" /></Button>
    {/if}
    <Button variant="secondary" class="pc-text pc-track" disabled={audioCount < 2} title="Piste audio : {audioLabel}" aria-label="Piste audio : {audioLabel}" aria-haspopup="menu" aria-expanded={menuOpen === "audio"} onclick={(e) => ontracks(e, "audio")}>
      <AudioLines class="ico" aria-hidden="true" /><span class="truncate">{audioLabel}</span>
    </Button>
    <Button variant="secondary" class="pc-text pc-track" disabled={subCount < 2} title="Sous-titre : {subLabel}" aria-label="Sous-titre : {subLabel}" aria-haspopup="menu" aria-expanded={menuOpen === "sub"} onclick={(e) => ontracks(e, "sub")}>
      <Captions class="ico" aria-hidden="true" /><span class="truncate">{subLabel}</span>
    </Button>
    <VolumeControl overlay />
  </div>
</div>

<style>
  .pc { padding: calc(var(--sp-7) * 2) var(--sp-7) var(--sp-6); background: var(--player-caption); }
  .pc-bar { display: flex; align-items: center; gap: var(--sp-3); min-width: 0; margin-top: var(--sp-2); }
  .pc-bar :global(.btn.pc-sq) { flex: none; width: var(--ctl-h-md); padding: 0; }
  .pc-bar :global(.pc-play) {
    flex: none; display: grid; place-items: center; width: var(--ctl-h-lg); height: var(--ctl-h-lg); border-radius: 50%;
    background: var(--player-fg); color: var(--color-viewer);
  }
  .pc-bar :global(.pc-play:hover) { background: color-mix(in srgb, var(--player-fg) 86%, var(--color-viewer)); }
  .pc-time { flex: none; min-width: 7.5rem; padding-left: var(--sp-4); font-size: var(--fs-sm); color: var(--color-subtext); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .pc-time b { font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .pc-chapter { flex: 1 1 0; min-width: 0; font-size: var(--fs-sm); color: var(--color-subtext); }
  .pc-bar :global(.btn.pc-text) { flex: none; color: var(--color-text); }
  .pc-bar :global(.btn.pc-text:disabled) { opacity: 1; color: var(--color-subtext); }
  .pc-bar :global(.btn.pc-track) { width: 11rem; justify-content: flex-start; }
  @container (max-width: 1000px) { .pc-bar :global(.btn.pc-track) { width: 8rem; } }
  @container (max-width: 760px) { .pc-bar :global(.btn.pc-track) { width: 6.5rem; } .pc-time { min-width: 0; } .pc { padding-inline: var(--sp-5); } }
</style>

<!--
  FollowButton — marque-page « Suivre » d'un titre (semaine et Ma liste). Plein = suivi.
  `known` : ce qu'on savait du titre, pour le reprendre après un retrait s'il n'est plus au calendrier.
-->
<script lang="ts">
  import { tick } from "svelte";
  import { Bookmark } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { releases } from "#lib/stores/app/releases.svelte";
  import type { FollowedTitle } from "#lib/stores/app/releasesModel";

  let { id, title, known }: { id: string; title: string; known?: FollowedTitle } = $props();

  let el = $state<HTMLButtonElement | null>(null);
  const on = $derived(releases.isFollowed(id));

  async function toggle() {
    releases.toggleFollow(id, known);
    // Le titre change de place dans sa journée : le navigateur retire le focus d'un élément déplacé.
    await tick();
    el?.focus({ preventScroll: true });
  }
</script>

<Button bind:el variant="bare" class="follow {on ? 'follow--on' : ''}" aria-pressed={on} aria-label="Suivre {title}" title={on ? "Ne plus suivre" : "Suivre"} onclick={() => void toggle()}>
  <Bookmark class="ico-sm" fill={on ? "currentColor" : "none"} aria-hidden="true" />
</Button>

<style>
  :global(.btn-bare.follow) {
    flex: none; display: grid; place-items: center; width: var(--ctl-h-sm); height: var(--ctl-h-sm);
    border-radius: var(--r-ctl); color: var(--color-subtext);
  }
  :global(.btn-bare.follow:hover) { background: var(--pressed-veil); color: var(--color-text); }
  :global(.btn-bare.follow:active) { background: var(--press-veil); }
  :global(.btn-bare.follow--on), :global(.btn-bare.follow--on:hover) { color: var(--color-accent); }
</style>

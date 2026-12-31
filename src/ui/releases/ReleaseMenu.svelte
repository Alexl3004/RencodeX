<!--
  ReleaseMenu — clic droit (ou Maj+F10) dans l'espace « Sorties ».
    Sur un titre : voir la fiche, suivre, masquer le titre ou l'une de ses plateformes. Titre déjà masqué (recherche) : le réafficher.
    Sur une plateforme de la navigation : la masquer.
  Tout masquage s'annule depuis la barre de tête (ReleasesHead), ou plus tard depuis « Masqués ».
-->
<script lang="ts" module>
  import type { FollowedTitle, Release } from "#lib/stores/app/releasesModel";

  export type ReleaseMenuTarget = { x: number; y: number } & (
    | { release: Release | FollowedTitle; view: () => void }
    | { platform: string }
  );
</script>

<script lang="ts">
  import { Menu, MenuItem, MenuSeparator } from "#components/base";
  import { releases } from "#lib/stores/app/releases.svelte";
  import { hidePlatformLabel, platformsOf } from "#lib/stores/app/releasesModel";

  let { menu, onclose }: { menu: ReleaseMenuTarget | null; onclose: () => void } = $props();

  /** Agir avant de fermer : une fois `menu` vidé, le titre visé n'est plus lisible. */
  function act(fn: () => void) {
    fn();
    onclose();
  }
</script>

{#snippet platform(name: string)}
  <MenuItem onclick={() => act(() => releases.hidePlatform(name))}>{hidePlatformLabel(name)}</MenuItem>
{/snippet}

{#if menu && "platform" in menu}
  <Menu x={menu.x} y={menu.y} {onclose} label="Plateforme : {menu.platform}">{@render platform(menu.platform)}</Menu>
{:else if menu}
  {@const { release: r, view } = menu}
  <Menu x={menu.x} y={menu.y} {onclose} label="Sortie : {r.title}">
    <MenuItem onclick={() => act(view)}>Voir la fiche</MenuItem>
    {#if releases.isHidden(r.id)}
      <MenuItem onclick={() => act(() => releases.showTitle(r.id))}>Réafficher ce titre</MenuItem>
    {:else}
      <MenuItem onclick={() => act(() => releases.toggleFollow(r.id))}>{releases.isFollowed(r.id) ? "Ne plus suivre" : "Suivre"}</MenuItem>
      <MenuSeparator />
      <MenuItem onclick={() => act(() => releases.hideTitle(r.id))}>Masquer ce titre</MenuItem>
      {#each platformsOf(r).filter((p) => !releases.hidden.platforms.includes(p)) as p (p)}{@render platform(p)}{/each}
    {/if}
  </Menu>
{/if}

<!--
  SpaceView — espace de travail affiché EN PLACE (direction « Studio »), à la place de l'Accueil (file + inspecteur,
  qui restent montés et masqués : défilement et sélection conservés).

  Affiché quand la fenêtre courante du store `windows` appartient à un espace (#lib/stores/app/spacesModel) ; Logs reste
  une console flottante (AppWindow). Le store n'a pas changé : ouverture, garde de fermeture, ancres, sous-vues.
    Gauche : nom de l'espace + ses sections (comme les Paramètres de Windows 11) ; l'Aide y ajoute « Visite guidée ».
    Droite : barre de tête (« ← File d'attente », titre de la section) + contenu de la section (composant existant de
             `src/ui/windows/`, inchangé), seul à défiler.
  Paramètres : même colonne, rangée par familles (Interface, Encodage, Services en ligne, Médiathèque et données) sous
  « Vue d'ensemble » ; la barre de tête affiche « Famille › Section ». Chaque page montre toutes ses sections à la suite
  (SettingPage `nav`), avec un sommaire « Sur cette page » à droite.
  Sorties : une seule section ; la colonne porte ses semaines et ses filtres (ReleasesNav), la barre de tête sa semaine
  (ReleasesHead).
  Retour à la file : bouton, ou Échap hors champ de saisie / menu / modale (garde de fermeture consultée).
  Ancres (`windows.pendingAnchor`) : appliquées au contenu une fois monté, comme dans l'ancienne fenêtre d'outil.
  Changement de page (section, espace) : la nouvelle page arrive en fondu seul (100 ms × --motion-scale), l'ancienne
  part tout de suite (rien à attendre, page cliquable dès la première image). Au clavier (raccourcis, Tab + Entrée) :
  instantané ; « Aucun » : instantané.
-->
<script lang="ts">
  import { tick } from "svelte";
  import { ArrowLeft, Compass } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { WINDOWS_CONTENT, type WindowId } from "#lib/stores/app/windowsModel";
  import { sectionGroup, sectionLabel, spaceOf } from "#lib/stores/app/spacesModel";
  import { spaceMemory } from "#lib/stores/app/spaceMemory.svelte";
  import { goToAnchor } from "#lib/searchHighlight";
  import { isEditableTarget } from "#lib/ui/focusZones";
  import { COMPONENTS } from "#components/windows/windowComponents";
  import { lastInputWasKeyboard } from "#lib/motion";
  import ReleasesNav from "#components/releases/ReleasesNav.svelte";
  import ReleasesHead from "#components/releases/ReleasesHead.svelte";

  const cur = $derived(windows.current);
  const space = $derived(spaceOf(cur?.id));
  // Dernière section de l'espace : le rail la rouvrira (voir spaceMemory).
  $effect(() => { if (cur) spaceMemory.remember(cur.id); });

  let hostEl = $state<HTMLElement | null>(null);

  function open(id: WindowId) {
    if (id !== cur?.id) void windows.open({ id });
  }

  function back() {
    if (cur) void windows.requestClose(cur.id);
  }

  // Échap : retour à la file, seulement si rien d'autre ne le traite (champ, menu, modale, palette).
  function onKey(e: KeyboardEvent) {
    if (e.key !== "Escape" || !space || e.defaultPrevented || isEditableTarget(e.target)) return;
    if (document.querySelector('[role="menu"], [aria-modal="true"], [data-surface="palette"]')) return;
    e.preventDefault();
    back();
  }

  // Ancre en attente : appliquée une fois le contenu (re)monté.
  $effect(() => {
    const p = windows.pendingAnchor;
    void windows.seq;
    const host = hostEl;
    if (!p || !host || windows.current?.id !== p.id) return;
    let cancelled = false;
    void tick().then(() => {
      if (cancelled) return;
      windows.consumeAnchor(p.nonce);
      goToAnchor(host, p.anchor);
    });
    return () => { cancelled = true; };
  });
</script>

<svelte:window onkeydown={onKey} />

{#if cur && space}
  {@const id = cur.id}
  {@const key = WINDOWS_CONTENT[id]}
  {@const Content = key === "tour" ? null : COMPONENTS[key]}
  <!-- Repère principal quand un espace est ouvert (la file, autre <main>, est alors masquée). -->
  <main class="space" data-space={space.id} aria-label={space.label}>
    <nav class="sp-nav" aria-label="Sections — {space.label}">
      <div class="sp-nav-head"><h2 class="sp-nav-title">{space.label}</h2></div>
      {#if space.id === "releases"}<ReleasesNav />{:else}
      <div class="sp-nav-list">
        {#each space.sections as s, i (s.windowId)}
          {#if s.group && s.group !== space.sections[i - 1]?.group}
            <span class="sp-nav-cap">{s.group}</span>
          {/if}
          <Button
            variant="ghost"
            class="sp-item {s.windowId === id ? 'sp-item--on' : ''}"
            aria-current={s.windowId === id ? "page" : undefined}
            onclick={() => open(s.windowId)}
          >{s.label}</Button>
        {/each}
        {#if space.id === "help"}
          <Button variant="ghost" class="sp-item" onclick={() => void windows.open({ id: "help-tour" })}>
            <Compass class="ico" aria-hidden="true" /><span>Visite guidée</span>
          </Button>
        {/if}
      </div>
      {/if}
    </nav>

    <section class="sp-main" aria-label={sectionLabel(id) ?? space.label}>
      <header class="sp-head">
        <Button variant="ghost" size="sm" class="sp-back" title="Revenir à la file d'attente (Échap)" onclick={back}>
          <ArrowLeft class="ico" aria-hidden="true" /><span>File d'attente</span>
        </Button>
        <span class="sp-sep" aria-hidden="true"></span>
        {#if space.id === "releases"}<ReleasesHead />{:else}<h1 class="sp-title">{sectionLabel(id) ?? space.label}</h1>{/if}
      </header>
      <div class="sp-scroll">
        <div class="sp-host" role="region" aria-label={sectionLabel(id) ?? space.label} data-app-window={id} data-surface="window" bind:this={hostEl}>
          {#key id}
            <!-- Lu au montage de la page (pas réactif) : clic → fondu, clavier → instantané. -->
            <div class="sp-page" class:sp-page--in={!lastInputWasKeyboard()}>
              {#key windows.seq}
                {#if Content}<Content />{/if}
              {/key}
            </div>
          {/key}
        </div>
      </div>
    </section>
  </main>
{/if}

<style>
  .space { flex: 1 1 0; min-height: 0; min-width: 0; display: flex; background: var(--color-layer-0); }

  /* Navigation de l'espace : même colonne que les vues de la file (--views-w, layer-1). */
  .sp-nav {
    flex: none; width: var(--views-w); min-height: 0; display: flex; flex-direction: column;
    background: var(--color-layer-1); border-right: 1px solid var(--color-border);
  }
  .sp-nav-head {
    flex: none; display: flex; align-items: center; height: var(--bar-h); padding: 0 var(--sp-6);
  }
  .sp-nav-title { margin: 0; font-family: var(--font-display); font-size: var(--fs-subtitle); font-weight: 600; color: var(--color-text); }
  .sp-nav-list { flex: 1 1 0; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-4); }
  .sp-nav :global(.btn.sp-item) {
    flex: none; display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-4);
    width: 100%; height: 32px; min-height: 0; padding: 0 var(--sp-4); border: 0;
    font-size: var(--fs-body-lg); font-weight: 400; color: var(--color-subtext); text-align: left;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .sp-nav :global(.btn.sp-item:hover) { color: var(--color-text); }
  /* Famille (Paramètres) : petit titre en casse normale (comme les titres de groupe du reste de l'app), distinct des
     sections par le poids, la taille et la couleur, et par l'espace au-dessus. */
  .sp-nav-cap {
    flex: none; margin-top: var(--sp-4); padding: var(--sp-4) var(--sp-4) var(--sp-2);
    font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext);
  }
  /* Section affichée : voile neutre + liseré d'accent (même grammaire que le rail et la sélection de ligne). */
  .sp-nav :global(.btn.sp-item--on) { position: relative; color: var(--color-text); font-weight: 600; background-color: var(--pressed-veil); }
  .sp-nav :global(.btn.sp-item--on::before) {
    content: ""; position: absolute; left: 0; top: 8px; bottom: 8px; width: 3px; border-radius: 2px; background: var(--color-accent);
  }

  .sp-main { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .sp-head {
    flex: none; display: flex; align-items: center; gap: var(--sp-4);
    height: var(--bar-h); padding: 0 var(--sp-6) 0 var(--sp-4);
    background: var(--bar-bg); border-bottom: 1px solid var(--color-border);
  }
  .sp-head :global(.btn.sp-back) { gap: var(--sp-2); font-weight: 400; color: var(--color-subtext); }
  .sp-head :global(.btn.sp-back:hover) { color: var(--color-text); }
  .sp-sep { width: 1px; height: var(--sp-6); background: var(--color-border); }
  .sp-title { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-display); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }

  /* Contenu : la section (WindowBody) défile elle-même et garde son pied fixe (Sauvegarder…) ; l'espace lui donne
     toute la hauteur. Largeur de lecture bornée, comme une page de Paramètres. Défilement de secours sur l'hôte pour
     une section qui ne passerait pas par WindowBody. */
  .sp-scroll { flex: 1 1 0; min-height: 0; display: flex; overflow: hidden; }
  .sp-host { flex: 1 1 0; min-height: 0; min-width: 0; display: flex; flex-direction: column; overflow-y: auto; }
  .sp-host > :global(*) { flex: 1 1 0; min-height: 0; min-width: 0; }
  /* Enveloppe de page : transparente pour la mise en page (même règle flex que l'hôte pour le contenu). */
  .sp-page { display: flex; flex-direction: column; }
  .sp-page > :global(*) { flex: 1 1 0; min-height: 0; min-width: 0; }
  .sp-page--in { animation: motion-fade calc(100ms * var(--motion-scale, 1)) ease-out backwards; }
  :global(html[data-motion="none"]) .sp-page--in { animation: none; }
</style>

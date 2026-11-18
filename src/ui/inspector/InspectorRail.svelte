<!--
  InspectorRail — rail d'icônes vertical sur le bord droit de l'inspecteur : Résumé, puis une icône par section
  (Détection, Pistes, Sortie, Vérification, Avancé). Un clic affiche la section sur toute la hauteur, sans « Retour ».
  Sous un filet : « Ouvrir le Studio » (action, pas une section), grisé avec sa raison quand il est indisponible.
  Même grammaire que le rail principal (AppRail) : bouton icône, liseré d'accent sur l'élément affiché.
  Section sans contenu pour la cible (ex. Vérification avant l'encodage) : grisée, la raison en infobulle.
  Clavier : ↑ / ↓ déplacent le focus d'une icône à l'autre (Début / Fin aux extrémités), Entrée ou Espace ouvre.
  Présentation seulement : la section affichée et l'ouverture viennent d'InspectorPanel (aucun accès aux stores).
-->
<script lang="ts" module>
  import type { InspectorSectionId } from "#lib/inspector/inspectorSections";
  /** Entrée du rail : la fiche résumée, ou une section. */
  export type RailId = "resume" | InspectorSectionId;
</script>

<script lang="ts">
  import { Clapperboard, FileOutput, LayoutList, ListVideo, Radar, Settings2, ShieldCheck } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";

  let { active, disabledReason, onselect, inert = false, studioReason = null, onstudio }: {
    /** Entrée affichée (liseré d'accent). */
    active: RailId;
    /** Raison pour laquelle une section est indisponible (`null` = disponible). */
    disabledReason: (id: InspectorSectionId) => string | null;
    onselect: (id: RailId) => void;
    /** Aucune cible : rail affiché mais inactif. */
    inert?: boolean;
    /** Raison pour laquelle le Studio est indisponible (`null` = disponible). */
    studioReason?: string | null;
    /** Ouvre le Studio du fichier ciblé ; absent = pas d'entrée Studio. */
    onstudio?: () => void;
  } = $props();

  const ITEMS: { id: RailId; label: string; icon: typeof Radar; shortcut?: "file-expand" }[] = [
    { id: "resume", label: "Résumé", icon: LayoutList },
    { id: "detection", label: "Détection", icon: Radar },
    { id: "pistes", label: "Pistes", icon: ListVideo, shortcut: "file-expand" },
    { id: "sortie", label: "Sortie", icon: FileOutput },
    { id: "verification", label: "Vérification", icon: ShieldCheck },
    { id: "avance", label: "Avancé", icon: Settings2 },
  ];

  let navEl = $state<HTMLElement | null>(null);
  function onKey(e: KeyboardEvent) {
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(e.key) || !navEl) return;
    const btns = [...navEl.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const i = btns.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "Home" ? 0 : e.key === "End" ? btns.length - 1
      : (i + (e.key === "ArrowDown" ? 1 : -1) + btns.length) % btns.length;
    btns[next]?.focus();
    e.preventDefault();
    // Les flèches restent dans le rail : la file (navigation clavier globale) ne doit pas bouger.
    e.stopPropagation();
  }
</script>

<nav class="irail" aria-label="Sections de l'inspecteur" bind:this={navEl}>
  {#each ITEMS as it (it.id)}
    {@const Icon = it.icon}
    {@const reason = inert ? "Aucun fichier sélectionné" : it.id === "resume" ? null : disabledReason(it.id)}
    {@const on = !inert && active === it.id}
    <Button
      variant="ghost"
      class="irail-btn {on ? 'irail-btn--on' : ''}"
      aria-label={it.label}
      aria-current={on ? "true" : undefined}
      disabled={!!reason}
      title={reason ? `${it.label} · ${reason}` : it.shortcut ? withShortcut(it.label, it.shortcut) : it.label}
      onclick={() => onselect(it.id)}
      onkeydown={onKey}
    >
      <Icon class="irail-ico" aria-hidden="true" />
    </Button>
  {/each}
  {#if onstudio}
    <span class="irail-sep" aria-hidden="true"></span>
    <Button
      variant="ghost"
      class="irail-btn"
      aria-label="Ouvrir le Studio"
      disabled={!!studioReason}
      title={studioReason ? `Studio · ${studioReason}` : withShortcut("Ouvrir le Studio : calage, chapitres, coupes, pistes", "open-studio")}
      onclick={() => onstudio?.()}
      onkeydown={onKey}
    >
      <Clapperboard class="irail-ico" aria-hidden="true" />
    </Button>
  {/if}
</nav>

<style>
  .irail {
    flex: none;
    width: 40px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sp-2);
    padding: var(--sp-3) 0;
    border-left: 1px solid var(--color-border);
    background: var(--color-layer-1);
  }
  .irail :global(.btn.irail-btn) {
    position: relative;
    width: 32px;
    height: 32px;
    min-height: 0;
    padding: 0;
    border: 0;
    color: var(--color-subtext);
  }
  .irail :global(.btn.irail-btn:hover:not(:disabled)) { color: var(--color-text); }
  .irail :global(.btn.irail-btn--on) { color: var(--color-text); background-color: var(--hover-veil); }
  /* Liseré d'accent côté contenu (à gauche de l'icône), comme le rail principal. */
  .irail :global(.btn.irail-btn--on::before) {
    content: "";
    position: absolute;
    left: calc(var(--sp-1) * -1);
    top: 8px;
    bottom: 8px;
    width: 3px;
    border-radius: 2px;
    background: var(--color-accent);
  }
  .irail :global(.irail-ico) { width: 18px; height: 18px; }
  .irail-sep { width: 20px; height: 1px; margin: var(--sp-2) 0; background: var(--color-border); }
</style>

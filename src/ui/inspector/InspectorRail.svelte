<!--
  InspectorRail — rail d'icônes vertical sur le bord droit de l'inspecteur : Résumé, puis une icône par section
  (Détection, Pistes, Sortie, Vérification, Avancé), chacune avec un libellé court sous l'icône (repérage sans survol).
  Détection et Vérification n'y figurent que lorsqu'elles servent (`hidden`, décidé par InspectorPanel).
  Un clic affiche la section sur toute la hauteur, sans « Retour ». Le Studio (une action, pas une section) est dans
  l'en-tête de l'inspecteur.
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
  import { FileOutput, LayoutList, ListVideo, Radar, Settings2, ShieldCheck } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { slideIndicator } from "#lib/actions/slideIndicator";
  import { withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";

  let { active, disabledReason, onselect, inert = false, hidden = () => false }: {
    /** Entrée affichée (liseré d'accent). */
    active: RailId;
    /** Raison pour laquelle une section est indisponible (`null` = disponible). */
    disabledReason: (id: InspectorSectionId) => string | null;
    onselect: (id: RailId) => void;
    /** Aucune cible : rail affiché mais inactif. */
    inert?: boolean;
    /** Section absente du rail (divulgation progressive : `railSectionHidden`). Résumé est toujours là. */
    hidden?: (id: InspectorSectionId) => boolean;
  } = $props();

  // `short` : libellé affiché sous l'icône (le rail est étroit) ; `label` : nom complet (accessibilité, infobulle).
  const ITEMS: { id: RailId; label: string; short: string; icon: typeof Radar; shortcut?: "file-expand" }[] = [
    { id: "resume", label: "Résumé", short: "Résumé", icon: LayoutList },
    { id: "detection", label: "Détection", short: "Détection", icon: Radar },
    { id: "pistes", label: "Pistes", short: "Pistes", icon: ListVideo, shortcut: "file-expand" },
    { id: "sortie", label: "Sortie", short: "Sortie", icon: FileOutput },
    { id: "verification", label: "Vérification", short: "Vérif.", icon: ShieldCheck },
    { id: "avance", label: "Avancé", short: "Avancé", icon: Settings2 },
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

<nav class="irail" aria-label="Sections de l'inspecteur" bind:this={navEl} use:slideIndicator={{ selector: ".irail-btn--on", className: "irail-ind", inset: 8 }}>
  {#each ITEMS.filter((x) => inert || x.id === "resume" || !hidden(x.id)) as it (it.id)}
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
      <span class="irail-lbl" aria-hidden="true">{it.short}</span>
    </Button>
  {/each}
</nav>

<style>
  .irail {
    position: relative;
    flex: none;
    width: 60px;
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
    width: 52px;
    height: auto;
    min-height: 0;
    padding: var(--sp-3) 0 var(--sp-2);
    border: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sp-1);
    color: var(--color-subtext);
  }
  .irail :global(.btn.irail-btn:hover:not(:disabled)) { color: var(--color-text); }
  .irail :global(.btn.irail-btn--on) { color: var(--color-text); background-color: var(--hover-veil); }
  /* Trait glissant (slideIndicator) : glisse en --dur-move ; placé sans transition au premier affichage. */
  .irail :global(.irail-ind) {
    position: absolute;
    top: 0;
    left: calc((100% - 52px) / 2 - var(--sp-1)); /* 100 % = largeur intérieure (sans le filet gauche) */
    width: 3px;
    border-radius: 2px;
    background: var(--color-accent);
    pointer-events: none;
    transition: transform var(--dur-move) var(--ease), height var(--dur-move) var(--ease), opacity var(--dur-fast) ease-out;
  }
  :global(html:is([data-motion="reduced"], [data-motion="none"])) .irail :global(.irail-ind) { transition: none; }
  .irail :global(.irail-ico) { width: 18px; height: 18px; flex: none; }
  .irail-lbl { font-size: var(--fs-2xs); font-weight: 400; line-height: 1.2; white-space: nowrap; }
  .irail :global(.btn.irail-btn--on > .irail-lbl) { font-weight: 500; }
</style>

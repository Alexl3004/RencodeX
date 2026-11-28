<!--
  InspectorRail — rail d'icônes vertical sur le bord droit de l'inspecteur : Résumé, puis une icône par section
  (Détection, Pistes, Sortie, Vérification, Avancé) ; icône seule, le nom est dans l'infobulle et l'étiquette accessible.
  Détection et Vérification n'y figurent que lorsqu'elles servent (`hidden`, décidé par InspectorPanel).
  Un clic affiche la section sur toute la hauteur, sans « Retour ». Le Studio (une action, pas une section) est dans
  l'en-tête de l'inspecteur.
  Même gabarit que le rail principal (AppRail) : --rail-w, bouton carré --rail-btn, icône --rail-ico, voile et liseré
  d'accent sur l'élément affiché. Fond --bar-bg (même plan que l'en-tête de l'inspecteur au-dessus).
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
  import { FileOutput, LayoutList, ListMusic, Radar, Settings2, ShieldCheck } from "@lucide/svelte";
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

  // `label` : nom de la section (étiquette accessible, infobulle).
  const ITEMS: { id: RailId; label: string; icon: typeof Radar; shortcut?: "file-expand" }[] = [
    { id: "resume", label: "Résumé", icon: LayoutList },
    { id: "detection", label: "Détection", icon: Radar },
    { id: "pistes", label: "Pistes", icon: ListMusic, shortcut: "file-expand" },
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

<nav class="irail" aria-label="Sections de l'inspecteur" data-tip-side="left" bind:this={navEl} use:slideIndicator={{ selector: ".irail-btn--on", className: "irail-ind", inset: 10 }}>
  <!-- Sans cible (maquette L1-01) : les 4 sections permanentes, inactives ; Détection et Vérification n'apparaissent
       que lorsqu'elles servent. -->
  {#each ITEMS.filter((x) => x.id === "resume" || (inert ? x.id !== "detection" && x.id !== "verification" : !hidden(x.id))) as it (it.id)}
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
</nav>

<style>
  .irail {
    position: relative;
    flex: none;
    width: var(--rail-w);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sp-2);
    padding: var(--sp-4) 0;
    border-left: 1px solid var(--color-border);
    background: var(--bar-bg);
  }
  .irail :global(.btn.irail-btn) {
    position: relative;
    width: var(--rail-btn);
    height: var(--rail-btn);
    min-height: 0;
    padding: 0;
    border: 0;
    color: var(--color-subtext);
  }
  .irail :global(.btn.irail-btn:hover:not(:disabled)) { color: var(--color-text); }
  .irail :global(.btn.irail-btn--on) { color: var(--color-text); background-color: var(--hover-veil); }
  /* Trait de la section affichée (slideIndicator) : SAUTE vers l'entrée active, sans glisser — sections souvent ouvertes
     au clavier (P, S…), répétées trop souvent pour être animées. Seule son apparition se fait en fondu court. Collé au bord EXTÉRIEUR (bord droit de la fenêtre),
     en miroir du rail principal collé au bord gauche : contre le filet, à côté du contenu qui défile, il se
     lisait comme une barre de défilement. */
  .irail :global(.irail-ind) {
    position: absolute;
    top: 0;
    right: 0;
    width: 3px;
    border-radius: 2px;
    background: var(--color-accent);
    pointer-events: none;
    transition: opacity var(--dur-fast) ease-out;
  }
  :global(html:is([data-motion="reduced"], [data-motion="none"])) .irail :global(.irail-ind) { transition: none; }
  .irail :global(.irail-ico) { width: var(--rail-ico); height: var(--rail-ico); flex: none; }
</style>

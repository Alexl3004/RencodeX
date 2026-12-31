<!--
  AppRail — rail d'icônes à gauche (direction « Studio », --rail-w) : les espaces de travail (#lib/stores/app/spacesModel).
  Une icône ouvre la première section de son espace (SpaceView, en place) ; File d'attente revient à l'Accueil.
    Haut : File d'attente (compteur des fichiers prêts ; pendant un encodage ou une extraction, anneau de progression du
    lot, visible depuis tous les espaces), Encodage, Nommage, Calendrier (masquable), Statistiques.
    Bas : Logs (console flottante, ouverte par-dessus l'espace affiché ; un second clic la ferme), Aide (point si une mise à jour est disponible), Paramètres.
  L'icône dont la section est affichée porte un liseré d'accent et `aria-current="page"`. Fond Mica (--chrome-bg),
  comme la barre de titre, peint par le conteneur (.body-row).
-->
<script lang="ts">
  import { withShortcut, type ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import type { Component } from "svelte";
  import { ListVideo, SlidersHorizontal, Tags, CalendarDays, ChartColumnDecreasing, Terminal, Settings, CircleHelp } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { slideIndicator } from "#lib/actions/slideIndicator";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { goToQueue } from "#lib/stores/app/goToQueue";
  import type { WindowId } from "#lib/stores/app/windowsModel";
  import { spaceOf, type SpaceId } from "#lib/stores/app/spacesModel";
  import { spaceMemory } from "#lib/stores/app/spaceMemory.svelte";
  import { calendarPage } from "#lib/stores/app/calendarPage.svelte";
  import { about } from "#lib/stores/app/about.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { computeTotalPercent, computeExtractPercent } from "#lib/stores/encoding/progressView";
  import { taskbarState, windowTitle, APP_TITLE } from "#lib/taskbarModel";
  import { alertCount, logsButtonView } from "#lib/stores/app/logsModel";

  type RailItem = {
    id: string;
    label: string;
    icon: Component<any>;
    /** Fenêtre ouverte au clic (`null` = Accueil). */
    window: WindowId | null;
    /** Espace dont les sections allument l'icône. */
    space?: SpaceId;
    /** Raccourci affiché dans l'infobulle. */
    shortcut?: ShortcutId;
  };

  const TOP: RailItem[] = [
    { id: "queue", label: "File d'attente", icon: ListVideo, window: null, shortcut: "goto-queue" },
    { id: "presets", label: "Encodage", icon: SlidersHorizontal, window: "encoding-presets", space: "presets", shortcut: "goto-presets" },
    { id: "naming", label: "Nommage", icon: Tags, window: "renaming-template", space: "naming", shortcut: "goto-renaming" },
    { id: "releases", label: "Calendrier", icon: CalendarDays, window: "releases", space: "releases", shortcut: "goto-releases" },
    { id: "stats", label: "Statistiques", icon: ChartColumnDecreasing, window: "stats-encoding", space: "stats", shortcut: "goto-stats" },
  ];
  const BOTTOM: RailItem[] = [
    { id: "logs", label: "Activité", icon: Terminal, window: "logs", shortcut: "goto-logs" },
    { id: "help", label: "Aide", icon: CircleHelp, window: "help-about", space: "help", shortcut: "open-help" },
    { id: "settings", label: "Paramètres", icon: Settings, window: "settings-home", space: "settings", shortcut: "goto-settings" },
  ];

  const readyCount = $derived(encoder.files.filter((f) => f.status === "ready").length);

  const updateAvailable = $derived(about.status === "available");
  // Badge d'erreurs + avertissements (repris de l'ancien bouton Logs de la barre d'état).
  // Alertes déjà vues : remis à jour tant que la fenêtre des logs est ouverte (les lire = les marquer comme lues).
  let seenAlerts = $state(0);
  $effect(() => { if (windows.logsOpen) seenAlerts = alertCount(encoder.logs); });
  const logsView = $derived(logsButtonView(encoder.logs, seenAlerts));

  // Anneau de progression sur File d'attente : même état que le bouton de la barre des tâches (encodage, sinon extraction).
  const run = $derived.by(() => {
    const p = encoder.progress;
    const encoding = encoder.encoding;
    const state = taskbarState({
      encoding,
      encodePaused: encoder.paused,
      hasEncodeProgress: p !== null,
      encodePercent: computeTotalPercent(p),
      extracting: encoder.extractingSubs,
      extractPaused: encoder.extractPaused,
      hasExtractProgress: encoder.subExtractProgress !== null,
      extractPercent: computeExtractPercent(encoder.subExtractProgress),
      holdError: false,
    });
    if (state.status === "none" || state.status === "error") return null;
    const remaining = p ? (p.remaining_total > 0 ? p.remaining_total : p.remaining_file) : 0;
    const summary = windowTitle({ state, encoding, remainingSecs: remaining, review: false }).replace(` — ${APP_TITLE}`, "");
    const rank = encoding && p && p.file_total > 1 ? `${p.file_index + 1}/${p.file_total} · ` : "";
    return {
      status: state.status,
      percent: state.progress ?? 0,
      label: `${encoding ? "Encodage" : "Extraction des sous-titres"} : ${rank}${summary}`,
    };
  });

  /** Libellé d'infobulle avec le raccourci actuel (personnalisable) : « Encodage (Ctrl+2) ». */
  function tipLabel(it: RailItem): string {
    return it.shortcut ? withShortcut(it.label, it.shortcut) : it.label;
  }

  function isActive(it: RailItem): boolean {
    const cur = windows.current?.id ?? null;
    const sp = spaceOf(cur);
    if (it.window === "logs") return windows.logsOpen;
    if (it.window === null) return sp === null; // Accueil visible (rien d'ouvert, ou Logs qui flotte par-dessus)
    if (it.space) return sp?.id === it.space;
    return cur === it.window;
  }

  function go(it: RailItem) {
    // Depuis une page : retour à la vue laissée (liste, lecteur, lot en cours). Déjà là : retour à la liste.
    if (it.window === null) { void (windows.current ? windows.closeAllWindows() : goToQueue()); return; }
    // Logs : console flottante, ouverte ou fermée sans quitter l'espace affiché.
    if (it.window === "logs") { void (windows.logsOpen ? windows.requestClose("logs") : windows.open({ id: "logs" })); return; }
    // Espace déjà affiché : on reste sur sa section courante.
    if (it.space && spaceOf(windows.current?.id)?.id === it.space) return;
    // Un espace rouvre sa dernière section (Statistiques › Historique par fichier…), sinon la première.
    void windows.open({ id: it.space ? spaceMemory.sectionFor(it.space, it.window) : it.window });
  }
</script>

{#snippet railButton(it: RailItem)}
  {@const Icon = it.icon}
  {@const active = isActive(it)}
  <Button
    variant="ghost"
    class="rail-btn {active ? 'rail-btn--on' : ''} {it.id === 'logs' ? 'rail-btn--logs' : ''}"
    aria-label={it.id === "queue" && run ? `${it.label}, ${run.label}` : it.id === "logs" ? logsView.ariaLabel : it.label}
    aria-current={active ? "page" : undefined}
    title={it.id === "help" && updateAvailable ? `${tipLabel(it)} — mise à jour disponible` : it.id === "queue" && run ? `${tipLabel(it)}
${run.label}` : tipLabel(it)}
    onclick={() => go(it)}
  >
    <Icon class="rail-ico" aria-hidden="true" />
    {#if it.id === "queue" && run}
      <svg class="rail-ring rail-ring--{run.status}" viewBox="0 0 36 36" aria-hidden="true">
        <circle class="rail-ring-track" cx="18" cy="18" r="16" />
        <circle class="rail-ring-fill" cx="18" cy="18" r="16" pathLength="100" stroke-dasharray="{run.status === 'indeterminate' ? 25 : run.percent} 100" />
      </svg>
    {:else if it.id === "queue" && readyCount > 0}<span class="rail-count" aria-hidden="true">{readyCount > 99 ? "99+" : readyCount}</span>{/if}
    {#if it.id === "help" && updateAvailable}<span class="rail-dot" title="Mise à jour disponible"></span>{/if}
    {#if it.id === "logs" && logsView.showBadge}<span class="rail-count rail-count--alert" aria-hidden="true">{logsView.count > 99 ? "99+" : logsView.count}</span>{/if}
  </Button>
{/snippet}

<!-- Trait d'accent : un seul pour les espaces, qui glisse vers l'icône active. Logs (console flottante, ouverte en
     plus d'un espace) garde son propre liseré fixe. -->
<nav class="rail" data-tour="rail" aria-label="Espaces de travail" data-tip-side="right" use:slideIndicator={{ selector: ".rail-btn--on:not(.rail-btn--logs)", className: "rail-ind", inset: 10 }}>
  {#each TOP.filter((it) => it.id !== "releases" || calendarPage.shown) as it (it.id)}{@render railButton(it)}{/each}
  <span class="rail-spacer"></span>
  {#each BOTTOM as it (it.id)}{@render railButton(it)}{/each}
</nav>

<style>
  .rail {
    position: relative;
    flex: none;
    width: var(--rail-w);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sp-2);
    padding: var(--sp-4) 0;
    /* Fond Mica : peint par le conteneur (.body-row, +page), qui couvre aussi le coin arrondi du contenu. */
    background: transparent;
    user-select: none;
  }
  .rail-spacer { flex: 1; }
  .rail :global(.btn.rail-btn) {
    position: relative;
    width: var(--rail-btn);
    height: var(--rail-btn);
    min-height: 0;
    padding: 0;
    border: 0;
    color: var(--color-subtext);
  }
  .rail :global(.btn.rail-btn:hover) { color: var(--color-text); }
  .rail :global(.btn.rail-btn--on) { color: var(--color-text); background-color: var(--hover-veil); }
  /* Trait de l'espace actif (slideIndicator) : SAUTE vers l'entrée active, sans glisser — navigation principale, souvent
     au clavier (Ctrl+1…), répétée trop souvent pour être animée. Seule son apparition se fait en fondu court. */
  .rail :global(.rail-ind) {
    position: absolute;
    top: 0;
    left: calc((var(--rail-w) - var(--rail-btn)) / 2 - var(--sp-3));
    width: 3px;
    border-radius: 2px;
    background: var(--color-accent);
    pointer-events: none;
    transition: opacity var(--dur-fast) ease-out;
  }
  :global(html:is([data-motion="reduced"], [data-motion="none"])) .rail :global(.rail-ind) { transition: none; }
  /* Logs : liseré fixe à gauche de l'icône (même grammaire que la sélection de ligne). */
  .rail :global(.btn.rail-btn--on.rail-btn--logs::before) {
    content: "";
    position: absolute;
    left: calc(var(--sp-3) * -1);
    top: 10px;
    bottom: 10px;
    width: 3px;
    border-radius: 2px;
    background: var(--color-accent);
  }
  .rail :global(.rail-ico) { width: var(--rail-ico); height: var(--rail-ico); }
  /* Anneau de progression du lot autour de l'icône File d'attente (piste vide + remplissage d'accent, orange en pause). */
  .rail-ring { position: absolute; inset: 0; width: 100%; height: 100%; transform: rotate(-90deg); pointer-events: none; }
  .rail-ring circle { fill: none; stroke-width: 2; }
  .rail-ring-track { stroke: var(--color-track); }
  .rail-ring-fill {
    stroke: var(--color-accent-fill);
    stroke-linecap: round;
    transition: stroke-dasharray var(--dur-progress) linear;
  }
  .rail-ring--paused .rail-ring-fill { stroke: var(--color-warning); }
  /* Démarrage (aucune progression reçue) : un quart d'anneau qui tourne. */
  .rail-ring--indeterminate { animation: rail-ring-spin calc(1200ms * var(--motion-scale, 1)) linear infinite; }
  @keyframes rail-ring-spin { from { transform: rotate(-90deg); } to { transform: rotate(270deg); } }
  .rail-dot { position: absolute; top: 6px; right: 6px; width: 6px; height: 6px; border-radius: 50%; background: var(--color-accent); }
  .rail-count {
    position: absolute;
    top: 2px;
    right: 1px;
    min-width: 16px;
    height: 16px;
    padding: 0 var(--sp-1);
    box-sizing: border-box;
    border-radius: var(--radius-full);
    background: var(--color-track);
    font-size: var(--fs-2xs);
    font-weight: 600;
    line-height: 16px;
    text-align: center;
    color: var(--color-text);
    font-variant-numeric: tabular-nums;
  }
  /* Logs : erreurs ou avertissements à voir (même pastille que le compteur, en couleur de danger). */
  .rail-count--alert { background: var(--color-danger); color: var(--color-on-danger-fill); }
</style>

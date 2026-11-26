<!--
  CommandPalette.svelte — palette de commandes (Ctrl+K par défaut, configurable).
  Liste toutes les actions du store de raccourcis (Fichiers, Encodage, Navigation, Interface),
  avec leur raccourci actuel. Exécution via l'évènement `app:run-shortcut` : mêmes gardes
  métier que le clavier (pas de « Vider la session » pendant un encodage, etc.).
  Les actions propres à la ligne focalisée (touches I, A, F…) n'y figurent pas.

  Réglages basculables : dès qu'une requête est saisie, les réglages Oui / Non du menu Paramètres (vérification,
  récapitulatif, synthèse) qui correspondent suivent les actions ; Entrée inverse le réglage (valeur actuelle à droite).

  « Aller à » (lot 3) : dès qu'une requête est saisie, les destinations (une SECTION = un `WindowId`, ou un réglage
  de cette section — voir paletteModel.ts) suivent les actions, avec leur fil d'Ariane sous le libellé. Les choisir
  ouvre la fenêtre de la section et positionne l'ancre (windows.open) ; remplace la fenêtre ouverte (garde consultée).
  Requête vide : actions seules, comme avant.

  Direction Studio : la palette est une liste DÉROULANTE ancrée au champ de recherche de la barre de titre
  (`[data-palette-anchor]`). Sa ligne de saisie se pose exactement sur ce champ (une seule barre de recherche visible),
  les résultats s'ouvrent dessous, sans voile assombrissant (un clic à côté ferme toujours). Sans ancre (barre masquée) :
  centrée en haut, comme avant.
-->
<script lang="ts">
  import { onMount, tick } from "svelte";
  import { Search } from "@lucide/svelte";
  import { shortcutsStore, bindingLabel, type ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import {
    mergePaletteItems, searchNav, searchToggles, toggleValueLabel, fuzzyRank, parsePaletteQuery, pushRecent, sanitizeRecents, disabledReason,
    type PaletteItem, type ToggleItem, type ToggleValues,
  } from "#lib/stores/app/paletteModel";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { theme } from "#lib/stores/appearance/theme.svelte";

  let { onclose }: { onclose: () => void } = $props();

  const GROUPS = ["Fichiers", "File d'attente", "Encodage", "Inspecteur", "Navigation", "Interface"];
  const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  type Cmd = { id: ShortcutId; group: string; label: string; keys: string[]; hay: string };

  const all = $derived<Cmd[]>(
    shortcutsStore.shortcuts
      .filter((s) => GROUPS.includes(s.group) && s.id !== "command-palette")
      .map((s) => ({
        id: s.id, group: s.group,
        // Les descriptions du store portent parfois un détail final entre parenthèses (« Vider la session (fichiers…) ») :
        // on le garde pour la recherche seulement. Une parenthèse collée au mot (« le(s) fichier(s) ») fait partie du libellé.
        label: s.description.replace(/\s+\([^()]*\)\s*$/, ""),
        keys: bindingLabel(s.binding),
        hay: norm(`${s.group} ${s.description}`),
      })),
  );

  const RECENTS_KEY = "paletteRecents";
  function loadRecents(): string[] {
    try { return sanitizeRecents(JSON.parse(localStorage.getItem(RECENTS_KEY) ?? "[]")); } catch { return []; }
  }
  function saveRecents(list: string[]) {
    try { localStorage.setItem(RECENTS_KEY, JSON.stringify(list)); } catch { /* stockage indisponible : ignoré */ }
  }
  let recents = $state<string[]>(loadRecents());

  let query = $state("");
  let active = $state(0);
  let inputEl: HTMLInputElement | undefined = $state();
  let listEl: HTMLUListElement | undefined = $state();

  /** Requête sans préfixe : `>` = actions seules, `@` = destinations seules. */
  const parsed = $derived(parsePaletteQuery(query));
  /** Les récents ne s'affichent qu'en tête de liste, requête vide et sans préfixe. */
  const showRecents = $derived(parsed.mode === "all" && parsed.text === "");

  const actions = $derived.by<Cmd[]>(() => {
    if (parsed.mode === "nav") return [];
    const tokens = norm(parsed.text).split(/\s+/).filter(Boolean);
    if (tokens.length === 0) {
      if (!showRecents) return all;
      const rank = (c: Cmd) => { const r = recents.indexOf(c.id); return r === -1 ? recents.length : r; };
      return [...all].sort((a, b) => rank(a) - rank(b)); // tri stable : le reste garde l'ordre du store
    }
    const exact = all
      .filter((c) => tokens.every((t) => c.hay.includes(t)))
      .sort((a, b) => a.hay.indexOf(tokens[0]) - b.hay.indexOf(tokens[0]));
    // Complément approché sur le libellé (« lanc » ou « vdl » retrouvent « Vider la liste »).
    const seen = new Set(exact);
    return [...exact, ...fuzzyRank(parsed.text, all, (c) => c.label).filter((c) => !seen.has(c))];
  });

  /** Valeurs actuelles des réglages basculables (réactives : la ligne affiche Oui / Non à jour). */
  const toggleValues = $derived<ToggleValues>({
    lightMode: theme.lightActive,
    verifyEnabled: encoder.verifyEnabled,
    startRecap: encoder.startRecapAuto,
    batchSummary: encoder.batchSummaryAuto,
    autoOpenInfos: inspector.autoOpenInfos,
    nativeBatch: encoder.nativeNotifyBatch,
    nativeFile: encoder.nativeNotifyFile,
  });

  /** Inverse un réglage (mêmes setters que les bascules du menu Paramètres). */
  function flip(t: ToggleItem) {
    const next = !t.on;
    if (t.id === "lightMode") theme.setMode(next ? "light" : "dark");
    else if (t.id === "verifyEnabled") encoder.setVerifyEnabled(next);
    else if (t.id === "startRecap") encoder.setStartRecapAuto(next);
    else if (t.id === "batchSummary") encoder.setBatchSummaryAuto(next);
    else if (t.id === "autoOpenInfos") inspector.setAutoOpenInfos(next);
    else if (t.id === "nativeBatch") encoder.setNativeNotifyBatch(next);
    else encoder.setNativeNotifyFile(next);
  }

  /** Actions d'abord, puis réglages, puis destinations « Aller à » (aucune si la requête est vide ou préfixée par `>`). */
  const results = $derived<PaletteItem<Cmd>[]>(
    mergePaletteItems(
      actions,
      parsed.mode === "actions" ? [] : searchNav(parsed.text),
      parsed.mode === "nav" ? [] : searchToggles(parsed.text, toggleValues),
    ),
  );

  const rowId = (it: PaletteItem<Cmd>, i: number) =>
    it.kind === "action" ? `cp-${it.action.id}` : it.kind === "toggle" ? `cp-set-${it.toggle.id}` : `cp-nav-${i}`;

  $effect(() => { void results; active = 0; });

  /** Raison d'indisponibilité d'une ligne (actions seulement) : la ligne reste visible, grisée, et ne s'exécute pas. */
  const whyOff = (it: PaletteItem<Cmd>): string | null =>
    it.kind === "action" ? disabledReason(it.action.id, { encoding: encoder.encoding, extractingSubs: encoder.extractingSubs }) : null;

  async function run(it: PaletteItem<Cmd> | undefined) {
    if (!it || whyOff(it)) return;
    onclose();
    await tick();
    if (it.kind === "action") {
      recents = pushRecent(recents, it.action.id);
      saveRecents(recents);
    }
    if (it.kind === "action") window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: it.action.id }));
    else if (it.kind === "toggle") flip(it.toggle);
    else void windows.open({ ...it.entry.target }); // remplace la fenêtre ouverte ; garde consultée par `open`
  }

  function scrollActive() {
    void tick().then(() => listEl?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }));
  }

  // Clic sur une ligne, délégué au panneau qui porte aussi le clavier (flèches + Entrée depuis le champ, via aria-activedescendant).
  function onListClick(e: MouseEvent) {
    const row = (e.target as Element).closest<HTMLElement>("li[data-i]");
    const it = row ? results[Number(row.dataset.i)] : undefined;
    if (it) run(it);
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onclose(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(active + 1, results.length - 1); scrollActive(); }
    else if (e.key === "ArrowUp")   { e.preventDefault(); active = Math.max(active - 1, 0); scrollActive(); }
    // Entrée arrêtée ici : la palette se ferme dans `run`, et sans cela le gestionnaire global de raccourcis recevrait
    // la même touche et lancerait l'action Entrée du fichier focalisé (encoder / réessayer).
    else if (e.key === "Enter")     { e.preventDefault(); e.stopPropagation(); void run(results[active]); }
  }

  /** Position du champ de la barre de titre : la palette s'y superpose et s'ouvre dessous. */
  let anchor = $state<{ top: number; left: number; width: number; height: number } | null>(null);
  function measureAnchor() {
    const el = document.querySelector<HTMLElement>("[data-palette-anchor]");
    if (!el) { anchor = null; return; }
    const r = el.getBoundingClientRect();
    // Ouverte, la recherche s'élargit (640 px) et grandit (36 px), centrée sur le champ de la barre de titre.
    const width = Math.min(Math.max(r.width, 640), window.innerWidth - 24);
    const left = Math.max(12, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 12));
    const height = Math.max(r.height, 36);
    anchor = { top: Math.max(2, r.top - (height - r.height) / 2), left, width, height };
  }

  onMount(() => {
    measureAnchor();
    inputEl?.focus();
    window.addEventListener("resize", measureAnchor);
    return () => window.removeEventListener("resize", measureAnchor);
  });
  /** Groupe affiché en en-tête de section (changement de groupe entre deux résultats consécutifs). */
  const groupOf = (it: (typeof results)[number]): string => {
    if (it.kind === "toggle") return "Réglages";
    if (it.kind !== "action") return "Aller à";
    return showRecents && recents.includes(it.action.id) ? "Récents" : it.action.group;
  };
</script>

<!-- Fond : un clic sur le vide (pas dans le panneau) ferme. Décoratif pour les lecteurs d'écran : le dialogue est le panneau. -->
<div class="backdrop" class:backdrop--anchored={!!anchor} data-surface="modal-backdrop" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) onclose(); }}>
  <div
    class="panel"
    role="dialog"
    aria-modal="true"
    aria-label="Palette de commandes"
    tabindex="-1"
    class:panel--anchored={!!anchor}
    data-surface="palette"
    style:top={anchor ? `${anchor.top}px` : undefined}
    style:left={anchor ? `${anchor.left}px` : undefined}
    style:width={anchor ? `${anchor.width}px` : undefined}
    style:--anchor-h={anchor ? `${anchor.height}px` : undefined}
    onkeydown={onKey}
    onclick={onListClick}
  >
    <div class="search">
      <Search size={15} aria-hidden="true" />
      <input
        bind:this={inputEl}
        bind:value={query}
        type="text"
        class="q"
        role="combobox"
        aria-expanded="true"
        aria-controls="cp-list"
        aria-activedescendant={results[active] ? rowId(results[active], active) : undefined}
        placeholder="Rechercher une commande, un réglage, une section…"
        autocomplete="off"
        spellcheck="false"
      />
    </div>

    <ul class="list" id="cp-list" role="listbox" bind:this={listEl}>
      {#each results as it, i (it.kind === "action" ? `a:${it.action.id}` : it.kind === "toggle" ? `t:${it.toggle.id}` : `n:${i}`)}
        {#if i === 0 || groupOf(results[i - 1]) !== groupOf(it)}
          <li class="head" role="presentation">{groupOf(it)}</li>
        {/if}
        <li
          id={rowId(it, i)}
          role="option"
          aria-selected={i === active}
          aria-disabled={whyOff(it) ? true : undefined}
          class="row"
          class:row--off={whyOff(it) !== null}
          class:row--nav={it.kind !== "action"}
          class:row--on={i === active}
          data-i={i}
          onmousemove={() => (active = i)}
        >
          {#if it.kind === "action"}
            <span class="lbl">{it.action.label}</span>
            {#if whyOff(it)}
              <span class="why">{whyOff(it)}</span>
            {:else}
              <span class="keys">
                {#each it.action.keys as k, ki}{#if ki > 0}<span class="plus">+</span>{/if}<kbd>{k}</kbd>{/each}
              </span>
            {/if}
          {:else if it.kind === "toggle"}
            <span class="lbl lbl--nav">
              <span class="lbl-main">{it.toggle.label}</span>
              <span class="crumb">{it.toggle.breadcrumb}</span>
            </span>
            <span class="val" class:val--on={it.toggle.on}>{toggleValueLabel(it.toggle.on)}</span>
          {:else}
            <span class="lbl lbl--nav">
              <span class="lbl-main">{it.entry.label}</span>
              <span class="crumb">{it.entry.breadcrumb}</span>
            </span>
            <span class="keys"></span>
          {/if}
        </li>
      {:else}
        <li class="none">
          Aucune commande ni destination ne correspond.
          <span class="try">Essayez par exemple : thème, statistiques, raccourcis, sauvegarde.</span>
        </li>
      {/each}
    </ul>

    <footer class="foot"><kbd>↑</kbd><kbd>↓</kbd> naviguer · <kbd>↵</kbd> exécuter / ouvrir · <kbd>Échap</kbd> fermer</footer>
  </div>
</div>

<style>
  .backdrop {
    position: fixed; inset: 0; z-index: 9100;
    display: flex; justify-content: center; align-items: flex-start;
    padding-top: 14vh;
    background: var(--scrim);
  }
  .panel {
    width: min(560px, 92vw);
    max-height: 62vh;
    display: flex; flex-direction: column;
    background: var(--color-layer-3);
    border: 1px solid var(--color-border2);
    border-radius: var(--r-card);
    box-shadow: var(--sh-modal);
    overflow: hidden;
  }
  .search {
    display: flex; align-items: center; gap: var(--sp-4);
    padding: 0 var(--sp-5);
    height: 44px;
    border-bottom: 1px solid var(--color-border);
    color: var(--color-subtext);
  }
  /* Ancrée au champ de la barre de titre : pas de voile, le panneau se pose sur le champ et s'ouvre dessous. */
  .backdrop--anchored { display: block; padding-top: 0; background: transparent; }
  .panel--anchored { position: fixed; max-height: min(62vh, 560px); box-shadow: var(--sh-menu-elev); }
  .panel--anchored .search { height: var(--anchor-h, 28px); padding: 0 var(--sp-3) 0 var(--sp-4); }
  .panel--anchored .q { font-size: var(--fs-sm); }
  .q {
    flex: 1; min-width: 0; height: 100%;
    border: none !important; background: transparent !important; box-shadow: none !important;
    font-family: inherit !important; font-size: var(--fs-md); color: var(--color-text);
  }
  .list { margin: 0; padding: var(--sp-2); list-style: none; overflow-y: auto; flex: 1; }
  .row {
    display: grid; grid-template-columns: 1fr auto; align-items: center; gap: var(--sp-4);
    height: 32px; padding: 0 var(--sp-4);
    border-radius: var(--r-ctl); cursor: default;
    font-size: var(--fs-sm); color: var(--color-text);
  }
  .row--nav { height: 42px; }
  .row--off { color: var(--color-subtext2); }
  .why { font-size: var(--fs-2xs); color: var(--color-subtext2); white-space: nowrap; }
  .row { position: relative; }
  .row--on { background: var(--menu-item-hover); }
  .row--on::before { content: ""; position: absolute; left: 0; top: 50%; width: 3px; height: var(--sp-6); margin-top: calc(var(--sp-6) / -2); border-radius: var(--radius-full); background: var(--color-accent); }
  .head { padding: var(--sp-4) var(--sp-4) var(--sp-1); font-size: var(--fs-2xs); font-weight: 600; color: var(--color-subtext2); }
  .lbl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lbl--nav { display: flex; flex-direction: column; justify-content: center; min-width: 0; line-height: 1.25; }
  .lbl-main, .crumb { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .crumb { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .val { font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
  .val--on { color: var(--color-text); font-weight: 600; }
  .keys { display: inline-flex; align-items: center; gap: 2px; }
  .plus { color: var(--color-subtext2); font-size: var(--fs-2xs); }
  kbd {
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs);
    padding: 1px 5px; border-radius: var(--r-ctl);
    background: var(--color-surface); border: 1px solid var(--color-border);
    color: var(--color-subtext);
  }
  .none { padding: var(--sp-6); text-align: center; color: var(--color-subtext); font-size: var(--fs-sm); }
  .none .try { display: block; margin-top: var(--sp-2); font-size: var(--fs-xs); color: var(--color-subtext2); }
  .foot {
    display: flex; align-items: center; gap: var(--sp-2);
    padding: var(--sp-3) var(--sp-5);
    border-top: 1px solid var(--color-border);
    font-size: var(--fs-2xs); color: var(--color-subtext2);
  }
</style>

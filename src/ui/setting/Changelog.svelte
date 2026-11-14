<!--
  Changelog.svelte — Aide › Journal des modifications, en maître / détail (direction Studio) : la liste de toutes les
  versions à gauche (une ligne chacune, filets), les notes de la version choisie à droite, sur toute la hauteur.
  À l'ouverture, la version installée est choisie (sinon la plus récente). Clavier : ↑ ↓ Début Fin dans la liste.
  Les notes viennent du réseau : toujours nettoyées par DOMPurify avant affichage.
-->
<script lang="ts">
  import { onMount, tick } from "svelte";
  import { RefreshCw, AlertTriangle } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { about } from "#lib/stores/app/about.svelte";
  import { changelog } from "#lib/stores/app/changelog.svelte";
  import { marked } from "marked";
  import DOMPurify from "dompurify";

  onMount(async () => {
    await about.init(); // version installée (mention « installée », sélection initiale)
    changelog.loadAll();
  });

  // update.date n'est pas toujours de l'ISO strict : on n'affiche que si parsable.
  function formatPublished(raw: string | null, month: "long" | "short" = "long"): string | null {
    if (!raw) return null;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString("fr-FR", { day: "numeric", month, year: "numeric" });
  }

  // Version choisie (état local d'affichage). Tant que rien n'est choisi : l'installée, sinon la plus récente.
  let picked = $state<string | null>(null);
  const releases = $derived(changelog.releases);
  const selected = $derived(
    releases.find((r) => r.version === picked) ??
      releases.find((r) => r.version === about.version) ??
      releases[0] ??
      null,
  );
  const selectedIndex = $derived(selected ? releases.indexOf(selected) : -1);

  // Les notes viennent du réseau : toujours nettoyées par DOMPurify avant affichage.
  const renderNotes = (md: string) => DOMPurify.sanitize(marked.parse(md, { async: false }) as string);

  let listEl = $state<HTMLUListElement | null>(null);
  let notesEl = $state<HTMLDivElement | null>(null);
  const optionId = (v: string) => `cl-v-${v.replace(/[^\w-]/g, "_")}`;

  async function pick(i: number) {
    const r = releases[Math.max(0, Math.min(releases.length - 1, i))];
    if (!r) return;
    picked = r.version;
    if (notesEl) notesEl.scrollTop = 0;
    await tick();
    listEl?.querySelector(`#${optionId(r.version)}`)?.scrollIntoView({ block: "nearest" });
  }

  function onListClick(e: MouseEvent) {
    const li = (e.target as Element).closest<HTMLElement>("[data-index]");
    if (li) pick(Number(li.dataset.index));
  }

  function onListKey(e: KeyboardEvent) {
    const moves: Record<string, number> = { ArrowDown: selectedIndex + 1, ArrowUp: selectedIndex - 1, Home: 0, End: releases.length - 1 };
    if (!(e.key in moves)) return;
    e.preventDefault();
    pick(moves[e.key]);
  }
</script>

<section class="cl" aria-label="Journal des modifications">
  {#if changelog.listLoading}
    <p class="state"><RefreshCw class="ico-sm spin" aria-hidden="true" /> Chargement…</p>
  {:else if changelog.listError}
    <div class="state state--error">
      <p><AlertTriangle class="ico-sm shrink-0" aria-hidden="true" /> {changelog.listError}</p>
      <Button size="sm" variant="secondary" onclick={() => changelog.loadAll(true)}>
        <RefreshCw class="ico-sm" aria-hidden="true" /> Réessayer
      </Button>
    </div>
  {:else if releases.length === 0}
    <p class="state">Aucune note de version publiée.</p>
  {:else}
    <div class="pane pane--list">
      <div class="pane-head">
        <span class="section-title">Versions</span>
        <span class="count">{releases.length}</span>
      </div>
      <ul
        bind:this={listEl}
        class="versions"
        role="listbox"
        tabindex="0"
        aria-label="Versions publiées"
        aria-activedescendant={selected ? optionId(selected.version) : undefined}
        onclick={onListClick}
        onkeydown={onListKey}
      >
        {#each releases as r, i (r.version)}
          {@const date = formatPublished(r.published_at, "short")}
          <li
            id={optionId(r.version)}
            class="ver"
            role="option"
            aria-selected={r === selected}
            data-index={i}
          >
            <span class="ver-num">v{r.version}</span>
            {#if r.version === about.version}<span class="ver-cur">installée</span>{/if}
            {#if date}<span class="ver-date">{date}</span>{/if}
          </li>
        {/each}
      </ul>
    </div>

    <div class="pane pane--notes" bind:this={notesEl}>
      {#if selected}
        {@const date = formatPublished(selected.published_at)}
        <header class="notes-head">
          <h2 class="notes-title">Version {selected.version}</h2>
          <span class="notes-meta">{[selected.version === about.version ? "Installée" : null, date].filter(Boolean).join(" · ")}</span>
        </header>
        <!-- Contenu nettoyé par DOMPurify -->
        <div class="notes-body">{@html renderNotes(selected.body)}</div>
      {/if}
    </div>
  {/if}
</section>

<style>
  /* Maître / détail bord à bord : liste étroite à gauche, notes sur le reste. Sous 760 px, la liste passe au-dessus. */
  .cl { display: grid; grid-template-columns: minmax(14rem, 18rem) minmax(0, 1fr); height: 100%; min-height: 0; }
  @container win (max-width: 760px) {
    .cl { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto; height: auto; }
    .pane--list { border-right: none; border-bottom: 1px solid var(--color-border); max-height: 40vh; }
  }

  .state { grid-column: 1 / -1; display: flex; align-items: center; gap: var(--sp-3); margin: 0; padding: var(--sp-6) var(--sp-7); font-size: var(--fs-sm); color: var(--color-subtext); }
  .state--error { flex-direction: column; align-items: flex-start; gap: var(--sp-4); }
  .state--error p { display: flex; align-items: flex-start; gap: var(--sp-3); margin: 0; color: var(--color-danger); }

  .pane { min-width: 0; min-height: 0; overflow-y: auto; }
  .pane--list { display: flex; flex-direction: column; overflow: hidden; border-right: 1px solid var(--color-border); }
  .pane-head { flex-shrink: 0; display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-4); padding: var(--sp-5) var(--sp-6) var(--sp-3); }
  .count { font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext2); }

  /* Liste : une ligne par version, filets ; la sélection = couche de sélection + barre d'accent (grammaire des tableaux). */
  .versions { flex: 1 1 auto; min-height: 0; overflow-y: auto; list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--color-border); outline: none; }
  .versions:focus-visible { box-shadow: var(--sh-focus-ring); }
  .ver { display: flex; align-items: baseline; gap: var(--sp-3); min-height: var(--ctl-h-md); box-sizing: border-box; padding: var(--sp-3) var(--sp-6); font-size: var(--fs-sm); }
  .ver + .ver { border-top: 1px solid var(--row-line); }
  .ver:hover { background: var(--row-hover); }
  .ver[aria-selected="true"] { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .ver-num { font-family: var(--font-mono), monospace; font-weight: 600; color: var(--color-text); }
  .ver-cur { font-size: var(--fs-xs); color: var(--color-subtext); }
  .ver-date { margin-left: auto; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); white-space: nowrap; }

  /* Notes : titre de la version, méta atténuée, puis le texte sur une mesure lisible. */
  .pane--notes { padding: var(--sp-6) var(--sp-7) var(--sp-7); }
  .notes-head { display: flex; align-items: baseline; gap: var(--sp-4); padding-bottom: var(--sp-5); margin-bottom: var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .notes-title { margin: 0; font-family: var(--font-display); font-size: var(--fs-subtitle); font-weight: 600; color: var(--color-text); }
  .notes-meta { font-size: var(--fs-xs); color: var(--color-subtext); }

  .notes-body { max-width: 100ch; user-select: text; font-size: var(--fs-sm); line-height: 1.6; color: var(--color-text); }
  .notes-body :global(p) { margin: var(--sp-3) 0; }
  .notes-body :global(h1), .notes-body :global(h2), .notes-body :global(h3) { margin: var(--sp-6) 0 var(--sp-2); font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .notes-body :global(:first-child) { margin-top: 0; }
  .notes-body :global(ul) { margin: var(--sp-2) 0; padding-left: var(--sp-6); list-style: disc; }
  .notes-body :global(li + li) { margin-top: var(--sp-1); }
  .notes-body :global(hr) { margin: var(--sp-5) 0; border: none; border-top: 1px solid var(--color-border); }
  .notes-body :global(a) { color: var(--color-accent); text-decoration: underline; }
  .notes-body :global(code) { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); }

  :global(.spin) { animation: spin 0.9s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
</style>

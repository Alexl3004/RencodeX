<!--
  Changelog.svelte — Aide › Journal des modifications : notes de chaque version publiée.
  Extrait tel quel de l'ancienne page « À propos » (qui affichait version, mises à jour ET journal) : une fenêtre = une
  section, `help-about` n'affiche plus le journal et `help-changelog` ne montre que lui. Même contenu, mêmes styles.
  Les notes viennent du réseau : toujours nettoyées par DOMPurify avant affichage.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { RefreshCw, AlertTriangle, ChevronDown } from "@lucide/svelte";
  import { about } from "#lib/stores/app/about.svelte";
  import { changelog, type ReleaseNotes } from "#lib/stores/app/changelog.svelte";
  import { marked } from "marked";
  import DOMPurify from "dompurify";

  onMount(async () => {
    await about.init(); // version installée (badge « installée »)
    changelog.loadAll();
  });

  // update.date n'est pas toujours de l'ISO strict : on n'affiche que si parsable.
  function formatPublished(raw: string | null): string | null {
    if (!raw) return null;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString("fr-FR", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }

  /** Dernières versions : toujours visibles (accordéon par version). Les autres sont dans « Versions précédentes ». */
  const RECENT_COUNT = 3;
  let recent = $derived(changelog.releases.slice(0, RECENT_COUNT));
  let older = $derived(changelog.releases.slice(RECENT_COUNT));

  // Les notes viennent du réseau : toujours nettoyées par DOMPurify avant affichage.
  const renderNotes = (md: string) =>
    DOMPurify.sanitize(marked.parse(md, { async: false }) as string);
</script>

{#snippet release(r: ReleaseNotes, open: boolean)}
  {@const date = formatPublished(r.published_at)}
  <details class="release" {open}>
    <summary>
      <span class="rel-ver">v{r.version}</span>
      {#if r.version === about.version}<span class="rel-current">installée</span>{/if}
      {#if date}<span class="rel-date">{date}</span>{/if}
      <ChevronDown class="chev w-3.5 h-3.5" aria-hidden="true" />
    </summary>
    <!-- Contenu nettoyé par DOMPurify -->
    <div class="rel-body">{@html renderNotes(r.body)}</div>
  </details>
{/snippet}

<section class="content-section" data-anchor-root>
  <!-- ── Journal des modifications ─────────────────────────────────────────── -->
  <div class="card">
    <div class="card-head">
      <span class="section-label">Journal des modifications</span>
    </div>

    {#if changelog.listLoading}
      <span class="status--muted history-state">
        <RefreshCw class="w-3.5 h-3.5 spin" aria-hidden="true" />
        Chargement…
      </span>
    {:else if changelog.listError}
      <span class="status--error history-state">
        <AlertTriangle class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        {changelog.listError}
      </span>
      <div class="actions">
        <button
          type="button"
          class="btn btn-secondary"
          onclick={() => changelog.loadAll(true)}
        >
          <RefreshCw class="w-3.5 h-3.5" aria-hidden="true" />
          Réessayer
        </button>
      </div>
    {:else if changelog.releases.length === 0}
      <span class="status--muted history-state"
        >Aucune note de version publiée.</span
      >
    {:else}
      <div class="releases">
        {#each recent as r (r.version)}
          {@render release(r, r.version === about.version)}
        {/each}
        {#if older.length > 0}
          <!-- Versions plus anciennes : repliées (un accordéon de 20 versions fait défiler toute la fenêtre). Ouvert d'office si la version installée s'y trouve. -->
          <details class="older" open={older.some((r) => r.version === about.version)}>
            <summary>
              <span class="older-label">Versions précédentes</span>
              <span class="older-count">{older.length}</span>
              <ChevronDown class="chev w-3.5 h-3.5" aria-hidden="true" />
            </summary>
            <div class="releases older-list">
              {#each older as r (r.version)}
                {@render release(r, r.version === about.version)}
              {/each}
            </div>
          </details>
        {/if}
      </div>
    {/if}
  </div>
</section>

<style>
  .content-section {
    padding: var(--win-pad-page, 28px 32px);
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  .card {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 16px 18px;
    background: var(--color-layer-1);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
  }
  .card-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  .status--error {
    color: var(--color-danger);
    align-items: flex-start;
  }
  .status--muted {
    color: var(--color-subtext);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }


  .history-state {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: var(--fs-sm);
    line-height: 1.5;
  }
  .history-state.status--error {
    color: var(--color-danger);
  }

  .releases {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .release {
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
  }
  .release summary {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 8px;
    padding: 8px 12px;
    text-align: left;
    list-style: none;
    user-select: none;
  }
  .release summary::-webkit-details-marker {
    display: none;
  }
  .release summary:hover {
    background: var(--color-layer-2);
  }
  .release summary :global(.chev) {
    color: var(--color-subtext);
    transition: transform calc(0.12s * var(--motion-scale, 1)) ease;
    flex-shrink: 0;
  }
  .release[open] summary :global(.chev) {
    transform: rotate(180deg);
  }
  .rel-ver {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-sm);
    font-weight: 600;
    color: var(--color-text);
  }
  .rel-current {
    font-size: var(--fs-xs);
    padding: 1px 7px;
    border-radius: var(--r-ctl);
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 30%, transparent);
  }
  .rel-date {
    margin-left: auto;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }

  /* « Versions précédentes » : même gabarit qu'une version, en plus discret. */
  .older {
    border: 1px dashed var(--color-border);
    border-radius: var(--radius-sm);
  }
  .older > summary {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    list-style: none;
    user-select: none;
    color: var(--color-subtext);
    font-size: var(--fs-sm);
  }
  .older > summary::-webkit-details-marker { display: none; }
  .older > summary:hover { color: var(--color-text); background: var(--color-layer-2); }
  .older > summary :global(.chev) { margin-left: auto; transition: transform calc(0.12s * var(--motion-scale, 1)) ease; }
  .older[open] > summary :global(.chev) { transform: rotate(180deg); }
  .older-count { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .older-list { padding: 0 8px 8px; }

  .rel-body {
    padding: 4px 14px 12px;
    font-size: var(--fs-sm);
    line-height: 1.55;
    color: var(--color-text);
    border-top: 1px solid var(--color-border);
  }
  .rel-body :global(p) {
    margin: 6px 0;
  }
  .rel-body :global(h1),
  .rel-body :global(h2),
  .rel-body :global(h3) {
    font-size: var(--fs-sm);
    font-weight: 600;
    margin: 10px 0 4px;
  }
  .rel-body :global(ul) {
    margin: 4px 0;
    padding-left: 18px;
    list-style: disc;
  }
  .rel-body :global(a) {
    color: var(--color-accent);
    text-decoration: underline;
  }
  .rel-body :global(code) {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
  }

  :global(.spin) {
    animation: spin 0.9s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>

<!--
  Changelog.svelte — Aide › Journal des modifications : une version à la fois. Barre du haut : version précédente /
  suivante, liste déroulante de toutes les versions (avec « installée »), date. Dessous, les notes, seules à défiler.
  À l'ouverture, la version installée est choisie (sinon la plus récente). Clavier : celui de la liste déroulante.
  Les notes viennent du réseau : toujours nettoyées par DOMPurify avant affichage.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { RefreshCw, AlertTriangle, ChevronLeft, ChevronRight } from "@lucide/svelte";
  import { Button, Select } from "#components/base";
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

  let notesEl = $state<HTMLDivElement | null>(null);

  // Liste déroulante : une option par version, la plus récente en haut (ordre de `releases`).
  const versionOptions = $derived(
    releases.map((r) => ({ value: r.version, label: `v${r.version}${r.version === about.version ? " · installée" : ""}` })),
  );

  function pick(i: number) {
    const r = releases[Math.max(0, Math.min(releases.length - 1, i))];
    if (!r) return;
    picked = r.version;
    if (notesEl) notesEl.scrollTop = 0;
  }
</script>

<!-- Maquette L5-15 : titre de page, puis ‹ version › sous le titre (plus de barre à filet). -->
<section class="cl" aria-label="Journal des modifications">
  <h1 class="cl-title">Journal des modifications</h1>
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
    <!-- Barre : ‹ version plus récente, liste de toutes les versions, › version plus ancienne, rang. -->
    <div class="cl-bar">
      <Button variant="ghost" size="md" class="cl-step" aria-label="Version plus récente" title="Version plus récente"
        disabled={selectedIndex <= 0} onclick={() => pick(selectedIndex - 1)}>
        <ChevronLeft class="ico" aria-hidden="true" />
      </Button>
      <Select size="md" class="cl-select" options={versionOptions} value={selected?.version ?? ""}
        onchange={(v) => pick(releases.findIndex((r) => r.version === v))} aria-label="Version affichée" />
      <Button variant="ghost" size="md" class="cl-step" aria-label="Version plus ancienne" title="Version plus ancienne"
        disabled={selectedIndex < 0 || selectedIndex >= releases.length - 1} onclick={() => pick(selectedIndex + 1)}>
        <ChevronRight class="ico" aria-hidden="true" />
      </Button>
      <span class="cl-count">{selectedIndex + 1} / {releases.length}</span>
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
  /* Une version à la fois : barre fixe en haut, notes dessous (seules à défiler). */
  .cl { display: flex; flex-direction: column; height: 100%; min-height: 0; }

  .state { display: flex; align-items: center; gap: var(--sp-3); margin: 0; padding: var(--sp-6) var(--sp-7); font-size: var(--fs-sm); color: var(--color-subtext); }
  .state--error { flex-direction: column; align-items: flex-start; gap: var(--sp-4); }
  .state--error p { display: flex; align-items: flex-start; gap: var(--sp-3); margin: 0; color: var(--color-danger); }

  .cl-title { flex: none; margin: 0; padding: var(--sp-7) var(--sp-7) var(--sp-5); font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; color: var(--color-text); }
  .cl-bar {
    flex: none; display: flex; align-items: center; gap: var(--sp-2);
    padding: 0 var(--sp-7) var(--sp-2) calc(var(--sp-7) - var(--sp-3));
  }
  .cl-bar :global(.btn.cl-step) { width: var(--ctl-h-md); padding: 0; color: var(--color-subtext); }
  .cl-bar :global(.btn.cl-step:hover:not(:disabled)) { color: var(--color-text); }
  .cl-bar :global(.cl-select) { width: 14rem; }
  .cl-count { margin-left: var(--sp-4); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext2); }

  /* Notes : titre de la version, méta atténuée, puis le texte sur une mesure lisible. */
  .pane--notes { flex: 1 1 0; min-height: 0; overflow-y: auto; padding: var(--sp-5) var(--sp-7) var(--sp-7); }
  .notes-head { display: flex; align-items: baseline; gap: var(--sp-4); padding-bottom: var(--sp-5); margin-bottom: var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .notes-title { margin: 0; font-family: var(--font-display); font-size: var(--fs-subtitle); font-weight: 600; color: var(--color-text); }
  .notes-meta { font-size: var(--fs-xs); color: var(--color-subtext); }

  .notes-body { max-width: 100ch; user-select: text; font-size: var(--fs-sm); line-height: 1.6; color: var(--color-text); }
  .notes-body :global(p) { margin: var(--sp-3) 0; }
  .notes-body :global(h1), .notes-body :global(h2), .notes-body :global(h3) { margin: var(--sp-6) 0 var(--sp-2); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .notes-body :global(:first-child) { margin-top: 0; }
  .notes-body :global(ul) { margin: var(--sp-2) 0; padding-left: var(--sp-6); list-style: disc; }
  .notes-body :global(li + li) { margin-top: var(--sp-1); }
  .notes-body :global(hr) { margin: var(--sp-5) 0; border: none; border-top: 1px solid var(--color-border); }
  .notes-body :global(a) { color: var(--color-accent); text-decoration: underline; }
  .notes-body :global(code) { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); }

  :global(.spin) { animation: spin 0.9s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
</style>

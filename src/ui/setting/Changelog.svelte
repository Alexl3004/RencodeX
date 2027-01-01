<!--
  Changelog.svelte — Aide › Journal des modifications : la liste des versions à gauche (l'installée est signalée), les notes
  de la version choisie à droite. À l'ouverture, la version installée est choisie (sinon la plus récente).
  Les notes viennent du réseau : toujours nettoyées par DOMPurify avant affichage.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { FileText, RefreshCw } from "@lucide/svelte";
  import { Badge, Button, EmptyState } from "#components/base";
  import ServiceGrid from "./service/ServiceGrid.svelte";
  import ServiceHeader from "./service/ServiceHeader.svelte";
  import ServicePage from "./service/ServicePage.svelte";
  import ServicePanel from "./service/ServicePanel.svelte";
  import { about } from "#lib/stores/app/about.svelte";
  import { changelog } from "#lib/stores/app/changelog.svelte";
  import { marked } from "marked";
  import DOMPurify from "dompurify";

  onMount(async () => {
    await about.init(); // version installée (mention « installée », sélection initiale)
    changelog.loadAll();
  });

  // update.date n'est pas toujours de l'ISO strict : on n'affiche que si parsable.
  function formatPublished(raw: string | null): string | null {
    if (!raw) return null;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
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

  // Les notes viennent du réseau : toujours nettoyées par DOMPurify avant affichage.
  const renderNotes = (md: string) => DOMPurify.sanitize(marked.parse(md, { async: false }) as string);

  let notesEl = $state<HTMLDivElement | null>(null);

  const installed = $derived(releases.find((r) => r.version === about.version) ?? null);
  const head = $derived.by(() => {
    if (changelog.listLoading) return { title: "Lecture du journal…", detail: " ", color: "var(--color-subtext2)" };
    if (changelog.listError) return { title: "Journal indisponible", detail: about.version ? `Version ${about.version} installée` : " ", color: "var(--color-danger)" };
    const date = formatPublished(installed?.published_at ?? null);
    return {
      title: about.version ? `Version ${about.version} installée` : "Journal des modifications",
      detail: [date ? `Publiée le ${date}` : "", `${releases.length} version${releases.length > 1 ? "s" : ""} au journal`].filter(Boolean).join(" · "),
      color: "var(--color-success)",
    };
  });

  function pick(version: string) {
    picked = version;
    if (notesEl) notesEl.scrollTop = 0;
  }
</script>

<ServicePage label="Journal des modifications">
  {#snippet header()}
    <ServiceHeader title={head.title} detail={head.detail} color={head.color} alert={changelog.listError ? { title: "Échec :", text: changelog.listError, tone: "danger" } : null}>
      {#snippet mark()}<FileText class="ico" />{/snippet}
      {#snippet alertActions()}<Button size="sm" variant="secondary" onclick={() => changelog.loadAll(true)}><RefreshCw class="ico-sm" aria-hidden="true" />Réessayer</Button>{/snippet}
    </ServiceHeader>
  {/snippet}

  {#if changelog.listLoading}
    <EmptyState variant="zone" title="Chargement…" busy delay={200} />
  {:else if !changelog.listError && releases.length === 0}
    <EmptyState variant="zone" title="Aucune note de version publiée" />
  {:else if selected}
    {@const date = formatPublished(selected.published_at)}
    <ServiceGrid cols="list">
      <ServicePanel title="Versions">
        <div class="list">
          {#each releases as r (r.version)}
            <Button variant="bare" class="ver {r === selected ? 'ver--on' : ''}" aria-current={r === selected ? "true" : undefined} onclick={() => pick(r.version)}>
              <span class="ver-text"><span>{r.version}</span><small>{formatPublished(r.published_at) ?? ""}</small></span>
              {#if r === installed}<Badge>Installée</Badge>{/if}
            </Button>
          {/each}
        </div>
      </ServicePanel>
      <ServicePanel title="Version {selected.version}" note={date ? `Publiée le ${date}` : undefined}>
        <div class="pane" bind:this={notesEl}>
          <!-- Contenu nettoyé par DOMPurify -->
          <div class="notes-body">{@html renderNotes(selected.body)}</div>
        </div>
      </ServicePanel>
    </ServiceGrid>
  {/if}
</ServicePage>

<style>
  /* Liste et notes défilent chacune dans leur panneau. */
  .list, .pane { flex: 1 1 0; min-height: calc(var(--ctl-h-lg) * 7); overflow-y: auto; }
  .list { margin: 0 calc(-1 * var(--sp-4)); }
  .list :global(.btn-bare.ver) { display: flex; align-items: center; gap: var(--sp-4); width: 100%; min-height: calc(var(--ctl-h-lg) + var(--sp-4)); padding: var(--sp-2) var(--sp-4); border-radius: var(--r-ctl); text-align: left; }
  .list :global(.btn-bare.ver:hover) { background: var(--row-hover); }
  .list :global(.btn-bare.ver--on), .list :global(.btn-bare.ver--on:hover) { background: var(--row-selected); }
  .ver-text { flex: 1 1 0; min-width: 0; font-size: var(--fs-body-lg); line-height: 1.42; font-variant-numeric: tabular-nums; color: var(--color-text); }
  .ver-text small { display: block; font-size: var(--fs-xs); color: var(--color-subtext); }
  .pane { margin-top: var(--sp-5); }

  .notes-body { max-width: 100ch; user-select: text; font-size: var(--fs-body-lg); line-height: 1.6; color: var(--color-text); }
  .notes-body :global(p) { margin: var(--sp-3) 0; }
  .notes-body :global(h1), .notes-body :global(h2), .notes-body :global(h3) { margin: var(--sp-6) 0 var(--sp-2); font-size: var(--fs-subtitle); font-weight: 600; color: var(--color-text); }
  .notes-body :global(:first-child) { margin-top: 0; }
  .notes-body :global(ul) { margin: var(--sp-2) 0; padding-left: var(--sp-6); list-style: disc; }
  .notes-body :global(li + li) { margin-top: var(--sp-1); }
  .notes-body :global(hr) { margin: var(--sp-5) 0; border: none; border-top: 1px solid var(--color-border); }
  .notes-body :global(a) { color: var(--color-accent); text-decoration: underline; }
  .notes-body :global(code) { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); }

</style>

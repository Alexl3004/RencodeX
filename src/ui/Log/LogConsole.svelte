<!--
  LogConsole — fil d'activité (fenêtre « Activité ») : le journal de l'application, rangé par moment (démarrage, chaque
  lot, entre deux lots), messages identiques consécutifs regroupés (« ×4 »). L'info simple reste discrète ; succès,
  alertes et erreurs portent une icône. Remplace la console façon terminal de la maquette L5-17 (choix du 2026-12-10).
  Le regroupement est dans #lib/stores/app/logFeed (pur, testé) : le journal garde toutes ses lignes.
-->
<script lang="ts">
  import { Button, EmptyState, Segmented, Switch, SearchField } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { buildFeed, feedCopyText, isProblem, type FeedLine } from "#lib/stores/app/logFeed";
  import { plural } from "#lib/utils";
  import { tick } from "svelte";
  import { Copy, CircleCheck, CircleX, Trash2, X, TriangleAlert, ChevronRight } from "@lucide/svelte";

  let { onClose }: { onClose?: () => void } = $props();

  let container = $state<HTMLDivElement | null>(null);
  let autoScroll = $state(true);
  let copied = $state(false);
  let expanded = $state<Set<number>>(new Set());
  let filter = $state<"all" | "problems">("all");
  let query = $state("");

  const problems = $derived(encoder.logs.filter((e) => isProblem(e.level)).length);
  const filterOptions = $derived([
    { id: "all" as const, label: "Tout" },
    { id: "problems" as const, label: "Problèmes", hint: problems > 0 ? String(problems) : undefined },
  ]);
  const opts = $derived({ problemsOnly: filter === "problems", query });
  const feed = $derived(buildFeed(encoder.logs, opts));
  const shown = $derived(feed.reduce((n, s) => n + s.lines.length, 0));
  const isFiltered = $derived(filter !== "all" || query.trim() !== "");

  function toggleDetail(key: number) {
    const next = new Set(expanded);
    if (next.has(key)) next.delete(key); else next.add(key);
    expanded = next;
  }

  // Suit les nouvelles entrées tant que l'utilisateur n'est pas remonté dans le fil.
  $effect(() => {
    void shown;
    if (autoScroll && container) tick().then(() => { if (container) container.scrollTop = container.scrollHeight; });
  });

  /** Chemins Windows en police mono dans le texte (« Dossier de sortie : D:\Anime\Encoder »). */
  const PATH_RE = /([A-Za-z]:\\[^→—()\n]*?)(?=\s+[→—(]|,\s|\s*$)/g;
  function parts(text: string): { t: string; path: boolean }[] {
    const out: { t: string; path: boolean }[] = [];
    let last = 0;
    for (const m of text.matchAll(PATH_RE)) {
      if (m.index > last) out.push({ t: text.slice(last, m.index), path: false });
      out.push({ t: m[0], path: true });
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push({ t: text.slice(last), path: false });
    return out;
  }

  const timesTitle = (l: FeedLine) => (l.count > 1 ? `${plural(l.count, "fois", "fois")} : ${l.times.join(", ")}` : l.times[0] || undefined);

  async function copyAll() {
    try { await navigator.clipboard.writeText(feedCopyText(encoder.logs, opts)); } catch { return; }
    copied = true;
    setTimeout(() => (copied = false), 2000);
  }
</script>

<div class="lf">
  <div class="lf-tools">
    <Segmented label="Afficher" options={filterOptions} value={filter} onchange={(id) => (filter = id)} />
    <span class="lf-spacer"></span>
    <span class="lf-follow" title="Faire défiler jusqu'à la dernière entrée">
      <span aria-hidden="true">Suivre</span>
      <Switch checked={autoScroll} onchange={(v) => (autoScroll = v)} label="Suivre les nouvelles entrées" />
    </span>
    <span class="lf-sep" aria-hidden="true"></span>
    <Button variant="ghost" size="sm" onclick={copyAll} class="lf-tool {copied ? 'lf-tool--ok' : ''}"
      aria-label={copied ? "Copié" : isFiltered ? "Copier les entrées affichées" : "Copier tout le journal"}
      title={copied ? "Copié" : isFiltered ? "Copier les entrées affichées" : "Copier tout le journal"}>
      {#if copied}<CircleCheck class="ico" aria-hidden="true" />{:else}<Copy class="ico" aria-hidden="true" />{/if}
    </Button>
    <Button variant="ghost" size="sm" onclick={() => encoder.clearLogs()} class="lf-tool lf-tool--danger" aria-label="Effacer le journal" title="Effacer le journal">
      <Trash2 class="ico" aria-hidden="true" />
    </Button>
    {#if onClose}
      <Button variant="ghost" size="sm" onclick={onClose} class="lf-tool" aria-label="Fermer" title="Fermer">
        <X class="ico" aria-hidden="true" />
      </Button>
    {/if}
    <!-- Panneau étroit (ancré au rail) : la recherche prend sa propre ligne, sur toute la largeur. -->
    <SearchField size="sm" class="lf-search" bind:value={query} placeholder="Rechercher…" label="Rechercher dans l'activité" />
  </div>

  <div bind:this={container} class="lf-body" onscroll={() => {
    if (!container) return;
    const atBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 30;
    if (!atBottom && autoScroll) autoScroll = false;
  }}>
    {#if feed.length === 0}
      {#if encoder.logs.length === 0}
        <EmptyState title="Aucune activité" description="Les ajouts de fichiers, les lots et les erreurs apparaîtront ici." />
      {:else if filter === "problems" && query.trim() === ""}
        <EmptyState title="Aucun problème" description="Ni alerte ni erreur depuis le démarrage." />
      {:else}
        <EmptyState title="Aucun résultat" description="Modifiez la recherche ou affichez tout." />
      {/if}
    {:else}
      {#each feed as section (section.key)}
        <section class="lf-sec" aria-label={section.label}>
          <h3 class="lf-sec-head"><span class="lf-sec-label">{section.label}</span><span class="lf-sec-sum">{section.summary}</span></h3>
          {#each section.lines as line (line.key)}
            {@const open = expanded.has(line.key)}
            <div class="lf-row lf-row--{line.level}">
              <span class="lf-time" title={timesTitle(line)}>{line.time}</span>
              <span class="lf-ico" aria-hidden="true">
                {#if line.level === "success"}<CircleCheck class="ico-sm" />{:else if line.level === "warn"}<TriangleAlert class="ico-sm" />{:else if line.level === "error"}<CircleX class="ico-sm" />{/if}
              </span>
              <span class="lf-msg">
                {#if line.level === "warn"}<span class="sr-only">Alerte : </span>{:else if line.level === "error"}<span class="sr-only">Erreur : </span>{/if}
                {#each parts(line.text) as p, i (i)}{#if p.path}<span class="lf-path">{p.t}</span>{:else}{p.t}{/if}{/each}
              </span>
              {#if line.count > 1}<span class="lf-count" title={timesTitle(line)}>×{line.count}</span>{/if}
              {#if line.detail}
                <Button variant="ghost" size="sm" class="lf-more" aria-expanded={open}
                  title={open ? "Replier le détail" : "Afficher le détail (sortie FFmpeg complète…)"} onclick={() => toggleDetail(line.key)}>
                  Détail<ChevronRight class="ico-sm lf-chev {open ? 'lf-chev--open' : ''}" aria-hidden="true" />
                </Button>
                {#if open}<pre class="lf-detail">{line.detail}</pre>{/if}
              {/if}
            </div>
          {/each}
        </section>
      {/each}
    {/if}
  </div>
</div>

<style>
  .lf { display: flex; flex-direction: column; height: 100%; overflow: hidden; background: var(--color-layer-0); }

  .lf-tools {
    flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-4);
    padding: var(--sp-3) var(--sp-4) var(--sp-3) var(--sp-5);
    background: var(--bar-bg); border-bottom: 1px solid var(--color-border);
  }
  .lf-spacer { flex: 1; }
  .lf-sep { width: 1px; height: var(--sp-6); background: var(--color-border); }
  .lf-tools :global(.lf-search) { flex: 1 1 100%; width: 100%; }
  .lf-follow { display: inline-flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--color-subtext); white-space: nowrap; }
  .lf-tools :global(.btn.lf-tool) { width: var(--ctl-h-sm); padding: 0; color: var(--color-subtext); }
  .lf-tools :global(.btn.lf-tool:hover:not(:disabled)) { color: var(--color-text); }
  .lf-tools :global(.btn.lf-tool--ok) { color: var(--color-success); }
  .lf-tools :global(.btn.lf-tool--danger:hover:not(:disabled)) { color: var(--color-danger); }

  .lf-body { flex: 1; overflow-y: auto; padding: 0 0 var(--sp-4); }

  /* Repère de moment : collé en haut pendant le défilement, comme les en-têtes de groupe de la file. */
  .lf-sec-head {
    position: sticky; top: 0; z-index: 1; display: flex; align-items: baseline; gap: var(--sp-4);
    margin: 0; padding: var(--sp-5) var(--sp-5) var(--sp-2); background: var(--color-layer-0);
    font-size: var(--fs-xs); font-weight: 400;
  }
  .lf-sec-label { font-weight: 600; color: var(--color-text); }
  .lf-sec-sum { color: var(--color-subtext2); font-variant-numeric: tabular-nums; }

  .lf-row {
    position: relative; display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-4);
    padding: var(--sp-2) var(--sp-5); font-size: var(--fs-sm); line-height: 1.5;
  }
  .lf-row:hover { background: var(--row-hover); }
  .lf-time { flex: none; width: 5ch; color: var(--color-subtext2); font-variant-numeric: tabular-nums; }
  .lf-ico { flex: none; display: inline-flex; width: var(--sp-6); align-self: center; justify-content: center; }
  .lf-msg { flex: 1; min-width: 0; overflow-wrap: anywhere; color: var(--color-text); }
  .lf-path { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext); }
  .lf-count { flex: none; font-size: var(--fs-xs); color: var(--color-subtext2); font-variant-numeric: tabular-nums; }

  /* Niveaux : l'info s'efface ; succès, alertes et erreurs se lisent à l'icône (et au fond / liseré pour les problèmes). */
  .lf-row--info .lf-msg { color: var(--color-subtext); }
  .lf-row--success .lf-ico { color: var(--color-success); }
  .lf-row--warn { background: var(--row-warning); }
  .lf-row--warn .lf-ico { color: var(--color-warning); }
  .lf-row--error { background: var(--row-hover); }
  .lf-row--error::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--color-danger); }
  .lf-row--error .lf-ico { color: var(--color-danger); }

  .lf-row :global(.btn.lf-more) { flex: none; gap: var(--sp-1); min-height: 0; padding: 0 var(--sp-2); font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); }
  .lf-row :global(.lf-chev) { transition: transform calc(120ms * var(--motion-scale, 1)) ease-out; }
  .lf-row :global(.lf-chev--open) { transform: rotate(90deg); }
  .lf-detail {
    flex-basis: 100%; margin: var(--sp-2) 0 var(--sp-1) calc(5ch + var(--sp-6) + 2 * var(--sp-4)); padding: var(--sp-4) var(--sp-5);
    max-height: 260px; overflow: auto; border-radius: var(--r-ctl); background: var(--color-layer-1); border: 1px solid var(--color-border);
    font-family: var(--font-mono), monospace; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); white-space: pre-wrap; word-break: break-all;
  }
</style>

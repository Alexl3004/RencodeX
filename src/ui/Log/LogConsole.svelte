<script lang="ts">
  import { Button, EmptyState, Field, Segmented, Switch } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import Num from "#components/Num.svelte";
  import { tick } from "svelte";
  import { Copy, CircleCheck, Trash2, X, AlertTriangle, Search, ChevronRight } from '@lucide/svelte';

  let { onClose }: { onClose?: () => void } = $props();

  // ── État ────────────────────────────────────────────────────────────────────
  let container = $state<HTMLDivElement | null>(null);
  let autoScroll = $state(true);
  let copied = $state(false);
  // Entrées dont le détail (stderr FFmpeg complet…) est déplié, par id.
  let expanded = $state<Set<number>>(new Set());

  function toggleDetail(id: number) {
    const next = new Set(expanded);
    next.has(id) ? next.delete(id) : next.add(id);
    expanded = next;
  }

  // ── Filtres par niveau (segments de la barre d'outils) ──────────────────────
  type FilterId = "all" | "info" | "warn" | "error" | "success";

  const SECTIONS: { id: FilterId; label: string }[] = [
    { id: "all",     label: "Tout" },
    { id: "info",    label: "Info" },
    { id: "warn",    label: "Avertissements" },
    { id: "error",   label: "Erreurs" },
    { id: "success", label: "Succès" },
  ];

  let activeFilter = $state<FilterId>("all");
  let query = $state("");

  // ── Compteurs dérivés ───────────────────────────────────────────────────────
  let countInfo    = $derived(encoder.logs.filter(e => e.level === "info").length);
  let countWarn    = $derived(encoder.logs.filter(e => e.level === "warn").length);
  let countError   = $derived(encoder.logs.filter(e => e.level === "error").length);
  let countSuccess = $derived(encoder.logs.filter(e => e.level === "success").length);

  function countFor(id: FilterId): number {
    if (id === "all")     return encoder.logs.length;
    if (id === "info")    return countInfo;
    if (id === "warn")    return countWarn;
    if (id === "error")   return countError;
    if (id === "success") return countSuccess;
    return 0;
  }

  // Options du filtre : le compteur s'affiche en valeur secondaire (« Erreurs 2 »).
  let filterOptions = $derived(SECTIONS.map(s => ({ id: s.id, label: s.label, hint: String(countFor(s.id)) })));

  // ── Logs filtrés ────────────────────────────────────────────────────────────
  let q = $derived(query.trim().toLowerCase());
  let filteredLogs = $derived(
    encoder.logs.filter(e =>
      (activeFilter === "all" || e.level === activeFilter) &&
      (q === "" || e.msg.toLowerCase().includes(q) || (e.detail?.toLowerCase().includes(q) ?? false))
    )
  );
  let isFiltered = $derived(activeFilter !== "all" || q !== "");

  // Le store préfixe chaque message de son heure (« [13:22:04] … ») : affichée en colonne, le message à côté.
  const TIME_RE = /^\[(\d{1,2}:\d{2}:\d{2})\]\s*/;
  function splitTime(msg: string): { time: string; text: string } {
    const m = TIME_RE.exec(msg);
    return m ? { time: m[1], text: msg.slice(m[0].length) } : { time: "", text: msg };
  }

  // ── Auto-scroll ─────────────────────────────────────────────────────────────
  $effect(() => {
    const _len = filteredLogs.length;
    if (autoScroll && container) {
      tick().then(() => {
        container!.scrollTop = container!.scrollHeight;
      });
    }
  });

  // ── Couleur par niveau ──────────────────────────────────────────────────────
  const LEVEL_CLASS: Record<string, string> = {
    info:    "log-info",
    warn:    "log-warning",
    error:   "log-error",
    success: "log-success",
  };

  // ── Actions ─────────────────────────────────────────────────────────────────
  async function copyAll() {
    try {
      await navigator.clipboard.writeText(
        // Le détail est toujours copié (utile pour un rapport de bug), replié ou non.
        filteredLogs
          .map(l => l.detail ? `${l.msg}\n${l.detail.replace(/^/gm, "    ")}` : l.msg)
          .join("\n"),
      );
    } catch { return; }
    copied = true;
    setTimeout(() => (copied = false), 2000);
  }
</script>

<div class="page-root">
  <!-- Barre d'outils : filtre par niveau (avec compteurs), recherche, suivi, copie, effacement. -->
  <div class="log-tools">
    <Segmented compact label="Filtrer par niveau" options={filterOptions} value={activeFilter} onchange={(id) => (activeFilter = id)} />
    {#if isFiltered && filteredLogs.length !== encoder.logs.length}
      <span class="log-count"><Num value={filteredLogs.length} grouping /> sur <Num value={encoder.logs.length} grouping /></span>
    {/if}
    {#if encoder.logs.length >= 400}
      <span class="warn-badge" title="Le journal garde les 500 dernières entrées">
        <AlertTriangle class="ico-sm" aria-hidden="true" />Limite 500
      </span>
    {/if}
    <span class="log-tools-spacer"></span>
    <label class="log-search">
      <Search class="ico-sm absolute left-2 pointer-events-none" aria-hidden="true" />
      <Field size="sm" class="w-full"
        bind:value={query}
        placeholder="Rechercher…"
        aria-label="Rechercher dans le journal"
        onkeydown={(e) => { if (e.key === "Escape") { query = ""; } }}
      />
      {#if query}
        <Button variant="ghost" size="sm" class="log-search-clear" aria-label="Effacer la recherche" onclick={() => (query = "")}>
          <X class="ico-sm" aria-hidden="true" />
        </Button>
      {/if}
    </label>
    <span class="log-follow" title="Faire défiler jusqu'à la dernière entrée">
      <span aria-hidden="true">Suivre</span>
      <Switch checked={autoScroll} onchange={(v) => (autoScroll = v)} label="Suivre les nouvelles entrées" />
    </span>
    <span class="log-sep" aria-hidden="true"></span>
    <Button
      variant="ghost"
      size="sm"
      onclick={copyAll}
      class="tool-btn {copied ? 'tool-btn--success' : ''}"
      aria-label={copied ? 'Copié' : isFiltered ? 'Copier les logs affichés' : 'Copier tous les logs'}
      title={copied ? 'Copié' : isFiltered ? 'Copier les logs affichés' : 'Copier tous les logs'}
    >
      {#if copied}<CircleCheck class="ico" aria-hidden="true" />{:else}<Copy class="ico" aria-hidden="true" />{/if}
    </Button>
    <Button variant="ghost" size="sm" onclick={() => encoder.clearLogs()} class="tool-btn tool-btn--danger" aria-label="Effacer les logs" title="Effacer les logs">
      <Trash2 class="ico" aria-hidden="true" />
    </Button>
    {#if onClose}
      <Button variant="ghost" size="sm" onclick={onClose} class="tool-btn" aria-label="Fermer le journal" title="Fermer">
        <X class="ico" aria-hidden="true" />
      </Button>
    {/if}
  </div>

  <!-- Entrées : heure en colonne, point de niveau, message ; une erreur porte un liseré. -->
  <div
    bind:this={container}
    class="log-body"
    onscroll={() => {
      if (!container) return;
      const atBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 30;
      if (!atBottom && autoScroll) autoScroll = false;
    }}
  >
    {#if filteredLogs.length === 0}
      {#if encoder.logs.length === 0}
        <EmptyState title="Aucune entrée" description="Les événements apparaîtront ici (ajouts de fichiers, encodages, erreurs)." />
      {:else}
        <EmptyState
          title={q ? "Aucun résultat" : "Aucune entrée pour ce filtre"}
          description={q ? "Modifiez la recherche ou changez de filtre." : "Sélectionnez un autre filtre pour voir les entrées."}
        />
      {/if}
    {:else}
      {#each filteredLogs as entry (entry.id)}
        {@const open = expanded.has(entry.id)}
        {@const parts = splitTime(entry.msg)}
        <div class="log-row {LEVEL_CLASS[entry.level] ?? 'log-info'}">
          <span class="log-time">{parts.time}</span>
          <span class="log-dot"></span>
          <span class="log-msg">{parts.text}</span>
          {#if entry.detail}
            <Button
              variant="ghost"
              size="sm"
              class="log-toggle"
              aria-expanded={open}
              title={open ? "Replier la sortie FFmpeg" : "Afficher la sortie FFmpeg complète"}
              onclick={() => toggleDetail(entry.id)}
            >
              <ChevronRight class="ico-sm transition-transform {open ? 'rotate-90' : ''}" aria-hidden="true" />
              stderr
            </Button>
            {#if open}
              <pre class="log-detail">{entry.detail}</pre>
            {/if}
          {/if}
        </div>
      {/each}
    {/if}
  </div>
</div>

<style>
  .page-root { display: flex; flex-direction: column; height: 100%; overflow: hidden; background: var(--color-layer-0); }

  /* ── Barre d'outils ──────────────────────────────────────────────────────── */
  .log-tools {
    flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4);
    min-height: var(--bar-h); padding: var(--sp-2) var(--sp-4) var(--sp-2) var(--sp-5);
    background: var(--bar-bg); border-bottom: 1px solid var(--color-border);
  }
  .log-tools-spacer { flex: 1; }
  .log-count { font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); white-space: nowrap; }
  .log-sep { width: 1px; height: var(--sp-6); background: var(--color-border); }
  .log-search { position: relative; display: inline-flex; align-items: center; width: 200px; color: var(--color-subtext2); }
  .log-search :global(.ctl-input) { width: 100%; padding: 0 var(--sp-7); }
  .log-search :global(.btn.log-search-clear) { position: absolute; right: var(--sp-1); width: calc(var(--ctl-h-sm) - var(--sp-2)); min-height: 0; height: calc(var(--ctl-h-sm) - var(--sp-2)); padding: 0; color: var(--color-subtext); }
  .log-search :global(.btn.log-search-clear:hover) { color: var(--color-text); }
  .log-follow { display: inline-flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--color-subtext); white-space: nowrap; }
  .log-tools :global(.btn.tool-btn) { width: var(--ctl-h-sm); padding: 0; color: var(--color-subtext); }
  .log-tools :global(.btn.tool-btn:hover:not(:disabled)) { color: var(--color-text); }
  .log-tools :global(.btn.tool-btn--success) { color: var(--color-success); }
  .log-tools :global(.btn.tool-btn--danger:hover:not(:disabled)) { color: var(--color-danger); }
  /* Limite du journal : texte d'alerte, sans pastille. */
  .warn-badge { display: inline-flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-xs); color: var(--color-warning); white-space: nowrap; }

  /* ── Entrées : texte technique (mono) ; le niveau se lit au point et à la couleur ── */
  .log-body { flex: 1; overflow-y: auto; padding: var(--sp-3) 0; display: flex; flex-direction: column; }
  .log-row {
    position: relative; display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-4);
    padding: var(--sp-1) var(--sp-5); font-family: var(--font-mono), monospace; font-size: var(--fs-xs); line-height: 1.6;
  }
  .log-row:hover { background: var(--row-hover); }
  .log-time { flex: none; min-width: 8ch; color: var(--color-subtext2); font-variant-numeric: tabular-nums; }
  .log-dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; align-self: flex-start; margin-top: calc((1.6em - 6px) / 2); }
  .log-msg { flex: 1; min-width: 0; white-space: pre-wrap; word-break: break-all; }

  /* Nouvelles lignes : fondu seul. Limité aux dernières lignes pour ne pas animer un journal de plusieurs milliers d'entrées. */
  .log-row:nth-last-child(-n + 6) { animation: log-in calc(0.15s * var(--motion-scale, 1)) ease-out backwards; }
  @keyframes log-in { from { opacity: 0; } to { opacity: 1; } }

  /* Détail repliable (stderr FFmpeg complet d'un échec), aligné sur le message. */
  .log-row :global(.btn.log-toggle) { flex-shrink: 0; gap: var(--sp-1); min-height: 0; padding: 0 var(--sp-2); font-family: inherit; font-size: var(--fs-xs); font-weight: 400; color: inherit; }
  .log-detail { flex-basis: 100%; margin: var(--sp-2) 0 var(--sp-1) calc(8ch + var(--sp-7)); padding: var(--sp-4) var(--sp-5); max-height: 260px; overflow: auto; border-radius: var(--radius-sm); background: var(--color-layer-2); color: var(--color-subtext); font-family: var(--font-mono), monospace; font-size: var(--fs-xs); line-height: 1.5; white-space: pre-wrap; word-break: break-all; user-select: text; }

  /* Niveaux : point + couleur du message ; une erreur porte en plus un liseré à gauche (même grammaire que la file). */
  .log-info .log-msg { color: var(--color-text); }
  .log-info .log-dot { background: var(--color-subtext2); }
  .log-warning .log-msg { color: var(--color-warning); }
  .log-warning .log-dot { background: var(--color-warning); }
  .log-error .log-msg { color: var(--color-danger); }
  .log-error .log-dot { background: var(--color-danger); }
  .log-error::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--color-danger); }
  .log-success .log-msg { color: var(--color-success); }
  .log-success .log-dot { background: var(--color-success); }
</style>

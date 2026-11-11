<script lang="ts">
  import { Button, EmptyState, Field, Switch } from "#components/base";
  import { sidebarCollapsed } from "#lib/stores/app/sidebar.svelte";
  import SidebarToggle from "#components/SidebarToggle.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import Num from "#components/Num.svelte";
  import { tick } from "svelte";
  import {
    Copy, CircleCheck, Trash2, X, AlertTriangle,
    Info, TriangleAlert, CircleX, CircleCheckBig, ScrollText, Search, ChevronRight,
  } from '@lucide/svelte';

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

  // ── Sections sidebar ────────────────────────────────────────────────────────
  type FilterId = "all" | "info" | "warn" | "error" | "success";

  const SECTIONS: { id: FilterId; label: string; icon: any; desc: string }[] = [
    { id: "all",     label: "Tout",            icon: ScrollText,   desc: "Toutes les entrées" },
    { id: "info",    label: "Info",            icon: Info,         desc: "Messages d'info" },
    { id: "warn",    label: "Avertissements",  icon: TriangleAlert, desc: "Warnings" },
    { id: "error",   label: "Erreurs",         icon: CircleX,      desc: "Erreurs critiques" },
    { id: "success", label: "Succès",          icon: CircleCheckBig, desc: "Opérations réussies" },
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

  // ── Logs filtrés ────────────────────────────────────────────────────────────
  let q = $derived(query.trim().toLowerCase());
  let filteredLogs = $derived(
    encoder.logs.filter(e =>
      (activeFilter === "all" || e.level === activeFilter) &&
      (q === "" || e.msg.toLowerCase().includes(q) || (e.detail?.toLowerCase().includes(q) ?? false))
    )
  );
  let isFiltered = $derived(activeFilter !== "all" || q !== "");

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

  <!-- ── Sidebar ──────────────────────────────────────────────────────────── -->
  <aside class="sidebar" class:sidebar--collapsed={sidebarCollapsed()}>
    <div class="sidebar-header">
      <span class="sidebar-title">Journal</span>
      <span class="sidebar-sub">Logs · Activité</span>
      <SidebarToggle />
    </div>

    <nav class="sidebar-nav" aria-label="Filtres">
      {#each SECTIONS as sec}
        {@const count = countFor(sec.id)}
        <Button
          variant="ghost"
          class="nav-item {activeFilter === sec.id ? 'nav-item--active' : ''}"
          onclick={() => (activeFilter = sec.id)}
          aria-label={sec.label}
          title={sidebarCollapsed() ? sec.label : undefined}
          aria-current={activeFilter === sec.id ? "page" : undefined}
        >
          <div class="nav-item-icon nav-item-icon--{sec.id}">
            <sec.icon class="ico" aria-hidden="true" />
          </div>
          <div class="nav-item-text">
            <span class="nav-item-label">{sec.label}</span>
            <span class="nav-item-desc">{sec.desc}</span>
          </div>
          {#if count > 0}
            <span class="nav-badge nav-badge--{sec.id}"><Num value={count} /></span>
          {/if}
        </Button>
      {/each}
    </nav>

    <!-- Sidebar footer : auto-scroll + actions -->
    <div class="sidebar-footer">
      <!-- Auto-scroll toggle -->
      <label class="autoscroll-toggle" title="Auto-scroll">
        <Switch checked={autoScroll} onchange={(v) => (autoScroll = v)} label="Auto-scroll" />
        <span class="toggle-label collapsible-label">Auto-scroll</span>
      </label>

      <!-- Actions -->
      <div class="footer-actions">
        <Button
          variant="secondary"
          size="sm"
          onclick={copyAll}
          class="footer-btn {copied ? 'footer-btn--success' : ''}"
          aria-label={copied ? 'Copié' : isFiltered ? 'Copier les logs affichés' : 'Copier tous les logs'}
          title={copied ? 'Copié' : isFiltered ? 'Copier les logs affichés' : 'Copier tous les logs'}
        >
          {#if copied}
            <CircleCheck class="ico" aria-hidden="true" />
            <span class="collapsible-label">Copié</span>
          {:else}
            <Copy class="ico" aria-hidden="true" />
            <span class="collapsible-label">{isFiltered ? "Copier la vue" : "Copier tout"}</span>
          {/if}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onclick={() => encoder.clearLogs()}
          class="footer-btn footer-btn--danger"
          aria-label="Effacer les logs"
          title="Effacer les logs"
        >
          <Trash2 class="ico" aria-hidden="true" />
          <span class="collapsible-label">Effacer</span>
        </Button>
      </div>
    </div>
  </aside>

  <!-- ── Content panel ────────────────────────────────────────────────────── -->
  <div class="content-panel">
    <!-- Header content -->
    <header class="content-header">
      <div>
        <h2 class="content-title">
          {SECTIONS.find(s => s.id === activeFilter)?.label ?? "Journal"}
        </h2>
        <p class="content-desc">
          <Num value={filteredLogs.length} grouping /> entrée{filteredLogs.length !== 1 ? "s" : ""}
          {#if isFiltered && filteredLogs.length !== encoder.logs.length}
            <span class="desc-total">sur <Num value={encoder.logs.length} grouping /> au total</span>
          {/if}
        </p>
      </div>
      <div class="header-right">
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
        {#if encoder.logs.length >= 400}
          <span class="warn-badge">
            <AlertTriangle class="ico-sm" aria-hidden="true" />
            Limite 500
          </span>
        {/if}
        {#if onClose}
          <Button variant="ghost" size="sm" onclick={onClose} class="close-btn" aria-label="Fermer le journal">
            <X class="ico" aria-hidden="true" />
          </Button>
        {/if}
      </div>
    </header>

    <!-- Log entries -->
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
          <div class="log-row {LEVEL_CLASS[entry.level] ?? 'log-info'}">
            <span class="log-dot"></span>
            <span class="log-msg">{entry.msg}</span>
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
</div>

<style>
  /* ── Disposition ────────────────────────────────────────────────────────── */
  .page-root { display: flex; height: 100%; overflow: hidden; background: var(--color-layer-0); }

  /* ── Barre latérale : filtres par niveau ─────────────────────────────────── */
  .sidebar { width: 200px; flex-shrink: 0; display: flex; flex-direction: column; background: var(--color-layer-1); border-right: 1px solid var(--color-border); overflow: hidden; }
  .sidebar-header { padding: var(--sp-6) var(--sp-6) var(--sp-5); border-bottom: 1px solid var(--color-border); flex-shrink: 0; }
  .sidebar-title { display: block; font-size: var(--fs-subtitle); font-weight: 600; color: var(--color-text); }
  .sidebar-sub { display: block; margin-top: var(--sp-1); font-size: var(--fs-xs); color: var(--color-subtext); }
  .sidebar-nav { flex: 1; display: flex; flex-direction: column; padding: var(--sp-4) 0; gap: var(--sp-1); overflow-y: auto; }

  /* Filtres : <Button ghost> pleine largeur ; le filtre actif prend le fond de ligne sélectionnée et le liseré d'accent. */
  .sidebar-nav :global(.btn.nav-item) {
    justify-content: flex-start; gap: var(--sp-5); width: 100%; min-height: 48px; padding: var(--sp-4) var(--sp-5);
    border: 0; border-left: 2px solid transparent; border-radius: 0; font-weight: 400; text-align: left;
  }
  .sidebar-nav :global(.btn.nav-item:hover) { background-color: var(--row-hover); }
  .sidebar-nav :global(.btn.nav-item--active) { background-color: var(--row-selected); border-left-color: var(--color-accent); }
  .nav-item-icon { color: var(--color-subtext); flex-shrink: 0; display: flex; align-items: center; }
  .nav-item-icon--warn  { color: var(--color-warning); }
  .nav-item-icon--error { color: var(--color-danger); }
  .nav-item-icon--success { color: var(--color-success); }
  .nav-item-text { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; flex: 1; text-align: left; }
  .nav-item-label { font-size: var(--fs-sm); color: var(--color-subtext); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sidebar-nav :global(.nav-item--active .nav-item-label) { color: var(--color-text); }
  .nav-item-desc { font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  /* Nouvelles lignes : fondu seul. Limité aux dernières lignes pour ne pas animer un journal de plusieurs milliers d'entrées. */
  .log-row:nth-last-child(-n + 6) { animation: log-in calc(0.15s * var(--motion-scale, 1)) ease-out backwards; }
  @keyframes log-in { from { opacity: 0; } to { opacity: 1; } }

  /* Compteurs : chiffre en texte ; seuls les niveaux d'anomalie prennent leur couleur. */
  .nav-badge { flex-shrink: 0; margin-right: var(--sp-4); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .nav-badge--warn    { color: var(--color-warning); }
  .nav-badge--error   { color: var(--color-danger); }
  .nav-badge--success { color: var(--color-success); }

  /* ── Pied de barre : défilement automatique + actions ────────────────────── */
  .sidebar-footer { padding: var(--sp-5); border-top: 1px solid var(--color-border); flex-shrink: 0; display: flex; flex-direction: column; gap: var(--sp-4); }
  .autoscroll-toggle { display: flex; align-items: center; gap: var(--sp-4); width: 100%; }
  .toggle-label { font-size: var(--fs-xs); color: var(--color-subtext); }
  .footer-actions { display: flex; gap: var(--sp-3); }
  .footer-actions :global(.btn.footer-btn) { flex: 1; font-weight: 400; color: var(--color-subtext); }
  .footer-actions :global(.btn.footer-btn:hover:not(:disabled)) { color: var(--color-text); }
  .footer-actions :global(.btn.footer-btn--success) { color: var(--color-success); }
  .footer-actions :global(.btn.footer-btn--danger:hover:not(:disabled)) { color: var(--color-danger); }

  /* ── Panneau de contenu ──────────────────────────────────────────────────── */
  .content-panel { flex: 1; display: flex; flex-direction: column; overflow: hidden; }
  .content-header { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--sp-5); padding: var(--sp-5) var(--sp-6); border-bottom: 1px solid var(--color-border); flex-shrink: 0; }
  .content-title { margin: 0 0 var(--sp-1); font-size: var(--fs-subtitle); font-weight: 600; color: var(--color-text); }
  .content-desc { margin: 0; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .desc-total { margin-left: var(--sp-2); }
  .header-right { display: flex; align-items: center; gap: var(--sp-4); flex-shrink: 0; }
  .log-search { position: relative; display: inline-flex; align-items: center; min-width: 160px; color: var(--color-subtext2); }
  .log-search :global(.ctl-input) { width: 100%; padding: 0 var(--sp-7); }
  .log-search :global(.btn.log-search-clear) { position: absolute; right: var(--sp-1); width: calc(var(--ctl-h-sm) - var(--sp-2)); min-height: 0; height: calc(var(--ctl-h-sm) - var(--sp-2)); padding: 0; color: var(--color-subtext); }
  .log-search :global(.btn.log-search-clear:hover) { color: var(--color-text); }
  /* Limite du journal : texte d'alerte, sans pastille. */
  .warn-badge { display: inline-flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-xs); color: var(--color-warning); }
  .header-right :global(.btn.close-btn) { width: var(--ctl-h-sm); padding: 0; color: var(--color-subtext); }
  .header-right :global(.btn.close-btn:hover) { color: var(--color-text); }

  /* ── Entrées : texte technique (mono) ; le niveau se lit à la couleur du texte et au point ── */
  .log-body { flex: 1; overflow-y: auto; padding: var(--sp-5) var(--sp-6); display: flex; flex-direction: column; gap: var(--sp-1); }
  .log-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-4); font-family: var(--font-mono), monospace; font-size: var(--fs-xs); line-height: 1.6; padding: var(--sp-1) var(--sp-4); border-radius: var(--r-ctl); }
  .log-dot { width: 5px; height: 5px; border-radius: 50%; flex-shrink: 0; margin-top: 5px; }
  .log-msg { flex: 1; white-space: pre-wrap; word-break: break-all; }

  /* Détail repliable (stderr FFmpeg complet d'un échec). */
  .log-row :global(.btn.log-toggle) { flex-shrink: 0; gap: var(--sp-1); min-height: 0; padding: 0 var(--sp-2); font-family: inherit; font-size: var(--fs-xs); font-weight: 400; color: inherit; }
  .log-detail { flex-basis: 100%; margin: var(--sp-2) 0 var(--sp-1) var(--sp-6); padding: var(--sp-4) var(--sp-5); max-height: 260px; overflow: auto; border-radius: var(--r-ctl); background: var(--color-layer-2); color: var(--color-subtext); font-family: var(--font-mono), monospace; font-size: var(--fs-xs); line-height: 1.5; white-space: pre-wrap; word-break: break-all; user-select: text; }

  /* Niveaux : couleur de texte + point, pas de fond ni de contour teintés. */
  .log-info { color: var(--color-subtext); }
  .log-info .log-dot { background: var(--color-subtext2); }
  .log-warning { color: var(--color-warning); }
  .log-warning .log-dot { background: var(--color-warning); }
  .log-error { color: var(--color-danger); }
  .log-error .log-dot { background: var(--color-danger); }
  .log-success { color: var(--color-success); }
  .log-success .log-dot { background: var(--color-success); }
</style>
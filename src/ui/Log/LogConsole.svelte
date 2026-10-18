<script lang="ts">
  import { sidebarCollapsed } from "$lib/stores/app/sidebar.svelte";
  import SidebarToggle from "$components/SidebarToggle.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import Num from "$components/Num.svelte";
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

<div class="page-root" class:page-root--horizontal={encoder.innerNavLayout === "horizontal"}>

  <!-- ── Sidebar ──────────────────────────────────────────────────────────── -->
  <aside class="sidebar" class:sidebar--collapsed={sidebarCollapsed(encoder.innerNavLayout)}>
    <div class="sidebar-header">
      <span class="sidebar-title">Journal</span>
      <span class="sidebar-sub">Logs · Activité</span>
      <SidebarToggle />
    </div>

    <nav class="sidebar-nav" aria-label="Filtres">
      {#each SECTIONS as sec}
        {@const count = countFor(sec.id)}
        <button
          type="button"
          class="nav-item {activeFilter === sec.id ? 'nav-item--active' : ''}"
          onclick={() => (activeFilter = sec.id)}
          aria-label={sec.label}
          title={sidebarCollapsed(encoder.innerNavLayout) ? sec.label : undefined}
          aria-current={activeFilter === sec.id ? "page" : undefined}
        >
          <div class="nav-item-icon nav-item-icon--{sec.id}">
            <sec.icon class="w-3.5 h-3.5" />
          </div>
          <div class="nav-item-text">
            <span class="nav-item-label">{sec.label}</span>
            <span class="nav-item-desc">{sec.desc}</span>
          </div>
          {#if count > 0}
            <span class="nav-badge nav-badge--{sec.id}"><Num value={count} /></span>
          {/if}
          {#if activeFilter === sec.id}
            <div class="nav-item-indicator" aria-hidden="true"></div>
          {/if}
        </button>
      {/each}
    </nav>

    <!-- Sidebar footer : auto-scroll + actions -->
    <div class="sidebar-footer">
      <!-- Auto-scroll toggle -->
      <button
        type="button"
        role="switch"
        aria-checked={autoScroll}
        onclick={() => (autoScroll = !autoScroll)}
        class="autoscroll-toggle {autoScroll ? 'autoscroll-toggle--on' : ''}"
        aria-label="Auto-scroll"
        title="Auto-scroll"
      >
        <span class="switch-track {autoScroll ? 'switch-on' : 'switch-off'}">
          <span class="switch-thumb {autoScroll ? 'thumb-on' : 'thumb-off'}"></span>
        </span>
        <span class="toggle-label collapsible-label">Auto-scroll</span>
      </button>

      <!-- Actions -->
      <div class="footer-actions">
        <button
          type="button"
          onclick={copyAll}
          class="footer-btn {copied ? 'footer-btn--success' : ''}"
          aria-label={copied ? 'Copié' : isFiltered ? 'Copier les logs affichés' : 'Copier tous les logs'}
          title={copied ? 'Copié' : isFiltered ? 'Copier les logs affichés' : 'Copier tous les logs'}
        >
          {#if copied}
            <CircleCheck class="w-3.5 h-3.5" />
            <span class="collapsible-label">Copié</span>
          {:else}
            <Copy class="w-3.5 h-3.5" />
            <span class="collapsible-label">{isFiltered ? "Copier la vue" : "Copier tout"}</span>
          {/if}
        </button>
        <button
          type="button"
          onclick={() => encoder.clearLogs()}
          class="footer-btn footer-btn--danger"
          aria-label="Effacer les logs"
          title="Effacer les logs"
        >
          <Trash2 class="w-3.5 h-3.5" />
          <span class="collapsible-label">Effacer</span>
        </button>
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
          <Search class="w-3 h-3" aria-hidden="true" />
          <input
            type="text"
            bind:value={query}
            placeholder="Rechercher…"
            aria-label="Rechercher dans le journal"
            onkeydown={(e) => { if (e.key === "Escape") { query = ""; } }}
          />
          {#if query}
            <button type="button" class="log-search-clear" aria-label="Effacer la recherche" onclick={() => (query = "")}>
              <X class="w-3 h-3" aria-hidden="true" />
            </button>
          {/if}
        </label>
        {#if encoder.logs.length >= 400}
          <span class="warn-badge">
            <AlertTriangle class="w-3 h-3" />
            Limite 500
          </span>
        {/if}
        {#if onClose}
          <button
            type="button"
            onclick={onClose}
            class="close-btn"
            aria-label="Fermer le journal"
          >
            <X class="w-4 h-4" />
          </button>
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
        <div class="empty-state">
          <ScrollText class="w-8 h-8" style="color:var(--color-subtext2);" />
          <span class="empty-label">
            {encoder.logs.length === 0 ? "Aucune activité" : q ? "Aucun résultat" : "Aucune entrée pour ce filtre"}
          </span>
          <span class="empty-sub">
            {encoder.logs.length === 0
              ? "Les logs apparaîtront ici lors d'un encodage."
              : q ? "Modifiez la recherche ou changez de filtre."
              : "Sélectionnez un autre filtre pour voir les entrées."}
          </span>
        </div>
      {:else}
        {#each filteredLogs as entry (entry.id)}
          {@const open = expanded.has(entry.id)}
          <div class="log-row {LEVEL_CLASS[entry.level] ?? 'log-info'}">
            <span class="log-dot"></span>
            <span class="log-msg">{entry.msg}</span>
            {#if entry.detail}
              <button
                type="button"
                class="log-toggle"
                aria-expanded={open}
                title={open ? "Replier la sortie FFmpeg" : "Afficher la sortie FFmpeg complète"}
                onclick={() => toggleDetail(entry.id)}
              >
                <ChevronRight class="w-3 h-3 shrink-0 transition-transform {open ? 'rotate-90' : ''}" />
                stderr
              </button>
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
  /* ── Layout ─────────────────────────────────────────────────────────────── */
  .page-root {
    display: flex;
    height: 100%;
    overflow: hidden;
    background: var(--color-surface);
  }

  /* ── Sidebar ─────────────────────────────────────────────────────────────── */
  .sidebar {
    width: 200px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    background: var(--color-panel);
    border-right: 1px solid var(--color-border);
    overflow: hidden;
  }

  .sidebar-header {
    padding: 20px 16px 14px;
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
  }
  .sidebar-title {
    display: block;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-md);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
  }
  .sidebar-sub {
    display: block;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    margin-top: 2px;
  }

  .sidebar-nav {
    flex: 1;
    display: flex;
    flex-direction: column;
    padding: 8px 0;
    gap: 1px;
    overflow-y: auto;
  }

  /* Nav items */
  .nav-item {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 14px;
    min-height: 48px;
    width: 100%;
    background: transparent;
    border: none;
    border-left: 2px solid transparent;
    cursor: pointer;
    text-align: left;
    transition:
      background calc(0.12s * var(--motion-scale, 1)),
      border-color calc(0.12s * var(--motion-scale, 1));
  }
  .nav-item:hover {
    background: color-mix(in srgb, var(--color-accent) 6%, transparent);
  }
  .nav-item--active {
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
    border-left-color: var(--color-accent);
  }

  .nav-item-icon {
    color: var(--color-subtext);
    flex-shrink: 0;
    display: flex;
    align-items: center;
  }
  .nav-item--active .nav-item-icon {
    color: var(--color-accent);
  }

  /* Couleurs icône par type — état inactif */
  .nav-item-icon--warn  { color: var(--color-warning); }
  .nav-item-icon--error { color: var(--color-danger); }
  .nav-item-icon--success { color: var(--color-success); }

  .nav-item-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1;
  }
  .nav-item-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 500;
    color: var(--color-subtext);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .nav-item--active .nav-item-label {
    color: var(--color-text);
  }
  .nav-item-desc {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .nav-item-indicator {
    position: absolute;
    right: 0;
    top: 50%;
    transform: translateY(-50%);
    width: 3px;
    height: 16px;
    border-radius: 2px 0 0 2px;
    background: var(--color-accent);
  }

  /* Nouvelles lignes : fondu + léger glissement. Limité aux dernières lignes pour ne pas animer
     un journal de plusieurs milliers d'entrées à chaque changement de filtre. */
  .log-row:nth-last-child(-n + 6) {
    animation: log-in calc(0.2s * var(--motion-scale, 1)) cubic-bezier(0.22, 1, 0.36, 1) backwards;
  }
  @keyframes log-in {
    from { opacity: 0; transform: translateY(4px); }
    to   { opacity: 1; transform: translateY(0); }
  }

  /* Badges de comptage */
  .nav-badge {
    transition: background calc(0.2s * var(--motion-scale, 1)), color calc(0.2s * var(--motion-scale, 1));
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 600;
    padding: 1px 5px;
    border-radius: var(--radius-full, 999px);
    background: var(--color-muted);
    color: var(--color-subtext2);
    flex-shrink: 0;
    margin-right: 10px;
  }
  .nav-badge--warn    { background: color-mix(in srgb, var(--color-warning) 15%, transparent); color: var(--color-warning); }
  .nav-badge--error   { background: color-mix(in srgb, var(--color-danger)  15%, transparent); color: var(--color-danger); }
  .nav-badge--success { background: color-mix(in srgb, var(--color-success) 15%, transparent); color: var(--color-success); }

  /* ── Sidebar footer ──────────────────────────────────────────────────────── */
  .sidebar-footer {
    padding: 12px 12px;
    border-top: 1px solid var(--color-border);
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  /* Auto-scroll toggle */
  .autoscroll-toggle {
    display: flex;
    align-items: center;
    gap: 8px;
    background: transparent;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    padding: 7px 10px;
    cursor: pointer;
    width: 100%;
    transition: border-color calc(0.15s * var(--motion-scale, 1)), background calc(0.15s * var(--motion-scale, 1));
  }
  .autoscroll-toggle--on {
    border-color: color-mix(in srgb, var(--color-accent) 30%, var(--color-border));
    background: color-mix(in srgb, var(--color-accent) 6%, transparent);
  }
  .toggle-label {
    font-size: var(--fs-xs);
    font-weight: 500;
    color: var(--color-subtext);
  }

  /* Switch inline */
  .switch-track {
    position: relative;
    display: inline-block;
    width: 28px;
    height: 15px;
    border-radius: 999px;
    border: 1px solid;
    transition: background calc(0.15s * var(--motion-scale, 1)), border-color calc(0.15s * var(--motion-scale, 1));
    flex-shrink: 0;
  }
  .switch-on  { background: var(--color-accent); border-color: var(--color-accent); }
  .switch-off { background: var(--color-muted);  border-color: var(--color-border2, var(--color-border)); }
  .switch-thumb {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    width: 11px;
    height: 11px;
    border-radius: 50%;
    background: white;
    transition: left calc(0.15s * var(--motion-scale, 1));
  }
  .thumb-on  { left: 15px; }
  .thumb-off { left: 2px; }

  /* Action buttons */
  .footer-actions {
    display: flex;
    gap: 6px;
  }
  .footer-btn {
    flex: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    padding: 7px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    font-size: var(--fs-xs);
    font-weight: 500;
    color: var(--color-subtext);
    cursor: pointer;
    transition: border-color calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1)), background calc(0.1s * var(--motion-scale, 1));
  }
  .footer-btn:hover { border-color: var(--color-subtext2); color: var(--color-text); }
  .footer-btn--success {
    border-color: color-mix(in srgb, var(--color-success) 30%, var(--color-border));
    color: var(--color-success);
    background: color-mix(in srgb, var(--color-success) 7%, var(--color-surface));
  }
  .footer-btn--danger:hover {
    border-color: color-mix(in srgb, var(--color-danger) 40%, var(--color-border));
    color: var(--color-danger);
    background: color-mix(in srgb, var(--color-danger) 6%, var(--color-surface));
  }

  /* ── Content panel ───────────────────────────────────────────────────────── */
  .content-panel {
    flex: 1;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .content-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 16px 20px 14px;
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
  }
  .content-title {
    font-size: var(--fs-lg);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.01em;
    margin: 0 0 4px;
  }
  .content-desc {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
    margin: 0;
  }
  .desc-total {
    opacity: 0.7;
    margin-left: 4px;
  }

  .header-right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }
  .log-search {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: var(--ctl-h-sm, 24px);
    padding: 0 8px;
    min-width: 160px;
    background: var(--color-field, var(--color-surface));
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    color: var(--color-subtext2);
  }
  .log-search:focus-within { border-color: var(--color-accent); }
  .log-search input {
    flex: 1;
    min-width: 0;
    background: transparent;
    border: none;
    outline: none;
    color: var(--color-text);
    font-size: var(--fs-xs);
  }
  .log-search-clear {
    display: inline-flex;
    padding: 0;
    background: transparent;
    border: none;
    color: var(--color-subtext);
    cursor: pointer;
  }
  .log-search-clear:hover { color: var(--color-text); }
  .warn-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-warning);
    background: color-mix(in srgb, var(--color-warning) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-warning) 25%, transparent);
    padding: 3px 8px;
    border-radius: var(--radius-full, 999px);
  }
  .close-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border);
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    transition: border-color calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
  }
  .close-btn:hover { border-color: var(--color-subtext2); color: var(--color-text); }

  /* ── Log body ────────────────────────────────────────────────────────────── */
  .log-body {
    flex: 1;
    overflow-y: auto;
    padding: 12px 16px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .log-row {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    line-height: 1.6;
    padding: 3px 8px;
    border-radius: var(--radius-xs);
    border: 1px solid transparent;
  }
  .log-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    flex-shrink: 0;
    margin-top: 5px;
  }
  .log-msg {
    flex: 1;
    white-space: pre-wrap;
    word-break: break-all;
  }

  /* Détail repliable (stderr FFmpeg complet d'un échec) */
  .log-toggle {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
    padding: 0 6px;
    border: 1px solid color-mix(in srgb, currentColor 30%, transparent);
    border-radius: 999px;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: var(--fs-2xs);
    line-height: 1.5;
    opacity: 0.75;
    cursor: pointer;
  }
  .log-toggle:hover { opacity: 1; }
  .log-detail {
    flex-basis: 100%;
    margin: 4px 0 2px 13px;
    padding: 8px 10px;
    max-height: 260px;
    overflow: auto;
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    color: var(--color-subtext);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    line-height: 1.5;
    white-space: pre-wrap;
    word-break: break-all;
    user-select: text;
  }

  /* Niveaux */
  .log-info {
    color: var(--color-subtext);
  }
  .log-info .log-dot { background: var(--color-subtext2); }

  .log-warning {
    color: var(--color-warning);
    background: color-mix(in srgb, var(--color-warning) 5%, transparent);
    border-color: color-mix(in srgb, var(--color-warning) 12%, transparent);
  }
  .log-warning .log-dot { background: var(--color-warning); }

  .log-error {
    color: var(--color-danger);
    background: color-mix(in srgb, var(--color-danger) 5%, transparent);
    border-color: color-mix(in srgb, var(--color-danger) 12%, transparent);
  }
  .log-error .log-dot { background: var(--color-danger); }

  .log-success {
    color: var(--color-success);
    background: color-mix(in srgb, var(--color-success) 5%, transparent);
    border-color: color-mix(in srgb, var(--color-success) 12%, transparent);
  }
  .log-success .log-dot { background: var(--color-success); }

  /* ── Empty state ─────────────────────────────────────────────────────────── */
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    flex: 1;
    padding: 48px 24px;
    gap: 8px;
    text-align: center;
  }
  .empty-label {
    font-size: var(--fs-md);
    font-weight: 500;
    color: var(--color-subtext);
    margin-top: 4px;
  }
  .empty-sub {
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
    max-width: 260px;
    line-height: 1.5;
  }

  /* ── Layout horizontal ──────────────────────────────────────────────────── */
  .page-root--horizontal {
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }
  .page-root--horizontal .sidebar {
    width: 100%;
    height: auto;
    flex-direction: column;
    border-right: none;
    border-bottom: 1px solid var(--color-border);
    padding: 0;
    gap: 0;
    overflow: visible;
    flex-shrink: 0;
  }
  .page-root--horizontal .sidebar-header {
    display: none;
  }

  /* Ligne 1 : filtres — centrés */
  .page-root--horizontal .sidebar-nav {
    flex-direction: row;
    padding: 0 12px;
    gap: 2px;
    overflow-x: auto;
    overflow-y: visible;
    border-bottom: 1px solid var(--color-border);
    justify-content: center;
  }
  .page-root--horizontal .nav-item {
    flex-direction: row;
    min-height: 34px;
    width: auto;
    padding: 5px 12px;
    gap: 6px;
    border-left: none;
    border-bottom: none;
    border-radius: var(--radius-sm);
    white-space: nowrap;
  }
  .page-root--horizontal .nav-item--active {
    border-left-color: transparent;
  }
  .page-root--horizontal .nav-item-indicator {
    display: none;
  }
  .page-root--horizontal .nav-item-text {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 6px;
  }
  .page-root--horizontal .nav-item-desc {
    display: none;
  }

  /* Ligne 2 : auto-scroll + actions — alignés à droite */
  .page-root--horizontal .sidebar-footer {
    flex-direction: row;
    align-items: center;
    justify-content: flex-end;
    padding: 4px 12px;
    gap: 8px;
    border-top: none;
  }
  .page-root--horizontal .autoscroll-toggle {
    width: fit-content;
    padding: 4px 10px;
    min-height: 28px;
  }
  .page-root--horizontal .footer-actions {
    flex-direction: row;
    gap: 6px;
  }
  .page-root--horizontal .footer-btn {
    flex: none;
    padding: 4px 10px;
    font-size: var(--fs-xs);
  }

  .page-root--horizontal .content-panel {
    flex: 1 1 0;
    min-height: 0;
    min-width: 0;
    overflow-y: auto;
  }
</style>
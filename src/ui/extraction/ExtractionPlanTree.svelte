<!--
  ExtractionPlanTree — fichiers → pistes (aperçu du plan puis suivi en direct).
  Clavier : ↑/↓ naviguer, ←/→ replier/déplier un fichier, Espace cocher,
  Entrée sur un fichier = (dé)cocher toutes ses pistes.
  Clic droit / Maj+F10 sur un fichier : menu du fichier (cocher, replier, afficher dans l'Explorateur).
-->
<script lang="ts">
  import Loader from "#components/Loader.svelte";
  import { Badge, Button, Menu, MenuItem, MenuSeparator } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";
  import { revealPath } from "#lib/revealPath";
  import { ChevronRight, ChevronDown, CircleCheck, CircleAlert, CircleSlash, PauseCircle, Image as ImageIcon } from "@lucide/svelte";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import { trackId, type PlanFile, type PlanTrack } from "#lib/stores/extraction/extraction.types";
  import { fileName, trackBadges } from "#lib/stores/extraction/extractionModel";


  let { plan, locked = false }: { plan: PlanFile[]; locked?: boolean } = $props();

  let collapsed = $state<Set<string>>(new Set());
  let root = $state<HTMLElement | null>(null);

  // ── Menu d'un fichier (clic droit, Maj+F10 / touche Menu) ──
  let ctx = $state<{ x: number; y: number; path: string } | null>(null);
  function openCtx(e: MouseEvent, path: string) {
    e.preventDefault();
    ctx = { ...menuPoint(e), path };
  }
  /** Exécute PUIS ferme. */
  function act(fn: (path: string) => void) {
    if (!ctx) return;
    const path = ctx.path;
    try { fn(path); } finally { ctx = null; }
  }
  const ctxFile = $derived(ctx ? (plan.find((f) => f.path === ctx?.path) ?? null) : null);

  function toggleCollapse(path: string) {
    const s = new Set(collapsed);
    s.has(path) ? s.delete(path) : s.add(path);
    collapsed = s;
  }

  function fileCount(f: PlanFile) {
    const ok = f.tracks.filter((t) => t.extractable && t.collision !== "exists_skip");
    const sel = ok.filter((t) => extraction.isSelected(f.path, t)).length;
    return { sel, total: ok.length };
  }

  function collisionLabel(t: PlanTrack): string | null {
    if (t.collision === "exists_skip") return "Existe déjà — ignoré";
    if (t.collision === "exists_overwrite") return "Existe déjà — sera écrasé";
    if (t.collision === "renamed") return "Renommé pour éviter un doublon";
    return null;
  }

  function moveFocus(from: HTMLElement, dir: 1 | -1) {
    const items = Array.from(root?.querySelectorAll<HTMLElement>("[data-nav]") ?? []);
    const i = items.indexOf(from);
    items[Math.min(items.length - 1, Math.max(0, i + dir))]?.focus();
  }

  function onKey(e: KeyboardEvent, kind: "file" | "track", f: PlanFile, t?: PlanTrack) {
    const el = e.currentTarget as HTMLElement;
    if (e.key === "ArrowDown") { e.preventDefault(); moveFocus(el, 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); moveFocus(el, -1); }
    else if (kind === "file" && e.key === "ArrowRight" && collapsed.has(f.path)) { e.preventDefault(); toggleCollapse(f.path); }
    else if (kind === "file" && e.key === "ArrowLeft" && !collapsed.has(f.path)) { e.preventDefault(); toggleCollapse(f.path); }
    else if (kind === "track" && (e.key === " " || e.key === "Enter") && t) { e.preventDefault(); extraction.toggleTrack(f.path, t); }
    else if (kind === "file" && e.key === "Enter") {
      e.preventDefault();
      const { sel, total } = fileCount(f);
      extraction.setFileAll(f.path, sel < total);
    }
  }
</script>

{#if ctx && ctxFile}
  {@const c = fileCount(ctxFile)}
  {@const isOpen = !collapsed.has(ctxFile.path)}
  <Menu x={ctx.x} y={ctx.y} label={fileName(ctxFile.path)} class="ctx-menu" onclose={() => (ctx = null)}>
    <div class="ctx-filename"><span class="truncate" title={ctxFile.path}>{fileName(ctxFile.path)}</span></div>
    <div class="ctx-detect-info">{c.sel} sur {c.total} {c.total > 1 ? "pistes" : "piste"} à extraire</div>
    <MenuSeparator />
    <MenuItem disabled={locked || c.total === 0 || c.sel === c.total} onclick={() => act((p) => extraction.setFileAll(p, true))}>Cocher toutes ses pistes</MenuItem>
    <MenuItem disabled={locked || c.sel === 0} onclick={() => act((p) => extraction.setFileAll(p, false))}>Décocher toutes ses pistes</MenuItem>
    <MenuSeparator />
    <MenuItem onclick={() => act(toggleCollapse)}>{isOpen ? "Replier" : "Déplier"}</MenuItem>
    <MenuItem onclick={() => act(() => (collapsed = new Set(plan.map((x) => x.path))))}>Replier tous les fichiers</MenuItem>
    <MenuItem disabled={collapsed.size === 0} onclick={() => act(() => (collapsed = new Set()))}>Déplier tous les fichiers</MenuItem>
    <MenuSeparator />
    <MenuItem onclick={() => act((p) => void revealPath(p))}>Afficher dans l'Explorateur</MenuItem>
  </Menu>
{/if}

<div class="tree" role="tree" aria-label="Pistes de sous-titres à extraire" bind:this={root}>
  {#each plan as f (f.path)}
    {@const c = fileCount(f)}
    {@const open = !collapsed.has(f.path)}
    <div role="treeitem" aria-expanded={open} aria-selected="false" class="file">
      <div class="file-head" role="presentation" oncontextmenu={(e) => openCtx(e, f.path)}>
        <Button variant="ghost" size="sm" class="chev" tabindex={-1} aria-hidden="true" onclick={() => toggleCollapse(f.path)}>
          {#if open}<ChevronDown class="ico-sm" />{:else}<ChevronRight class="ico-sm" />{/if}
        </Button>
        <Button variant="ghost" size="sm" class="file-name" data-nav title={f.path}
          onkeydown={(e) => onKey(e, "file", f)} onclick={() => toggleCollapse(f.path)}>
          <span class="file-t">{fileName(f.path)}</span>
        </Button>
        <span class="file-count" aria-label="{c.sel} sur {c.total} pistes sélectionnées">{c.sel}/{c.total}</span>
        {#if !locked && c.total > 0}
          <Button variant="ghost" size="sm" onclick={() => extraction.setFileAll(f.path, c.sel < c.total)}>
            {c.sel < c.total ? "Tout" : "Aucune"}
          </Button>
        {/if}
      </div>

      {#if open}
        <div role="group" class="tracks">
          {#if f.error}
            <div class="note note--err"><CircleAlert class="ico-sm" aria-hidden="true" /> {f.error}</div>
          {:else if f.tracks.length === 0}
            <div class="note"><CircleSlash class="ico-sm" aria-hidden="true" /> Aucun sous-titre intégré</div>
          {/if}

          {#each f.tracks as t (t.key)}
            {@const id = trackId(f.path, t.key)}
            {@const st = extraction.statuses[id]}
            {@const sel = extraction.isSelected(f.path, t)}
            {@const disabledRow = !t.extractable || t.collision === "exists_skip"}
            {@const cl = collisionLabel(t)}
            <div role="treeitem" aria-selected={sel} aria-disabled={disabledRow || locked}
              class="track" class:track--off={disabledRow}>
              <Button variant="ghost" class="track-btn" data-nav
                onkeydown={(e) => onKey(e, "track", f, t)}
                onclick={() => extraction.toggleTrack(f.path, t)}
                disabled={locked && !st}>
                <span class="box" class:box--on={sel} aria-hidden="true">{sel ? "✓" : ""}</span>
                <span class="track-main">
                  <span class="badges">
                    {#if t.is_image}<ImageIcon class="ico-sm" aria-label="Sous-titre image" />{/if}
                    {#each trackBadges(t) as b, i}
                      <Badge tone={i === 0 ? "on" : "default"}>{b}</Badge>
                    {/each}
                    {#if t.title}<span class="title" title={t.title}>« {t.title} »</span>{/if}
                  </span>
                  {#if t.note && (!t.extractable || t.action === "sup")}
                    <span class="sub sub--warn">{t.note}</span>
                  {:else if sel || st}
                    <span class="sub" title={t.out_path}>→ {fileName(t.out_path)}</span>
                  {/if}
                  {#if cl}<span class="sub sub--warn">{cl}</span>{/if}
                  {#if st === "error" && extraction.errors[id]}
                    <span class="sub sub--err">{extraction.errors[id]}</span>
                  {/if}
                </span>
                <span class="state" aria-live="off">
                  {#if st === "running" && extraction.paused}<PauseCircle class="ico st-warn" aria-hidden="true" /><span class="sr-only">En pause</span>
                  {:else if st === "running"}<Loader size={14} stroke={2} color="var(--color-accent)" speed={0.8} /><span class="sr-only">En cours</span>
                  {:else if st === "ok"}<CircleCheck class="ico st-ok" aria-hidden="true" /><span class="sr-only">Extrait</span>
                  {:else if st === "error"}<CircleAlert class="ico st-err" aria-hidden="true" /><span class="sr-only">Erreur</span>
                  {:else if st === "skipped"}<CircleSlash class="ico st-muted" aria-hidden="true" /><span class="sr-only">Ignoré</span>
                  {:else if st === "pending"}<span class="pending">en attente</span>
                  {/if}
                </span>
              </Button>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {/each}
</div>

<style>
  :global(.st-warn) { color: var(--color-warning); }
  .tree { display: flex; flex-direction: column; gap: var(--sp-3); }
  .file { border: 1px solid var(--color-border); border-radius: var(--r-card); overflow: hidden; }
  .file-head { display: flex; align-items: center; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); background: var(--sub-head-bg); }
  .file-head :global(.btn.chev) { width: var(--ctl-h-sm); padding: 0; color: var(--color-subtext); }
  .file-head :global(.btn.file-name) { flex: 1; min-width: 0; justify-content: flex-start; gap: var(--sp-3); font-size: var(--fs-xs); font-weight: 600; text-align: left; color: var(--color-text); overflow: hidden; }
  .file-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .file-count { flex: none; margin-left: var(--sp-3); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .file-head :global(.btn:not(.chev, .file-name)) { font-weight: 400; color: var(--color-subtext); }
  .file-head :global(.btn:not(.chev, .file-name):hover) { color: var(--color-text); }
  .tracks { display: flex; flex-direction: column; }
  .track { border-top: 1px solid var(--row-line); }
  .track--off .track-main, .track--off .box { opacity: 0.7; }
  /* Piste : une ligne-bouton pleine largeur ; survol = voile de ligne (tokens du tableau). */
  .track :global(.btn.track-btn) { width: 100%; align-items: flex-start; justify-content: flex-start; gap: var(--sp-4); min-height: 0; padding: var(--sp-4) var(--sp-5); border-radius: 0; font-weight: 400; text-align: left; color: var(--color-text); }
  .track :global(.btn.track-btn:hover:not(:disabled)) { background-color: var(--row-hover); }
  .track :global(.btn.track-btn:disabled) { opacity: 1; }
  .box { width: 16px; height: 16px; flex-shrink: 0; margin-top: 1px; border-radius: var(--radius-xs); display: grid; place-items: center; border: 1px solid var(--color-control-stroke); font-size: var(--fs-2xs); line-height: 1; color: var(--color-on-accent); }
  .box--on { background: var(--color-accent-fill); border-color: var(--color-accent-fill); }
  .track-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
  .badges { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); }
  .title { font-size: var(--fs-xs); color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 14ch; }
  .sub { font-size: var(--fs-xs); color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sub--warn { color: var(--color-warning); }
  .sub--err { color: var(--color-danger); white-space: normal; }
  .state { width: 20px; display: grid; place-items: center; flex-shrink: 0; }
  .pending { font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
  .state :global(.st-ok) { color: var(--color-success); }
  .state :global(.st-err) { color: var(--color-danger); }
  .state :global(.st-muted) { color: var(--color-subtext2); }
  .note { display: flex; align-items: center; gap: var(--sp-3); padding: var(--sp-4) var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); border-top: 1px solid var(--row-line); }
  .note--err { color: var(--color-danger); }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>

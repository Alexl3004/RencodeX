<!--
  ExtractionPlanTree — fichiers → pistes (aperçu du plan puis suivi en direct).
  Clavier : ↑/↓ naviguer, ←/→ replier/déplier un fichier, Espace cocher,
  Entrée sur un fichier = (dé)cocher toutes ses pistes.
-->
<script lang="ts">
  import { ChevronRight, ChevronDown, CircleCheck, CircleAlert, CircleSlash, PauseCircle, Image as ImageIcon } from "@lucide/svelte";
  import { extraction } from "$lib/stores/extraction/extraction.store.svelte";
  import { trackId, type PlanFile, type PlanTrack } from "$lib/stores/extraction/extraction.types";
  import { fileName, trackBadges } from "$lib/stores/extraction/extractionModel";
  import { ring2 } from "ldrs";

  ring2.register();

  let { plan, locked = false }: { plan: PlanFile[]; locked?: boolean } = $props();

  let collapsed = $state<Set<string>>(new Set());
  let root = $state<HTMLElement | null>(null);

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

<div class="tree" role="tree" aria-label="Pistes de sous-titres à extraire" bind:this={root}>
  {#each plan as f (f.path)}
    {@const c = fileCount(f)}
    {@const open = !collapsed.has(f.path)}
    <div role="treeitem" aria-expanded={open} aria-selected="false" class="file">
      <div class="file-head">
        <button type="button" class="chev" tabindex="-1" aria-hidden="true" onclick={() => toggleCollapse(f.path)}>
          {#if open}<ChevronDown class="w-3.5 h-3.5" />{:else}<ChevronRight class="w-3.5 h-3.5" />{/if}
        </button>
        <button type="button" class="file-name" data-nav title={f.path}
          onkeydown={(e) => onKey(e, "file", f)} onclick={() => toggleCollapse(f.path)}>
          {fileName(f.path)}
        </button>
        <span class="file-count" aria-label="{c.sel} sur {c.total} pistes sélectionnées">{c.sel}/{c.total}</span>
        {#if !locked && c.total > 0}
          <button type="button" class="mini" onclick={() => extraction.setFileAll(f.path, c.sel < c.total)}>
            {c.sel < c.total ? "Tout" : "Aucune"}
          </button>
        {/if}
      </div>

      {#if open}
        <div role="group" class="tracks">
          {#if f.error}
            <div class="note note--err"><CircleAlert class="w-3.5 h-3.5" /> {f.error}</div>
          {:else if f.tracks.length === 0}
            <div class="note"><CircleSlash class="w-3.5 h-3.5" /> Aucun sous-titre intégré</div>
          {/if}

          {#each f.tracks as t (t.key)}
            {@const id = trackId(f.path, t.key)}
            {@const st = extraction.statuses[id]}
            {@const sel = extraction.isSelected(f.path, t)}
            {@const disabledRow = !t.extractable || t.collision === "exists_skip"}
            {@const cl = collisionLabel(t)}
            <div role="treeitem" aria-selected={sel} aria-disabled={disabledRow || locked}
              class="track" class:track--off={disabledRow}>
              <button type="button" class="track-btn" data-nav
                onkeydown={(e) => onKey(e, "track", f, t)}
                onclick={() => extraction.toggleTrack(f.path, t)}
                disabled={locked && !st}>
                <span class="box" class:box--on={sel} aria-hidden="true">{sel ? "✓" : ""}</span>
                <span class="track-main">
                  <span class="badges">
                    {#if t.is_image}<ImageIcon class="w-3 h-3" aria-label="Sous-titre image" />{/if}
                    {#each trackBadges(t) as b, i}
                      <span class="badge" class:badge--lang={i === 0}>{b}</span>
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
                  {#if st === "running" && extraction.paused}<PauseCircle class="w-4 h-4 st-warn" /><span class="sr-only">En pause</span>
                  {:else if st === "running"}<l-ring-2 size="14" stroke="2" color="var(--color-accent)" speed="0.8"></l-ring-2><span class="sr-only">En cours</span>
                  {:else if st === "ok"}<CircleCheck class="w-4 h-4 st-ok" /><span class="sr-only">Extrait</span>
                  {:else if st === "error"}<CircleAlert class="w-4 h-4 st-err" /><span class="sr-only">Erreur</span>
                  {:else if st === "skipped"}<CircleSlash class="w-4 h-4 st-muted" /><span class="sr-only">Ignoré</span>
                  {:else if st === "pending"}<span class="pending">en attente</span>
                  {/if}
                </span>
              </button>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {/each}
</div>

<style>
  :global(.st-warn) { color: var(--color-warning); }
  .tree { display: flex; flex-direction: column; gap: 6px; }
  .file { border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); overflow: hidden; }
  .file-head { display: flex; align-items: center; gap: 4px; padding: 4px 6px; background: color-mix(in srgb, var(--color-panel) 60%, var(--color-surface)); }
  .chev { display: grid; place-items: center; color: var(--color-subtext); background: none; border: 0; padding: 2px; cursor: pointer; }
  .file-name {
    flex: 1; min-width: 0; text-align: left; background: none; border: 0; cursor: pointer;
    font-size: var(--fs-xs); font-weight: 600; color: var(--color-text);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 3px 4px; border-radius: 4px;
  }
  .file-count { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext); }
  .mini {
    font-size: var(--fs-xs); padding: 2px 8px; border-radius: var(--radius-sm); cursor: pointer;
    border: 1px solid var(--color-border); background: var(--color-surface); color: var(--color-subtext);
  }
  .mini:hover { color: var(--color-text); border-color: var(--color-subtext2); }
  .tracks { display: flex; flex-direction: column; }
  .track { border-top: 1px solid var(--color-border); }
  .track--off { opacity: 0.7; }
  .track-btn {
    width: 100%; display: flex; align-items: flex-start; gap: 8px; padding: 7px 10px; text-align: left;
    background: none; border: 0; cursor: pointer; color: var(--color-text);
  }
  .track-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--color-accent) 6%, transparent); }
  .track-btn:disabled { cursor: default; }
  .file-name:focus-visible, .track-btn:focus-visible, .mini:focus-visible {
    outline: 2px solid var(--color-accent); outline-offset: -2px;
  }
  .box {
    width: 15px; height: 15px; flex-shrink: 0; margin-top: 1px; border-radius: 4px; display: grid; place-items: center;
    border: 1px solid var(--color-subtext2); font-size: 11px; line-height: 1; color: var(--color-surface);
  }
  .box--on { background: var(--color-accent); border-color: var(--color-accent); }
  .track-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .badges { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
  .badge {
    font-family: var(--font-mono), monospace; font-size: 10.5px; padding: 1px 6px; border-radius: 4px;
    background: var(--color-panel); border: 1px solid var(--color-border); color: var(--color-subtext);
  }
  .badge--lang { color: var(--color-accent); border-color: color-mix(in srgb, var(--color-accent) 40%, var(--color-border)); font-weight: 700; }
  .title { font-size: var(--fs-xs); color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 14ch; }
  .sub { font-size: 11px; color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sub--warn { color: var(--color-warning); }
  .sub--err { color: var(--color-danger); white-space: normal; }
  .state { width: 20px; display: grid; place-items: center; flex-shrink: 0; }
  .pending { font-size: 10px; color: var(--color-subtext2); white-space: nowrap; }
  .state :global(.st-ok) { color: var(--color-success); }
  .state :global(.st-err) { color: var(--color-danger); }
  .state :global(.st-muted) { color: var(--color-subtext2); }
  .note { display: flex; align-items: center; gap: 6px; padding: 8px 10px; font-size: var(--fs-xs); color: var(--color-subtext); border-top: 1px solid var(--color-border); }
  .note--err { color: var(--color-danger); }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>

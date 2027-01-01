<!--
  ExtractionList — sous-titres à extraire : une série par groupe, une ligne par sous-titre, valable pour tous ses épisodes.
  « Voir les fichiers » règle un épisode à part. Pendant et après l'extraction, la même liste montre l'avancement : la colonne
  de droite a une largeur fixe, rien ne se déplace quand on coche.
  Clavier : Tab et ↑/↓ d'une case à l'autre, Espace cocher. Clic droit / Maj+F10 : menu d'un groupe ou d'un fichier.
-->
<script lang="ts">
  import WorkPoster from "#components/WorkPoster.svelte";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { Button, Menu, MenuItem, MenuSeparator } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";
  import { revealPath } from "#lib/revealPath";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import { isPickable, langPicks, pickState, refsOf, rowAside, rowNotes, trackRole, extractLang, type ExtractionList, type TrackRef } from "#lib/stores/extraction/extractionView";

  let { list, picked, locked = false }: {
    list: ExtractionList;
    /** Pistes cochées (`trackId`). */
    picked: ReadonlySet<string>;
    locked?: boolean;
  } = $props();

  /** Groupe dont les fichiers sont affichés, et fichier dont les pistes le sont. */
  let openGroup = $state<string | null>(null);
  let openFile = $state<string | null>(null);
  let root = $state<HTMLElement | null>(null);

  const byPath = $derived(new Map(filesStore.files.map((f) => [f.path, f])));
  const langs = $derived(langPicks(list.groups));
  const everything = $derived(list.groups.flatMap(refsOf));

  let ctx = $state<{ x: number; y: number; title: string; refs: TrackRef[]; path: string | null } | null>(null);
  function openCtx(e: MouseEvent, title: string, refs: TrackRef[], path: string | null) {
    e.preventDefault();
    ctx = { ...menuPoint(e), title, refs, path };
  }
  /** Exécute PUIS ferme. */
  function act(fn: () => void) {
    try { fn(); } finally { ctx = null; }
  }

  function onKey(e: KeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const boxes = Array.from(root?.querySelectorAll<HTMLInputElement>("input:not(:disabled)") ?? []);
    const i = boxes.indexOf(e.target as HTMLInputElement);
    if (i < 0) return;
    e.preventDefault();
    boxes[i + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
  }
</script>

{#snippet box(refs: TrackRef[], label: string)}
  {@const s = pickState(refs, picked)}
  <input type="checkbox" class="chk" aria-label={label} checked={s.all} indeterminate={s.some} disabled={locked || s.can === 0}
    onchange={() => extraction.setTracks(refs, !s.all)} />
{/snippet}

{#if ctx}
  {@const { refs, path } = ctx}
  {@const s = pickState(refs, picked)}
  <Menu x={ctx.x} y={ctx.y} label={ctx.title} class="ctx-menu" overModal onclose={() => (ctx = null)}>
    <div class="ctx-filename"><span class="truncate" title={path ?? ctx.title}>{ctx.title}</span></div>
    <div class="ctx-detect-info">{s.on} sur {s.can} à extraire</div>
    <MenuSeparator />
    <MenuItem disabled={locked || s.can === 0 || s.all} onclick={() => act(() => extraction.setTracks(refs, true))}>Tout cocher</MenuItem>
    <MenuItem disabled={locked || s.on === 0} onclick={() => act(() => extraction.setTracks(refs, false))}>Tout décocher</MenuItem>
    {#if path}
      <MenuSeparator />
      <MenuItem onclick={() => act(() => void revealPath(path))}>Afficher dans l'Explorateur</MenuItem>
    {/if}
  </Menu>
{/if}

<div class="xl" role="presentation" bind:this={root} onkeydown={onKey}>
  {#if langs.length > 0}
    <div class="langs" role="group" aria-label="Cocher par langue">
      <label>{@render box(everything, "Tout")}<span>Tout</span></label>
      {#each langs as l (l.lang)}
        <label>{@render box(l.refs, l.lang)}<span>{l.lang}</span></label>
      {/each}
    </div>
  {/if}

  {#each list.groups as g (g.key)}
    {@const many = g.files.length > 1}
    {@const open = many && openGroup === g.key}
    {@const only = many ? null : g.files[0].file.path}
    <section class="group" aria-label={g.title}>
      <div class="head" role="presentation" oncontextmenu={(e) => openCtx(e, g.title, refsOf(g), only)}>
        {@render box(refsOf(g), `Tous les sous-titres : ${g.title}`)}
        <WorkPoster title={g.title} files={g.files.flatMap((f) => byPath.get(f.file.path) ?? [])} size="head" />
        <span class="head-t">
          <span class="cut head-n" title={only ?? g.title}>{g.title}</span>
          <span class="cut sub">{g.detail}</span>
        </span>
        {#if many}
          <Button size="sm" variant="ghost" aria-expanded={open} onclick={() => { openGroup = open ? null : g.key; openFile = null; }}>{open ? "Masquer les fichiers" : "Voir les fichiers"}</Button>
        {/if}
      </div>

      {#if open}
        <ul class="files">
          {#each g.files as f (f.file.path)}
            {@const s = pickState(f.refs, picked)}
            {@const shown = openFile === f.file.path}
            <li>
              <div class="file" role="presentation" oncontextmenu={(e) => openCtx(e, f.file.filename, f.refs, f.file.path)}>
                {@render box(f.refs, f.file.filename)}
                <Button variant="bare" class="file-n" aria-expanded={shown} title="{f.file.path}&#10;Choisir ses sous-titres un par un" onclick={() => (openFile = shown ? null : f.file.path)}>{f.file.filename}</Button>
                <span class="sub">{s.on} sur {s.can}</span>
              </div>
              {#if shown}
                {#each f.refs as r (r.track.key)}
                  {@const role = trackRole(r.track)}
                  <label class={["own", !isPickable(r.track) && "own--off"]}>
                    {@render box([r], extractLang(r.track.language))}
                    <span class="cut">{extractLang(r.track.language)}{#if role}<span class="sub role">{role}</span>{/if}</span>
                  </label>
                {/each}
              {/if}
            </li>
          {/each}
        </ul>
      {/if}

      {#each g.rows as row (row.key)}
        {@const s = pickState(row.refs, picked)}
        {@const a = rowAside(row, g, picked, extraction.statuses, extraction.phase)}
        <label class={["row", s.on === 0 && "row--off", (locked || s.can === 0) && "row--locked"]} title={many ? undefined : row.refs[0].track.out_path || undefined}>
          {@render box(row.refs, [row.lang, row.role].filter(Boolean).join(", "))}
          <span class="txt">
            <span class="lang">{row.lang}</span>{#if row.role}<span class="sub role">{row.role}</span>{/if}
            {#each rowNotes(row, g, extraction.errors) as n (n.text)}<span class={["sub note", n.tone === "error" && "err"]}>{n.text}</span>{/each}
          </span>
          <span class={["aside", a.tone && `aside--${a.tone}`]}>{#if a.from}<span class="sub">{a.from}</span>{/if} {a.text}</span>
        </label>
      {/each}
    </section>
  {/each}

  {#each list.empty as e (e.path)}
    <p class={["none", e.error && "err"]} title={e.path}>{e.text}</p>
  {/each}
</div>

<style>
  .xl { display: flex; flex-direction: column; gap: var(--sp-5); min-width: 0; font-size: var(--fs-sm); line-height: 20px; }
  .chk { width: 16px; height: 16px; margin: 0; }
  .cut { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sub { font-size: var(--fs-xs); line-height: 17px; color: var(--color-subtext); }
  .role { margin-left: var(--sp-4); }
  .err { color: var(--color-danger); }

  .langs { display: flex; flex-wrap: wrap; gap: var(--sp-2) var(--sp-6); }
  .langs label { display: flex; align-items: center; gap: var(--sp-4); height: var(--ctl-h-sm); }

  .group { border: 1px solid var(--color-border); border-radius: var(--r-card); overflow: hidden; background: var(--color-layer-2); }
  .head { display: grid; grid-template-columns: 16px auto minmax(0, 1fr) auto; column-gap: var(--sp-5); align-items: center; padding: var(--sp-4) var(--sp-4) var(--sp-4) var(--sp-6); border-bottom: 1px solid var(--color-border); }
  .head :global(.btn) { font-weight: 400; }
  .head-n { font-weight: 600; color: var(--color-text); }

  .files { list-style: none; margin: 0; padding: var(--sp-2) 0; background: var(--color-layer-1); border-bottom: 1px solid var(--color-border); }
  .file { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; column-gap: var(--sp-5); align-items: center; height: 28px; padding: 0 var(--sp-6) 0 calc(var(--sp-6) + 16px + var(--sp-5)); }
  .file:hover, .own:not(.own--off):hover { background: var(--row-hover); }
  .file :global(.file-n) { display: block; min-width: 0; padding: 0; border: 0; background: transparent; color: var(--color-text); font: inherit; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .file :global(.file-n:hover) { text-decoration: underline; }
  .file :global(.file-n:focus-visible) { outline: none; box-shadow: var(--sh-row-ring); }
  .own { display: grid; grid-template-columns: 16px minmax(0, 1fr); column-gap: var(--sp-4); align-items: center; height: 26px; padding: 0 var(--sp-6) 0 calc(var(--sp-6) + 32px + var(--sp-5) * 2); }
  .own--off { color: var(--color-subtext); }

  /* Colonne de droite fixe : le texte y change (format, « Sauf E05 », « 4 sur 12 ») sans déplacer la ligne. */
  .row { display: grid; grid-template-columns: 16px minmax(0, 1fr) 112px; column-gap: var(--sp-5); align-items: start; padding: var(--sp-4) var(--sp-6); border-bottom: 1px solid var(--row-line); }
  .row:last-child { border-bottom: 0; }
  .row:not(.row--locked):hover { background: var(--row-hover); }
  .row > .chk { margin-top: 2px; }
  .txt { min-width: 0; overflow-wrap: anywhere; }
  .lang { font-weight: 600; color: var(--color-text); }
  .note { display: block; }
  .note.err { color: var(--color-danger); }
  .aside { text-align: right; white-space: nowrap; color: var(--color-text); font-variant-numeric: tabular-nums; }
  .aside--muted { color: var(--color-subtext); }
  .aside--ok { color: var(--color-success); }
  .aside--error { color: var(--color-danger); }
  .row--off .lang { font-weight: 400; color: var(--color-subtext); }

  .none { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); overflow-wrap: anywhere; }
  .none.err { color: var(--color-danger); }
</style>

<!--
  SubtitleFileLines — dans la liste TrackLines, après les sous-titres de la vidéo : ceux qui viennent d'un FICHIER. Même lecture que les
  autres pistes (case, langue, rôles, format, étoile, drapeau), un clic ouvre les réglages sous la ligne.
  · `added` : ajoutés à la main (recherche en ligne, « Ajouter… », calage) ; pas de case, « Retirer » est dans les réglages ;
  · `side` : trouvés à côté de la vidéo, décochés tant que l'utilisateur ne les ajoute pas.
  Plusieurs vidéos (`files` > 1) : une ligne vaut pour toutes, chacune reçoit son propre fichier.
  Lignes et textes : `subtitleFilesModel.ts` ; écritures : `sideActions.ts`.
-->
<script lang="ts">
  import { Button, Field, Select } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import { formatOffsetLabel } from "#lib/inspector/externalSubsModel";
  import { langCode, langOptions } from "#lib/inspector/pisteCardModel";
  import { UNKNOWN_LANG, type SubFileRow } from "#lib/inspector/subtitleFilesModel";
  import { roleLabel } from "#lib/inspector/trackLinesModel";
  import { revealPath } from "#lib/revealPath";
  import { syncView } from "#lib/stores/app/syncView.svelte";
  import { LANG_ORDER, langName } from "#lib/stores/naming";
  import { patchSubs, setSubsAdded } from "#lib/subtitles/sideActions";
  import ExternalSubMenu from "./ExternalSubMenu.svelte";
  import TrackFlagToggle from "./TrackFlagToggle.svelte";

  let { added = [], side, files, editable, opened, onOpen }: {
    added?: readonly SubFileRow[];
    side: readonly SubFileRow[];
    files: number;
    editable: boolean;
    /** Ligne dont les réglages sont ouverts (`key`). */
    opened: string | null;
    onOpen: (key: string | null) => void;
  } = $props();

  const uid = $props.id();
  const many = $derived(files > 1);
  const left = $derived(side.filter((r) => !r.added));

  function add(rows: readonly SubFileRow[], on: boolean) {
    setSubsAdded(rows, on);
    // Sans langue, le sous-titre serait anonyme dans le lecteur : la demander tout de suite.
    const ask = on ? rows.find((r) => r.lang === UNKNOWN_LANG) : undefined;
    if (ask) onOpen(ask.key);
  }
  const sync = (r: SubFileRow) => syncView.open({ kind: "external", path: r.items[0].video, externalPath: r.items[0].track.path });

  // ── Titre : appliqué à la validation, comme celui des autres pistes ──
  let draft = $state<{ key: string; text: string } | null>(null);
  function commitTitle(r: SubFileRow) {
    const d = draft;
    draft = null;
    if (d?.key === r.key && d.text.trim() !== r.title) patchSubs(r, { title: d.text.trim() });
  }

  let ctx = $state<{ x: number; y: number; row: SubFileRow } | null>(null);

  function onKey(e: KeyboardEvent, r: SubFileRow) {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen(opened === r.key ? null : r.key);
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const el = e.currentTarget as HTMLElement;
      const rows = [...(el.closest("[role=grid]")?.querySelectorAll<HTMLElement>("[data-row], [data-sub-row]") ?? [])];
      rows[rows.indexOf(el) + (e.key === "ArrowUp" ? -1 : 1)]?.focus();
    }
  }
</script>

{#snippet line(r: SubFileRow)}
  {@const off = r.side && !r.added && !r.partly}
  <div role="row" tabindex="0" data-sub-row={r.key} aria-label={`${r.langLabel}, ${r.side ? "sous-titre trouvé à côté de la vidéo" : "sous-titre ajouté"}`}
    aria-selected={opened === r.key} aria-expanded={opened === r.key}
    class={["row", off && "row--off", opened === r.key && "row--open"]}
    onclick={() => onOpen(opened === r.key ? null : r.key)} onkeydown={(e) => onKey(e, r)}
    oncontextmenu={(e) => { if (many) return; e.preventDefault(); ctx = { ...menuPoint(e), row: r }; }}
  >
    <span role="gridcell" class="c-keep">
      {#if r.side}
        <input type="checkbox" class="chk" checked={r.added} indeterminate={r.partly} disabled={!editable} aria-label={`Ajouter ${r.langLabel} (${r.items[0].name})`}
          title={r.added ? "Ajouté au fichier final : décocher pour le retirer" : many ? "Cocher pour ajouter à chaque vidéo son propre fichier" : "Cocher pour l'ajouter au fichier final"}
          onclick={(e) => e.stopPropagation()} onchange={(e) => add([r], e.currentTarget.checked)} />
      {/if}
    </span>
    <span role="gridcell" class="c-name">
      <span class="l1">
        <span class="lang">{r.langLabel}</span>
        {#if r.isDefault && !off}<span class="role role--main">Par défaut</span>{/if}
        {#if r.isForced}<span class="role">{roleLabel("subtitle", "forced")}</span>{/if}
        {#if r.sdh}<span class="role">{roleLabel("subtitle", "sdh")}</span>{/if}
        {#if r.added && !many}<span class="role">Ajouté</span>{/if}
      </span>
      {#each r.notes as n (n.text)}<span class={["note", n.warn && "note--warn"]} title={n.warn ? undefined : r.items.map((i) => i.track.path).slice(0, 12).join("\n")}>{n.text}</span>{/each}
    </span>
    <span role="gridcell" class="c-fmt">{r.format}</span>
    <span role="gridcell" class="c-flags">
      <TrackFlagToggle flag="default" on={r.isDefault} partly={r.defaultPartly} excluded={off} {editable} onToggle={(v) => patchSubs(r, { default: v })} />
      <TrackFlagToggle flag="forced" on={r.isForced} partly={r.forcedPartly} excluded={off} {editable} onToggle={(v) => patchSubs(r, { forced: v })} />
    </span>
  </div>
  {#if opened === r.key}
    {@const item = r.items[0]}
    <section class="props" aria-label={`Réglages du sous-titre ${item.name}`}>
      {#if editable}
        <div class="prow">
          <label class="fl" for="{uid}-lang">Langue</label>
          <div class="pval">
            <Select id="{uid}-lang" class="w-full" invalid={r.lang === UNKNOWN_LANG && (r.added || r.partly)} value={r.lang === "" || r.lang === UNKNOWN_LANG ? "" : langCode(r.lang)}
              placeholder={r.lang === "" ? "Différente selon les fichiers" : "Choisir…"} onchange={(v) => patchSubs(r, { language: v })}
              options={langOptions(LANG_ORDER, r.lang || LANG_ORDER[0]).filter((c) => c !== UNKNOWN_LANG).map((code) => ({ value: code, label: `${langName(code)} (${code})` }))} />
          </div>
        </div>
        <div class="prow">
          <label class="fl" for="{uid}-title">Titre</label>
          <div class="pval">
            <Field id="{uid}-title" class="pfield" placeholder={r.titleDiffers ? "Différent selon les fichiers" : r.autoTitle || "Titre automatique"} value={draft?.key === r.key ? draft.text : r.title}
              oninput={(e) => (draft = { key: r.key, text: e.currentTarget.value })} onblur={() => commitTitle(r)}
              onkeydown={(e) => { if (e.key === "Enter") commitTitle(r); else if (e.key === "Escape") draft = null; }} />
          </div>
        </div>
      {/if}
      {#if many}
        <p class="ptext ptext--sub">Appliqué aux {r.items.length} fichiers. Le calage se fait fichier par fichier.</p>
      {:else}
        <div class="prow">
          <span class="fl">Décalage</span>
          <span class="ptext">{formatOffsetLabel(item.track.offset_ms) ?? "Aucun"}</span>
          <span class="pacts">
          {#if editable}<Button size="sm" variant="secondary" disabled={!r.added} title={r.added ? "Voir le sous-titre avec la vidéo et régler son décalage" : "Cochez d'abord ce sous-titre"} onclick={() => sync(r)}>Caler…</Button>{/if}
          <Button size="sm" variant="ghost" onclick={() => void revealPath(item.track.path)}>Ouvrir le dossier</Button>
          {#if editable && !r.side}<Button size="sm" variant="ghost" title="Retirer ce sous-titre du fichier final (le fichier reste sur le disque)" onclick={() => add([r], false)}>Retirer</Button>{/if}
          </span>
        </div>
      {/if}
    </section>
  {/if}
{/snippet}

{#each added as r (r.key)}{@render line(r)}{/each}
{#if side.length > 0}
  <div class="next" role="presentation">
    <span class="next-t">Trouvés à côté {many ? "des vidéos" : "de la vidéo"}</span>
    {#if editable && left.length > 1}<Button size="sm" variant="ghost" onclick={() => add(left, true)}>Tout ajouter</Button>{/if}
  </div>
  {#each side as r (r.key)}{@render line(r)}{/each}
{/if}

{#if ctx}
  {@const r = ctx.row}
  {@const item = r.items[0]}
  <ExternalSubMenu x={ctx.x} y={ctx.y} path={item.track.path} name={item.name} info={[r.format, r.langLabel, formatOffsetLabel(item.track.offset_ms)].filter(Boolean).join(" · ")}
    onSync={editable && item.added ? () => sync(r) : undefined} onRemove={editable && item.added ? () => add([r], false) : undefined} onclose={() => (ctx = null)} />
{/if}

<style>
  /* Même grille que TrackLines (case, nom, format, étoile et drapeau). */
  .row { display: grid; grid-template-columns: var(--sp-6) minmax(0, 1fr) auto auto; column-gap: var(--sp-5); align-items: start; padding: var(--sp-4) var(--sp-6); border-bottom: 1px solid var(--row-line); outline: none; line-height: 20px; }
  .row:hover { background: var(--row-hover); }
  .row--open, .row--open:hover { background: var(--row-selected); border-bottom-color: transparent; }
  .row:focus-visible { box-shadow: var(--sh-row-ring); }
  .c-keep { display: flex; align-items: center; height: 20px; }
  .chk { width: 16px; height: 16px; margin: 0; accent-color: var(--color-accent-fill); }
  .c-name { display: flex; flex-direction: column; min-width: 0; }
  .l1 { display: flex; align-items: center; flex-wrap: wrap; column-gap: var(--sp-4); min-width: 0; }
  .lang { min-width: 0; font-weight: 600; color: var(--color-text); }
  .role { font-size: var(--fs-xs); color: var(--color-subtext); }
  .role--main { color: var(--color-text); }
  .note { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); line-height: 16px; color: var(--color-subtext); }
  .note--warn { white-space: normal; color: var(--color-warning); }
  .c-fmt { text-align: right; color: var(--color-text); white-space: nowrap; }
  .row--off .lang { font-weight: 400; color: var(--color-subtext); }
  .row--off .c-fmt { color: var(--color-subtext); }
  .c-flags { display: grid; grid-template-columns: repeat(2, var(--sp-6)); column-gap: var(--sp-4); align-items: center; justify-items: center; height: 20px; }

  .next { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); min-height: var(--ctl-h-sm); padding: var(--sp-5) var(--sp-4) var(--sp-2) var(--sp-6); font-size: var(--fs-xs); }
  .next-t { font-weight: 600; color: var(--color-text); }
  .next :global(.btn) { font-weight: 400; }

  .props { display: flex; flex-direction: column; gap: var(--sp-4); padding: var(--sp-2) var(--sp-6) var(--sp-6) calc(var(--sp-6) * 2 + var(--sp-5)); background: var(--row-selected); border-bottom: 1px solid var(--color-border); }
  .prow { display: flex; align-items: center; min-width: 0; }
  .fl { flex: 0 0 6rem; padding-right: var(--sp-4); font-size: var(--fs-xs); color: var(--color-text); }
  .pval { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; }
  .props :global(.pfield) { font-size: var(--fs-xs); }
  .ptext { margin: 0; font-size: var(--fs-xs); color: var(--color-text); font-variant-numeric: tabular-nums; }
  .ptext--sub { color: var(--color-subtext); }
  .pacts { display: flex; flex-wrap: wrap; gap: var(--sp-2); padding-left: var(--sp-5); }
  .pacts :global(.btn-ghost) { font-weight: 400; }
</style>

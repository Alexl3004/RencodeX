<!--
  Récapitulatif avant encodage : une seule fenêtre au lancement d'un lot.
    · en-tête : nombre de fichiers, taille source, taille et durée estimées, réglages qui s'appliqueront ;
    · contrôles avant encodage (espace disque, collisions de noms, HDR → H.264) : informatifs, ne bloquent rien ;
    · un tableau fichier par fichier : ce qui sera fait, où va la sortie, le rangement en bibliothèque (décochable si
      le réglage est « valider avant le lot ») et le SORT DE LA SOURCE une fois la sortie vérifiée OK.
  Le sort de la source choisi ici remplace, pour CE lot seulement, le réglage global (Encodage › Vérification).
  Il n'agit que si la vérification du fichier est OK : en choisir un active la vérification de ce fichier.
  « Annuler le lot » ne lance rien. Ce composant ne calcule rien : il rend l'état du store `startRecapUi`.
-->
<script lang="ts">
  import { Button, FolderLink, Modal, Segmented } from "#components/base";
  import { startRecapUi } from "#lib/stores/encoding/startRecapUi.svelte";
  import { allSame, chosenAction, describeTracks, forcesVerification, isInert, lacksAudio, plural, sourceCounts, totalSourceMb, tracksAtRisk } from "#lib/stores/encoding/startRecap";
  import { moveDirLabel } from "#lib/stores/encoding/sourceAction";
  import { formatSize } from "#lib/utils";
  import type { SourceAction } from "#lib/stores/types";
  import { ClipboardList, CircleAlert, TriangleAlert, Info, ChevronUp, ChevronDown } from "@lucide/svelte";

  const recap = $derived(startRecapUi.current);
  const allRows = $derived(recap?.rows ?? []);

  // Cases « ranger » cochées, choix de source, ordre de la file et fichiers retirés : initialisés à l'ouverture
  // (une ouverture = un nouvel état).
  let libChecked = $state<Set<string>>(new Set());
  let choices = $state<Map<string, SourceAction>>(new Map());
  let order = $state<string[]>([]);
  let excluded = $state<Set<string>>(new Set());
  let seeded: unknown = null;
  $effect.pre(() => {
    if (recap && seeded !== recap) {
      seeded = recap;
      libChecked = new Set(recap.rows.filter((r) => r.library?.selectable && r.libraryEditable && r.library.checked).map((r) => r.key));
      choices = new Map();
      order = recap.rows.map((r) => r.key);
      excluded = new Set();
    }
  });

  /** Toutes les lignes dans l'ordre de la file (retirées comprises), puis celles qui partiront vraiment. */
  const listed = $derived.by(() => {
    const byKey = new Map(allRows.map((r) => [r.key, r] as const));
    return order.flatMap((k) => byKey.get(k) ?? []);
  });
  const rows = $derived(listed.filter((r) => !excluded.has(r.key)));
  const lackAudio = $derived(rows.filter((r) => lacksAudio(r.tracks)).length);
  const atRisk = $derived(rows.filter((r) => tracksAtRisk(r, choices)).length);
  const presetGaps = $derived(rows.filter((r) => r.preset?.mismatch).length);

  function toggleIncluded(key: string) {
    const next = new Set(excluded);
    next.has(key) ? next.delete(key) : next.add(key);
    excluded = next;
  }
  function move(key: string, delta: -1 | 1) {
    const i = order.indexOf(key), j = i + delta;
    if (i < 0 || j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    order = next;
  }

  const counts = $derived(sourceCounts(rows, choices));
  const libEditable = $derived(rows.filter((r) => r.library?.selectable && r.libraryEditable));
  const libOn = $derived(rows.filter((r) => r.library && r.library.state === "ready" && (!r.libraryEditable || libChecked.has(r.key))).length);

  function toggleLib(key: string) {
    const next = new Set(libChecked);
    next.has(key) ? next.delete(key) : next.add(key);
    libChecked = next;
  }
  function setLibAll(on: boolean) { libChecked = on ? new Set(libEditable.map((r) => r.key)) : new Set(); }
  function setSource(key: string, a: SourceAction) { const next = new Map(choices); next.set(key, a); choices = next; }
  function setSourceAll(a: SourceAction) { choices = allSame(allRows, a); }
  /** Valeur du sélecteur « tous » : l'action commune si tous les fichiers l'ont, sinon vide. */
  const bulkValue = $derived.by(() => {
    if (rows.length === 0) return "";
    const first = chosenAction(rows[0], choices);
    return rows.every((r) => chosenAction(r, choices) === first) ? first : "";
  });

  const SOURCE_OPTIONS: readonly { id: SourceAction; label: string }[] = [
    { id: "keep", label: "Conserver" },
    { id: "move", label: "Déplacer" },
    { id: "trash", label: "Corbeille" },
  ];

  const startLabel = $derived.by(() => {
    const bits: string[] = [];
    if (excluded.size > 0) bits.push(`${rows.length} ${plural(rows.length, "fichier")}`);
    if (libOn > 0) bits.push(`${libOn} ${plural(libOn, "rangé")}`);
    const gone = counts.move + counts.trash - counts.inert;
    if (gone > 0) bits.push(`${gone} ${plural(gone, "source traitée", "sources traitées")}`);
    return bits.length ? `Lancer l'encodage · ${bits.join(" · ")}` : "Lancer l'encodage";
  });

  function confirm() {
    if (rows.length === 0) return;
    recap?.settle({ libraryKept: new Set(libChecked), sources: new Map(choices), order: [...order], excluded: new Set(excluded) });
  }
  function cancel() { recap?.settle(null); }

  const W = 780, H = 600, MARGIN = 8;
  const winW = Math.max(300, Math.min(W, window.innerWidth - 2 * MARGIN));
  const winH = Math.max(280, Math.min(H, window.innerHeight - 2 * MARGIN));
</script>

{#if recap}
<Modal
  title="Récapitulatif avant encodage"
  subtitle={excluded.size > 0 ? `${rows.length}/${allRows.length} fichiers` : `${rows.length} ${plural(rows.length, "fichier")}`}
  icon={ClipboardList}
  tone={recap.preflight?.level === "error" ? "danger" : recap.preflight?.level === "warn" ? "warn" : "default"}
  width={winW}
  height={winH}
  resizable={{ minWidth: Math.min(460, winW), minHeight: Math.min(320, winH) }}
  dismissible={false}
  closeOnBackdrop={false}
  flush
  dim
  onclose={cancel}
>
  <div class="sr">
    <div class="tiles">
      <div class="tile"><span class="tile-k">Fichiers</span><span class="tile-v">{rows.length}</span></div>
      <div class="tile"><span class="tile-k">Taille source</span><span class="tile-v">{totalSourceMb(rows) > 0 ? formatSize(totalSourceMb(rows)) : "—"}</span></div>
      <div class="tile" title={recap.estimate?.sizeTitle}>
        <span class="tile-k">Sortie estimée</span><span class="tile-v">{recap.estimate?.sizeLabel ?? "—"}</span>
      </div>
      <div class="tile" title={recap.estimate?.timeTitle}>
        <span class="tile-k">Durée estimée</span><span class="tile-v">{recap.estimate?.timeLabel ?? "—"}</span>
      </div>
    </div>

    {#if excluded.size > 0 && recap.estimate}
      <p class="bulk-help">Estimation calculée pour le lot complet ({allRows.length} fichiers), avant les {excluded.size} {plural(excluded.size, "retrait")}.</p>
    {/if}

    <ul class="chips" aria-label="Réglages du lot">
      {#each recap.options as o (o.id)}
        <li class="chip" class:chip--warn={o.tone === "warn"}><span class="chip-k">{o.label}</span><span class="chip-v">{o.value}</span></li>
      {/each}
    </ul>

    {#if lackAudio > 0 || atRisk > 0 || presetGaps > 0}
      <ul class="pf" aria-label="Points d'attention du lot">
        {#if lackAudio > 0}
          <li class="pf-item pf-item--error"><span class="pf-ico" aria-hidden="true"><CircleAlert class="w-3.5 h-3.5" /></span>
            <div class="pf-body"><span class="pf-head">{lackAudio} {plural(lackAudio, "fichier")} sans aucune piste audio en sortie</span>
              <span class="pf-line">Vérifiez les langues cochées ou le panneau « Pistes » de chaque fichier.</span></div></li>
        {/if}
        {#if atRisk > 0}
          <li class="pf-item pf-item--warn"><span class="pf-ico" aria-hidden="true"><TriangleAlert class="w-3.5 h-3.5" /></span>
            <div class="pf-body"><span class="pf-head">{atRisk} {plural(atRisk, "fichier")} : pistes retirées et source traitée si la vérification est OK</span>
              <span class="pf-line">Les pistes retirées ne seront plus récupérables une fois la source déplacée ou supprimée.</span></div></li>
        {/if}
        {#if presetGaps > 0}
          <li class="pf-item pf-item--warn"><span class="pf-ico" aria-hidden="true"><TriangleAlert class="w-3.5 h-3.5" /></span>
            <div class="pf-body"><span class="pf-head">{presetGaps} {plural(presetGaps, "fichier")} sans le préréglage que les règles automatiques donneraient</span>
              <span class="pf-line">Préréglage choisi à la main ou absent : voir la ligne « Préréglage » de chaque fichier.</span></div></li>
        {/if}
      </ul>
    {/if}

    {#if recap.preflight && recap.preflight.items.length > 0}
      <ul class="pf" aria-label="Contrôles avant encodage">
        {#each recap.preflight.items as item (item.id)}
          <li class="pf-item pf-item--{item.severity}">
            <span class="pf-ico" aria-hidden="true">
              {#if item.severity === "error"}<CircleAlert class="w-3.5 h-3.5" />
              {:else if item.severity === "warn"}<TriangleAlert class="w-3.5 h-3.5" />
              {:else}<Info class="w-3.5 h-3.5" />{/if}
            </span>
            <div class="pf-body">
              <span class="pf-head">{item.title}</span>
              {#each item.lines as line}<span class="pf-line" title={line}>{line}</span>{/each}
              {#if item.more > 0}<span class="pf-line pf-line--more">… et {item.more} {plural(item.more, "autre")}</span>{/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}

    <section class="bulk">
      <div class="bulk-row">
        <span class="bulk-k">Sort des sources, si la vérification est OK</span>
        <Segmented compact label="Sort de toutes les sources" options={SOURCE_OPTIONS} value={bulkValue as SourceAction} onchange={setSourceAll} />
      </div>
      <p class="bulk-help">Ce choix remplace le réglage global pour ce lot seulement. Une source n'est jamais touchée tant que la sortie n'a pas été vérifiée OK{counts.forcedVerify > 0 ? ` — la vérification est activée pour ${counts.forcedVerify} ${plural(counts.forcedVerify, "fichier")}` : ""}.</p>
      {#if counts.inert > 0}
        <p class="bulk-help bulk-help--warn">{counts.inert} {plural(counts.inert, "fichier", "fichiers")} : le réglage global prévoit d'agir sur la source mais la vérification est désactivée — rien ne sera fait. Choisissez une action ci-dessous pour activer la vérification.</p>
      {/if}
    </section>

    {#if libEditable.length > 1}
      <label class="all">
        <input type="checkbox" checked={libChecked.size === libEditable.length} onchange={(e) => setLibAll(e.currentTarget.checked)} />
        <span>{libChecked.size === libEditable.length ? "Tout décocher" : "Tout cocher"} (rangement en bibliothèque)</span>
        <span class="all-n">{libChecked.size}/{libEditable.length}</span>
      </label>
    {/if}

    <ul class="rows">
      {#each listed as r, i (r.key)}
        {@const action = chosenAction(r, choices)}
        {@const out = excluded.has(r.key)}
        <li class="row" class:row--out={out}>
          <div class="q">
            <input type="checkbox" checked={!out} onchange={() => toggleIncluded(r.key)} aria-label={`Inclure ${r.outputName} dans ce lot`} title="Inclure dans ce lot" />
            <span class="q-n" aria-hidden="true">{i + 1}</span>
            <span class="q-mv">
              <Button size="sm" variant="ghost" class="mv" disabled={i === 0} onclick={() => move(r.key, -1)} aria-label={`Monter ${r.outputName}`} title="Monter dans la file"><ChevronUp class="w-3 h-3" /></Button>
              <Button size="sm" variant="ghost" class="mv" disabled={i === listed.length - 1} onclick={() => move(r.key, 1)} aria-label={`Descendre ${r.outputName}`} title="Descendre dans la file"><ChevronDown class="w-3 h-3" /></Button>
            </span>
          </div>
          <div class="main">
            <span class="name" title={r.sourceName}>{r.outputName}</span>
            <span class="meta">{r.detail}{r.sizeMb > 0 ? ` · ${formatSize(r.sizeMb)}` : ""}</span>
            <span class="meta" class:meta--err={lacksAudio(r.tracks)} class:meta--warn={tracksAtRisk(r, choices)}
              title={r.tracks.dropped.length ? `Retirées : ${r.tracks.dropped.join(", ")}` : "Toutes les pistes sont conservées"}>
              Pistes : {describeTracks(r.tracks)}{r.tracks.dropped.length ? ` — ${r.tracks.dropped.length} ${plural(r.tracks.dropped.length, "retirée")}` : ""}
            </span>
            {#if r.preset}
              <span class="meta" class:meta--warn={r.preset.mismatch}
                title={r.preset.mismatch ? `Les règles automatiques donneraient « ${r.preset.expectedLabel ?? "aucun préréglage"} »` : undefined}>
                Préréglage : {r.preset.label}{r.preset.origin === "auto" ? " (auto)" : r.preset.origin === "manual" ? " (manuel)" : ""}{r.preset.mismatch ? ` — attendu : ${r.preset.expectedLabel ?? "aucun"}` : ""}
              </span>
            {/if}
            <FolderLink class="rc-dest" path={r.outputDir} title={r.outputDir}><span class="arrow" aria-hidden="true">→</span>{r.outputDir || "dossier de sortie"}</FolderLink>

            {#if r.library}
              <label class="lib">
                {#if r.libraryEditable && r.library.selectable}
                  <input type="checkbox" checked={libChecked.has(r.key)} onchange={() => toggleLib(r.key)} aria-label={`Ranger ${r.outputName}`} />
                {/if}
                {#if r.library.state === "blocked"}
                  <span class="note note--warn">Non trié — {r.library.note}</span>
                {:else if r.libraryEditable && !libChecked.has(r.key)}
                  <span class="note">Reste dans {r.outputDir || "le dossier de sortie"}</span>
                {:else}
                  <FolderLink class="rc-note" path={r.library.to} title={r.library.to}>Bibliothèque : <span class="mono">{r.library.to}</span></FolderLink>
                {/if}
              </label>
            {/if}

            {#if forcesVerification(r, choices)}
              <span class="note note--info">La vérification sera activée pour ce fichier.</span>
            {:else if isInert(r, choices)}
              <span class="note note--warn">Vérification désactivée : la source ne sera pas touchée.</span>
            {/if}
          </div>
          <div class="src" title={action === "move" ? `Déplacée vers « ${moveDirLabel(recap.moveDir)} » si la vérification est OK` : "Appliqué seulement si la vérification de ce fichier est OK"}>
            <Segmented compact label={`Sort de la source de ${r.sourceName}`} options={SOURCE_OPTIONS} value={action} onchange={(a) => setSource(r.key, a)} />
          </div>
        </li>
      {/each}
    </ul>
  </div>

  <div class="actions">
    <Button size="sm" onclick={cancel}>Annuler le lot</Button>
    <Button size="sm" variant="primary" onclick={confirm} disabled={rows.length === 0}>{startLabel}</Button>
  </div>
</Modal>
{/if}

<style>
  .sr { flex: 1 1 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 10px; padding: 10px; }
  .sr > * { flex-shrink: 0; }
  .tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  .tile { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; min-width: 0; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); }
  .tile-k { font-size: var(--fs-2xs); font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--color-subtext2); }
  .tile-v { font-variant-numeric: tabular-nums; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  .chips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { display: inline-flex; gap: 6px; align-items: baseline; padding: 3px 8px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); font-size: var(--fs-2xs); background: var(--color-surface); }
  .chip-k { color: var(--color-subtext2); }
  .chip-v { color: var(--color-text); font-weight: 600; }
  .chip--warn .chip-v { color: var(--color-warning); }

  .pf { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; padding: 8px 10px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); }
  .pf-item { display: flex; gap: 8px; min-width: 0; }
  .pf-ico { flex-shrink: 0; margin-top: 1px; color: var(--color-subtext); }
  .pf-item--error .pf-ico { color: var(--color-danger); }
  .pf-item--warn .pf-ico { color: var(--color-warning); }
  .pf-body { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
  .pf-head { font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .pf-line { font-size: var(--fs-2xs); color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pf-line--more { color: var(--color-subtext2); }

  .bulk { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); }
  .bulk-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: var(--fs-xs); color: var(--color-text); }
  .bulk-k { font-weight: 600; }
  .bulk-help { margin: 0; font-size: var(--fs-2xs); line-height: 1.5; color: var(--color-subtext2); }
  .bulk-help--warn { color: var(--color-warning); }

  .src { flex-shrink: 0; }

  .all { display: flex; align-items: center; gap: 8px; font-size: var(--fs-xs); color: var(--color-text); }
  .all-n { margin-left: auto; color: var(--color-subtext2); font-variant-numeric: tabular-nums; }
  input[type="checkbox"] { accent-color: var(--color-accent); flex-shrink: 0; }

  .rows { list-style: none; margin: 0; padding: 0; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); overflow: hidden; }
  .row { display: flex; align-items: flex-start; gap: 10px; padding: 8px 10px; font-size: var(--fs-xs); line-height: 1.45; }
  .row + .row { border-top: 1px solid color-mix(in srgb, var(--color-border) 60%, transparent); }
  .row--out { opacity: 0.45; }
  .q { display: flex; flex-direction: column; align-items: center; gap: 2px; flex-shrink: 0; width: 26px; padding-top: 1px; }
  .q-n { font-size: var(--fs-2xs); color: var(--color-subtext2); font-variant-numeric: tabular-nums; }
  .q-mv { display: flex; flex-direction: column; }
  .q-mv :global(.mv) { width: 20px; height: 14px; min-height: 0; padding: 0; }
  .meta--err { color: var(--color-danger); }
  .meta--warn { color: var(--color-warning); }
  .main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
  .name { font-family: var(--font-mono), monospace; font-weight: 600; color: var(--color-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta { color: var(--color-subtext); font-size: var(--fs-2xs); }
  .sr :global(.rc-dest) { font-family: var(--font-mono), monospace; color: var(--color-subtext); font-size: var(--fs-2xs); overflow-wrap: anywhere; }
  .arrow { color: var(--color-accent); margin-right: 6px; }
  .lib { display: flex; align-items: center; gap: 6px; }
  .note, .sr :global(.rc-note) { color: var(--color-subtext2); font-size: var(--fs-2xs); overflow-wrap: anywhere; }
  .note--warn { color: var(--color-warning); }
  .note--info { color: var(--color-accent); }
  .mono { font-family: var(--font-mono), monospace; }

  .actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 6px 10px; border-top: 1px solid var(--color-border); background: var(--color-surface); flex-shrink: 0; }
  @media (max-width: 560px) { .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } .row { flex-direction: column; } .src { width: 100%; } }
</style>

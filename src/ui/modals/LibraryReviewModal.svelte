<!--
  Tableau « fichier → destination » du tri en bibliothèque. Trois usages (voir libraryReview.ts) :
    · « before » : avant le lot. Cases cochées = rangés ; décochées = restent dans le dossier de sortie (ce lot).
                   « Lancer l'encodage » démarre, « Retour à la file » ne lance rien.
    · « after »  : fin de lot, avant de déplacer. « Ranger la sélection » déplace les lignes cochées ; les autres
                   restent dans le dossier de sortie.
    · « recap »  : fin de lot, validation désactivée. Lecture seule : ce qui a été rangé, laissé en place ou en échec.
  Ce composant ne calcule rien : il rend les lignes du store `libraryReviewUi`.
-->
<script lang="ts">
  import { Button, Modal } from "#components/base";
  import { libraryReviewUi } from "#lib/stores/encoding/libraryReviewUi.svelte";
  import { recapCounts, type ReviewRow, type ReviewRowState } from "#lib/stores/encoding/libraryReview";
  import { ArrowRight, CircleCheck, CircleMinus, CircleX, Folder } from "@lucide/svelte";
  import type { Component } from "svelte";

  const review = $derived(libraryReviewUi.current);
  const phase = $derived(review?.phase ?? "recap");
  const rows = $derived<ReviewRow[]>(review?.rows ?? []);

  // Cases cochées : initialisées depuis les lignes à l'ouverture (une ouverture = un nouvel état).
  let checked = $state<Set<string>>(new Set());
  let seeded: unknown = null;
  $effect.pre(() => {
    if (review && seeded !== review) {
      seeded = review;
      checked = new Set(review.rows.filter((r) => r.selectable && r.checked).map((r) => r.key));
    }
  });

  const selectable = $derived(rows.filter((r) => r.selectable));
  const nChecked = $derived(selectable.filter((r) => checked.has(r.key)).length);
  const allChecked = $derived(selectable.length > 0 && nChecked === selectable.length);
  const counts = $derived(recapCounts(rows));
  const plural = (n: number, one: string, many = one + "s") => (n > 1 ? many : one);

  function toggle(key: string) {
    const next = new Set(checked);
    next.has(key) ? next.delete(key) : next.add(key);
    checked = next;
  }
  function toggleAll() {
    checked = allChecked ? new Set() : new Set(selectable.map((r) => r.key));
  }

  const STATE_ICON: Record<ReviewRowState, Component<any>> = {
    ready: ArrowRight, blocked: CircleMinus, moved: CircleCheck, kept: CircleMinus, failed: CircleX,
  };
  const STATE_LABEL: Record<ReviewRowState, string> = {
    ready: "Sera rangé", blocked: "Non trié", moved: "Rangé", kept: "Laissé en place", failed: "Échec",
  };

  // ── Regroupement par dossier de destination (présentation seule) ──
  const SEP = /[\\/]/;
  /** Racine commune des destinations, affichée une fois en tête ; les groupes montrent le chemin sous cette racine. */
  const root = $derived.by(() => {
    const dirs = [...new Set(rows.map((r) => r.to).filter(Boolean))].map((d) => d.split(SEP).filter(Boolean));
    if (dirs.length === 0) return "";
    // Un seul dossier : la racine est son parent, pour que le groupe garde un nom parlant.
    let common = dirs.length === 1 ? dirs[0].slice(0, -1) : dirs[0];
    for (const d of dirs.slice(1)) {
      let i = 0;
      while (i < common.length && i < d.length && common[i].toLowerCase() === d[i].toLowerCase()) i++;
      common = common.slice(0, i);
    }
    return common.join("\\");
  });
  const rel = (dir: string) => {
    const r = root ? dir.slice(root.length).replace(/^[\\/]+/, "") : dir;
    return r || dir;
  };
  /** Groupes : un par dossier de destination (ordre d'apparition), puis les lignes sans destination. */
  const groups = $derived.by(() => {
    const out: { key: string; label: string; full: string; none: boolean; rows: ReviewRow[] }[] = [];
    const byDir = new Map<string, (typeof out)[number]>();
    for (const r of rows) {
      const key = r.to || `__none__${r.state === "blocked" ? "blocked" : "other"}`;
      let g = byDir.get(key);
      if (!g) {
        g = r.to
          ? { key, label: rel(r.to), full: r.to, none: false, rows: [] }
          : { key, label: r.state === "blocked" ? "Non triés" : "Sans destination", full: "", none: true, rows: [] };
        byDir.set(key, g);
        out.push(g);
      }
      g.rows.push(r);
    }
    return [...out.filter((g) => !g.none), ...out.filter((g) => g.none)];
  });

  const title = $derived(
    phase === "before" ? "Valider le tri en bibliothèque"
    : phase === "after" ? "Ranger les fichiers encodés"
    : "Récapitulatif du tri en bibliothèque",
  );
  const folders = $derived(groups.filter((g) => !g.none).length);
  const subtitle = $derived(`${rows.length} ${plural(rows.length, "fichier")}${folders > 0 ? ` · ${folders} ${plural(folders, "dossier")}` : ""}`);
  const help = $derived(
    phase === "before" ? "Décochez un fichier pour le laisser dans le dossier de sortie (pour ce lot seulement). Rien n'est déplacé avant la fin de son encodage."
    : phase === "after" ? "Les fichiers sont encodés et n'ont pas encore bougé. Seuls ceux qui sont cochés seront déplacés ; les autres restent dans le dossier de sortie."
    : counts.failed + counts.kept > 0 ? "Les fichiers en échec ou laissés en place sont toujours dans le dossier de sortie." : "",
  );

  function confirm() { review?.settle(rows.filter((r) => r.selectable && checked.has(r.key)).map((r) => r.key)); }
  function cancel() { review?.settle(null); }

  /** Dossier de sortie, s'il est le même pour tout le lot. */
  const source = $derived.by(() => {
    const dirs = [...new Set(rows.map((r) => r.from).filter(Boolean))];
    return dirs.length === 1 ? dirs[0]! : dirs.length > 1 ? `${dirs.length} dossiers` : "";
  });
  const stats = $derived<{ n: number; label: string; tone?: "ok" | "bad" | "warn" }[]>(
    phase === "recap"
      ? [
          { n: counts.moved, label: plural(counts.moved, "rangé"), tone: counts.moved > 0 ? "ok" : undefined },
          { n: counts.failed, label: "en échec", tone: counts.failed > 0 ? "bad" : undefined },
          { n: counts.kept, label: plural(counts.kept, "laissé") },
        ]
      : [
          { n: nChecked, label: "à ranger" },
          { n: selectable.length - nChecked, label: plural(selectable.length - nChecked, "laissé") },
          { n: rows.length - selectable.length, label: plural(rows.length - selectable.length, "non trié"), tone: rows.length > selectable.length ? "warn" : undefined },
        ],
  );
</script>

{#if review}
<Modal
  {title}
  {subtitle}
  width={1000}
  height={620}
  resizable={{ minWidth: 720, minHeight: 420 }}
  dismissible={phase === "recap"}
  closeOnBackdrop={false}
  lead
  flush
  dim
  onclose={cancel}
>
  <div class="cols">
    <div class="main">
      {#if phase !== "recap" && selectable.length > 0}
        <div class="top">
          {#if selectable.length > 1}
            <label><input type="checkbox" checked={allChecked} indeterminate={nChecked > 0 && !allChecked} onchange={toggleAll}
              aria-label={allChecked ? "Tout décocher" : "Tout cocher"} />Tout</label>
          {/if}
          <span>{nChecked} sur {selectable.length} à ranger</span>
        </div>
      {/if}

      {#each groups as g (g.key)}
        <section class="group" aria-label={g.full || g.label}>
          <div class="group-head" title={g.full || undefined}>
            {#if g.none}<CircleX class="ico" aria-hidden="true" />{:else}<Folder class="ico" aria-hidden="true" />{/if}
            <span class="group-label">{g.label}</span>
            <span class="group-n">{g.rows.length} {plural(g.rows.length, "fichier")}</span>
          </div>
          <ul class="rows">
            {#each g.rows as r (r.key)}
              {@const off = r.selectable && !checked.has(r.key)}
              {@const Icon = STATE_ICON[r.state]}
              <li>
                <!-- Toute la ligne coche ou décoche son fichier. -->
                <svelte:element this={phase === "recap" ? "div" : "label"} class={["row", off && "row--off"]}>
                  {#if phase === "recap"}
                    <Icon class="ico-sm ic ic--{r.state}" aria-label={STATE_LABEL[r.state]} />
                  {:else}
                    <input type="checkbox" checked={checked.has(r.key)} disabled={!r.selectable}
                      aria-label={`Ranger ${r.name}`} onchange={() => toggle(r.key)} />
                  {/if}
                  <span class="name" title={r.to ? `${r.name} → ${r.to}` : r.name}>{r.name}</span>
                  {#if off}
                    <span class="note" title={r.from || undefined}>Reste dans la sortie</span>
                  {:else if r.note}
                    <span class="note note--{r.state}" title={r.note}>{r.note}</span>
                  {:else if g.none || phase === "recap"}
                    <span class="note">{STATE_LABEL[r.state]}</span>
                  {/if}
                </svelte:element>
              </li>
            {/each}
          </ul>
        </section>
      {/each}
    </div>

    <aside class="side" aria-label={phase === "recap" ? "Bilan" : "Ce lot"}>
      <h3>{phase === "recap" ? "Bilan" : "Ce lot"}</h3>
      <ul class="stats">
        {#each stats as x (x.label)}<li><strong class={x.tone}>{x.n}</strong><span>{x.label}</span></li>{/each}
      </ul>
      {#if root || source}
        <dl>
          {#if root}<dt>Destination</dt><dd>{root}</dd>{/if}
          {#if source}<dt>Sortie</dt><dd>{source}</dd>{/if}
        </dl>
      {/if}
      {#if help}<p>{help}</p>{/if}
    </aside>
  </div>

  {#snippet footer()}
    <span></span>
    <div class="actions">
      {#if phase === "recap"}
        <Button variant="primary" onclick={cancel}>Fermer</Button>
      {:else if phase === "before"}
        <Button variant="ghost" onclick={cancel}>Retour à la file</Button>
        <Button variant="primary" onclick={confirm}>
          Lancer l'encodage{nChecked > 0 ? ` · ${nChecked} ${plural(nChecked, "rangé")}` : " · aucun rangé"}
        </Button>
      {:else}
        <Button variant="ghost" onclick={cancel} title="Les fichiers restent dans le dossier de sortie">Laisser dans la sortie</Button>
        <Button variant="primary" onclick={confirm} disabled={nChecked === 0}>
          {nChecked > 0 ? `Ranger ${nChecked} ${plural(nChecked, "fichier")}` : "Ranger"}
        </Button>
      {/if}
    </div>
  {/snippet}
</Modal>
{/if}

<style>
  .cols { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 20rem; }
  .main { min-width: 0; display: flex; flex-direction: column; gap: var(--sp-5); padding: var(--sp-6) var(--sp-7); overflow-y: auto; }
  .main > * { flex: none; }
  .top { display: flex; align-items: center; gap: var(--sp-5); font-size: var(--fs-sm); color: var(--color-subtext); }
  .top label { display: flex; align-items: center; gap: var(--sp-4); color: var(--color-text); }
  .group { overflow: hidden; background: var(--color-layer-2); border: 1px solid var(--color-border); border-radius: var(--r-card); }
  .group-head { display: flex; align-items: center; gap: var(--sp-4); min-height: var(--ctl-h-lg); padding: 0 var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); }
  .group-head :global(svg) { flex: none; }
  .group-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .group-n { margin-left: auto; flex: none; font-variant-numeric: tabular-nums; }
  .rows { list-style: none; margin: 0; padding: 0; }
  .row { display: flex; align-items: center; gap: var(--sp-4); min-height: var(--ctl-h-md); padding: var(--sp-1) var(--sp-5); border-top: 1px solid var(--color-border); font-size: var(--fs-sm); }
  label.row:hover { background: var(--hover-veil); }
  .row input { flex: none; }
  .row :global(.ic) { flex: none; color: var(--color-subtext); }
  .row :global(.ic--moved) { color: var(--color-success); }
  .row :global(.ic--failed) { color: var(--color-danger); }
  .name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }
  .row--off .name { color: var(--color-subtext); }
  .note { flex: 0 1 auto; min-width: 0; max-width: 50%; overflow: hidden; text-align: right; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .note--failed { color: var(--color-danger); }
  .note--blocked, .note--kept { color: var(--color-warning); }

  .side { min-width: 0; display: flex; flex-direction: column; gap: var(--sp-6); padding: var(--sp-6); overflow-y: auto; background: var(--color-layer-2); border-left: 1px solid var(--color-border); }
  .side h3 { margin: 0; font-size: var(--fs-body); font-weight: 600; color: var(--color-text); }
  .stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-4); margin: 0; padding: 0; list-style: none; }
  .stats strong { display: block; font-size: var(--fs-display); font-weight: 600; line-height: 1.3; font-variant-numeric: tabular-nums; color: var(--color-text); }
  .stats strong.ok { color: var(--color-success); }
  .stats strong.bad { color: var(--color-danger); }
  .stats strong.warn { color: var(--color-warning); }
  .stats span { font-size: var(--fs-xs); color: var(--color-subtext); }
  .side dl { display: grid; grid-template-columns: 5.5rem minmax(0, 1fr); gap: var(--sp-3) var(--sp-4); margin: 0; padding-top: var(--sp-6); border-top: 1px solid var(--color-border); font-size: var(--fs-body); line-height: 1.4; }
  .side dt { color: var(--color-subtext); }
  .side dd { margin: 0; overflow-wrap: anywhere; user-select: text; color: var(--color-text); }
  .side p { margin: auto 0 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .actions { display: flex; align-items: center; gap: var(--sp-4); }
</style>

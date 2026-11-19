<!--
  Tableau « fichier → destination » du tri en bibliothèque. Trois usages (voir libraryReview.ts) :
    · « before » : avant le lot. Cases cochées = rangés ; décochées = restent dans le dossier de sortie (ce lot).
                   « Lancer l'encodage » démarre, « Annuler le lot » ne lance rien.
    · « after »  : fin de lot, avant de déplacer. « Ranger la sélection » déplace les lignes cochées ; les autres
                   restent dans le dossier de sortie.
    · « recap »  : fin de lot, validation désactivée. Lecture seule : ce qui a été rangé, laissé en place ou en échec.
  Ce composant ne calcule rien : il rend les lignes du store `libraryReviewUi`.
-->
<script lang="ts">
  import { Button, Modal } from "#components/base";
  import { libraryReviewUi } from "#lib/stores/encoding/libraryReviewUi.svelte";
  import { recapCounts, type ReviewRow, type ReviewRowState } from "#lib/stores/encoding/libraryReview";
  import { ArrowRight, CircleCheck, CircleMinus, CircleX, Folder, FolderTree, FolderX } from "@lucide/svelte";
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
  const subtitle = $derived(`${rows.length} ${plural(rows.length, "fichier")}`);
  const help = $derived(
    phase === "before" ? "Décochez un fichier pour le laisser dans le dossier de sortie (pour ce lot seulement). Rien n'est déplacé avant la fin de son encodage."
    : phase === "after" ? "Les fichiers sont encodés et n'ont pas encore bougé. Seuls ceux qui sont cochés seront déplacés ; les autres restent dans le dossier de sortie."
    : "",
  );
  const recapLine = $derived(
    `${counts.moved} ${plural(counts.moved, "rangé")}${counts.kept ? ` · ${counts.kept} laissé${counts.kept > 1 ? "s" : ""} en place` : ""}${counts.failed ? ` · ${counts.failed} en échec` : ""}`,
  );

  function confirm() { review?.settle(rows.filter((r) => r.selectable && checked.has(r.key)).map((r) => r.key)); }
  function cancel() { review?.settle(null); }

  const W = 720, H = 520, MARGIN = 8;
  const winW = Math.max(300, Math.min(W, window.innerWidth - 2 * MARGIN));
  const winH = Math.max(260, Math.min(H, window.innerHeight - 2 * MARGIN));
</script>

{#if review}
<Modal
  {title}
  {subtitle}
  icon={FolderTree}
  tone={phase === "recap" && counts.failed > 0 ? "danger" : "default"}
  width={winW}
  height={winH}
  resizable={{ minWidth: Math.min(420, winW), minHeight: Math.min(300, winH) }}
  dismissible={phase === "recap"}
  closeOnBackdrop={false}
  flush
  dim
  onclose={cancel}
>
  <div class="lr">
    <!-- En tête : compteur (et « tout cocher »), racine de la bibliothèque une seule fois. -->
    <div class="top" title={help || undefined}>
      {#if phase === "recap"}
        <span class="count">{recapLine}</span>
      {:else}
        {#if selectable.length > 1}
          <input type="checkbox" checked={allChecked} indeterminate={nChecked > 0 && !allChecked} onchange={toggleAll}
            aria-label={allChecked ? "Tout décocher" : "Tout cocher"} />
        {/if}
        <span class="count"><strong>{nChecked}</strong> sur {selectable.length} à ranger</span>
      {/if}
      {#if root}<span class="root" title={root}><bdi>{root}</bdi></span>{/if}
    </div>

    {#each groups as g (g.key)}
      <section class="group" aria-label={g.full || g.label}>
        <div class="group-head" title={g.full || undefined}>
          {#if g.none}<FolderX class="ico-sm" aria-hidden="true" />{:else}<Folder class="ico-sm" aria-hidden="true" />{/if}
          <span class="group-label" class:group-label--path={!g.none}>{g.label}</span>
          <span class="group-n">{g.rows.length}</span>
        </div>
        <ul class="rows">
          {#each g.rows as r (r.key)}
            {@const off = r.selectable && !checked.has(r.key)}
            {@const Icon = STATE_ICON[r.state]}
            <li class="row row--{r.state}" class:row--off={off}>
              {#if phase === "recap"}
                <Icon class="ico-sm ic ic--{r.state}" aria-label={STATE_LABEL[r.state]} />
              {:else}
                <input type="checkbox" checked={checked.has(r.key)} disabled={!r.selectable}
                  aria-label={`Ranger ${r.name}`} onchange={() => toggle(r.key)} />
              {/if}
              <span class="name" title={r.to ? `${r.name} → ${r.to}` : r.name}>{r.name}</span>
              {#if off}
                <span class="note" title={r.from || undefined}>reste dans la sortie</span>
              {:else if r.note}
                <span class="note note--{r.state}" title={r.note}>{r.note}</span>
              {:else if g.none}
                <span class="note">{STATE_LABEL[r.state]}</span>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  </div>

  <div class="actions">
    {#if phase === "recap"}
      <span class="spacer"></span>
      <Button size="sm" variant="primary" onclick={cancel}>Fermer</Button>
    {:else if phase === "before"}
      <Button size="sm" onclick={cancel}>Annuler le lot</Button>
      <Button size="sm" variant="primary" onclick={confirm}>
        Lancer l'encodage{nChecked > 0 ? ` · ${nChecked} ${plural(nChecked, "rangé")}` : " · aucun rangé"}
      </Button>
    {:else}
      <Button size="sm" onclick={cancel} title="Les fichiers restent dans le dossier de sortie">Laisser dans la sortie</Button>
      <Button size="sm" variant="primary" onclick={confirm} disabled={nChecked === 0}>
        {nChecked > 0 ? `Ranger ${nChecked} ${plural(nChecked, "fichier")}` : "Ranger"}
      </Button>
    {/if}
  </div>
</Modal>
{/if}

<style>
  .lr { flex: 1 1 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; }
  .lr > * { flex-shrink: 0; }
  /* En tête : compteur et racine commune, filet dessous. */
  .top { display: flex; align-items: center; gap: var(--sp-4); min-height: var(--ctl-h-md); padding: 0 var(--sp-5); border-bottom: 1px solid var(--color-border); font-size: var(--fs-xs); }
  .count { flex: none; color: var(--color-subtext); }
  .count strong { font-weight: 600; color: var(--color-text); }
  .root { flex: 1; min-width: 0; text-align: right; font-family: var(--font-mono), monospace; color: var(--color-subtext2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; }
  /* Groupes : en-tête = dossier de destination (couche des sous-titres) ; lignes d'une hauteur, filets fins. */
  .group-head { display: flex; align-items: center; gap: var(--sp-3); min-height: var(--ctl-h-md); padding: 0 var(--sp-5); background: var(--sub-head-bg); border-bottom: 1px solid var(--row-line); font-size: var(--fs-xs); color: var(--color-subtext); }
  .group-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--color-text); }
  .group-label--path { font-family: var(--font-mono), monospace; font-weight: 400; }
  .group-n { margin-left: auto; flex: none; font-variant-numeric: tabular-nums; }
  .rows { list-style: none; margin: 0; padding: 0; }
  .row { display: flex; align-items: center; gap: var(--sp-4); min-height: var(--ctl-h-md); padding: var(--sp-1) var(--sp-5); border-bottom: 1px solid var(--row-line); font-size: var(--fs-xs); }
  .row input { flex-shrink: 0; }
  .row :global(.ic) { flex-shrink: 0; color: var(--color-subtext); }
  .row :global(.ic--moved) { color: var(--color-success); }
  .row :global(.ic--failed) { color: var(--color-danger); }
  .name { flex: 1 1 auto; min-width: 0; font-family: var(--font-mono), monospace; color: var(--color-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .row--off .name { color: var(--color-subtext2); }
  .note { flex: 0 1 auto; min-width: 0; max-width: 50%; text-align: right; color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .note--failed { color: var(--color-danger); }
  .note--blocked, .note--kept { color: var(--color-warning); }
  .actions { display: flex; align-items: center; justify-content: flex-end; gap: var(--sp-4); padding: var(--sp-4) var(--sp-5); border-top: 1px solid var(--color-border); background: var(--win-footer-bg); flex-shrink: 0; }
  .spacer { flex: 1; }
</style>

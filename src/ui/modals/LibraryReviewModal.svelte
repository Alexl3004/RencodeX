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
  import { FolderTree } from "@lucide/svelte";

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

  const STATE_ICON: Record<ReviewRowState, string> = { ready: "→", blocked: "–", moved: "✓", kept: "–", failed: "✕" };
  const STATE_LABEL: Record<ReviewRowState, string> = {
    ready: "Sera rangé", blocked: "Non trié", moved: "Rangé", kept: "Laissé en place", failed: "Échec",
  };

  const title = $derived(
    phase === "before" ? "Valider le tri en bibliothèque"
    : phase === "after" ? "Ranger les fichiers encodés"
    : "Récapitulatif du tri en bibliothèque",
  );
  const subtitle = $derived(`${rows.length} ${plural(rows.length, "fichier")}`);
  const intro = $derived(
    phase === "before" ? "Décochez un fichier pour le laisser dans le dossier de sortie (pour ce lot seulement). Rien n'est déplacé avant la fin de son encodage."
    : phase === "after" ? "Les fichiers sont encodés et n'ont pas encore bougé. Seuls ceux qui sont cochés seront déplacés ; les autres restent dans le dossier de sortie."
    : `${counts.moved} ${plural(counts.moved, "rangé")}${counts.kept ? ` · ${counts.kept} laissé${counts.kept > 1 ? "s" : ""} en place` : ""}${counts.failed ? ` · ${counts.failed} en échec` : ""}`,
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
    <p class="intro">{intro}</p>

    {#if selectable.length > 1}
      <label class="all">
        <input type="checkbox" checked={allChecked} onchange={toggleAll} />
        <span>{allChecked ? "Tout décocher" : "Tout cocher"}</span>
        <span class="all-n">{nChecked}/{selectable.length}</span>
      </label>
    {/if}

    <ul class="rows">
      {#each rows as r (r.key)}
        <li class="row row--{r.state}" class:row--off={r.selectable && !checked.has(r.key)}>
          {#if phase === "recap"}
            <span class="ic ic--{r.state}" aria-hidden="true" title={STATE_LABEL[r.state]}>{STATE_ICON[r.state]}</span>
          {:else}
            <input type="checkbox" class="chk" checked={checked.has(r.key)} disabled={!r.selectable}
              aria-label={`Ranger ${r.name}`} onchange={() => toggle(r.key)} />
          {/if}
          <div class="main">
            <span class="name" title={r.name}>{r.name}</span>
            {#if r.to}
              <span class="dest" title={r.to}><span class="arrow" aria-hidden="true">→</span>{r.to}</span>
            {:else}
              <span class="dest dest--none">{STATE_LABEL[r.state]}</span>
            {/if}
            {#if r.note}<span class="note note--{r.state}">{r.note}</span>{/if}
            {#if r.selectable && !checked.has(r.key)}
              <span class="note">Reste dans {r.from || "le dossier de sortie"}</span>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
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
      <Button size="sm" onclick={cancel} title="Les fichiers restent dans le dossier de sortie">Laisser dans le dossier de sortie</Button>
      <Button size="sm" variant="primary" onclick={confirm} disabled={nChecked === 0}>
        Ranger la sélection{nChecked > 0 ? ` (${nChecked})` : ""}
      </Button>
    {/if}
  </div>
</Modal>
{/if}

<style>
  .lr { flex: 1 1 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 8px; padding: 10px; }
  .lr > * { flex-shrink: 0; }
  .intro { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .all { display: flex; align-items: center; gap: 8px; font-size: var(--fs-xs); color: var(--color-text); }
  .all-n { margin-left: auto; color: var(--color-subtext2); font-variant-numeric: tabular-nums; }
  input[type="checkbox"] { accent-color: var(--color-accent); flex-shrink: 0; }
  .rows { list-style: none; margin: 0; padding: 0; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); overflow: hidden; }
  .row { display: flex; align-items: flex-start; gap: 9px; padding: 8px 10px; font-size: var(--fs-xs); line-height: 1.45; }
  .row + .row { border-top: 1px solid color-mix(in srgb, var(--color-border) 60%, transparent); }
  .row--failed  { background: color-mix(in srgb, var(--color-danger) 6%, transparent); }
  .row--blocked { background: color-mix(in srgb, var(--color-warning) 5%, transparent); }
  .row--off .name, .row--off .dest { opacity: 0.55; }
  .chk { margin-top: 2px; }
  .ic { flex-shrink: 0; width: 16px; text-align: center; font-family: var(--font-mono), monospace; font-weight: 700; color: var(--color-subtext); }
  .ic--moved { color: var(--color-success); }
  .ic--failed { color: var(--color-danger); }
  .main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
  .name { font-family: var(--font-mono), monospace; font-weight: 600; color: var(--color-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dest { font-family: var(--font-mono), monospace; color: var(--color-subtext); overflow-wrap: anywhere; }
  .dest--none { font-family: inherit; color: var(--color-subtext2); }
  .arrow { color: var(--color-accent); margin-right: 6px; }
  .note { color: var(--color-subtext2); font-size: var(--fs-2xs); overflow-wrap: anywhere; }
  .note--failed { color: var(--color-danger); }
  .note--blocked, .note--kept { color: var(--color-warning); }
  .actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 6px 10px; border-top: 1px solid var(--color-border); background: var(--color-surface); flex-shrink: 0; }
  .spacer { flex: 1; }
</style>

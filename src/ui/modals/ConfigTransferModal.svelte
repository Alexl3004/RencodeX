<script lang="ts">
  // Confirmation d'un export / import de configuration : les sections, rangées en groupes, une ligne chacune (case,
  // libellé, résumé à droite), puis les points d'attention et les garanties. Rien n'est lu ni écrit avant le clic sur
  // le bouton principal. Pilotée par `transferConfirm` (configTransfer.svelte.ts) : une seule instance, montée dans la page.
  import { Button, Modal } from "#components/base";
  import { transferConfirm } from "#lib/stores/app/transferConfirm.svelte";
  import type { SectionId } from "#lib/stores/prefs/configTransfer";
  import type { TransferRow } from "#lib/stores/prefs/transferConfirmModel";
  import { Download, TriangleAlert, Upload } from "@lucide/svelte";

  const m = $derived(transferConfirm.model);

  /** Groupes d'affichage (présentation seule : les sections et leur ordre viennent du modèle). */
  const GROUPS: readonly { label: string; ids: readonly SectionId[] }[] = [
    { label: "Préréglages", ids: ["encode_presets", "audio_presets"] },
    { label: "Encodage et langues", ids: ["naming_encoding", "languages"] },
    { label: "Interface", ids: ["appearance", "shortcuts", "workspace", "interface"] },
    { label: "Listes de nommage", ids: ["sources", "providers", "tech_tags", "groups"] },
    { label: "Cet ordinateur", ids: ["discord", "paths"] },
  ];

  const groups = $derived.by(() => {
    if (!m) return [];
    const byId = new Map(m.rows.map((r) => [r.id, r]));
    const placed = new Set<SectionId>();
    const out: { label: string; rows: TransferRow[] }[] = [];
    for (const g of GROUPS) {
      const rows = g.ids.map((id) => byId.get(id)).filter((r): r is TransferRow => !!r);
      rows.forEach((r) => placed.add(r.id));
      if (rows.length) out.push({ label: g.label, rows });
    }
    // Section ajoutée plus tard sans groupe : jamais perdue, montrée à la fin.
    const rest = m.rows.filter((r) => !placed.has(r.id));
    if (rest.length) out.push({ label: "Autres", rows: rest });
    return out;
  });

  const available = $derived(m ? m.rows.filter((r) => r.available).length : 0);
</script>

{#if m}
  <Modal
    title={m.title}
    icon={m.mode === "export" ? Upload : Download}
    size="md"
    height={600}
    resizable={{ minWidth: 400, minHeight: 320 }}
    dim
    onclose={() => transferConfirm.answer(false)}
  >
    <div class="top">
      <p class="count" role="status">
        {#if m.includedCount === 0}Aucune section{:else}<strong>{m.includedCount}</strong> section{m.includedCount > 1 ? "s" : ""} sur {available}{/if}
        {m.mode === "export" ? "à exporter" : "à importer"}
      </p>
      <div class="bulk">
        <Button size="sm" variant="ghost" onclick={() => transferConfirm.setAll(true)}>Tout</Button>
        <Button size="sm" variant="ghost" onclick={() => transferConfirm.setAll(false)}>Aucune</Button>
      </div>
    </div>

    {#each m.warnings as w}
      <p class="warn"><TriangleAlert class="ico-sm shrink-0" aria-hidden="true" /> {w}</p>
    {/each}

    <div class="groups">
      {#each groups as g (g.label)}
        <ul class="rows" aria-label={g.label}>
          <li class="grp" aria-hidden="true">{g.label}</li>
          {#each g.rows as r (r.id)}
            <li>
              <label class="row" class:row--off={!r.included} class:row--na={!r.available} title={r.hint ? `${r.summary} — ${r.hint}` : r.summary}>
                <input
                  type="checkbox"
                  checked={r.included}
                  disabled={!r.available}
                  onchange={() => transferConfirm.toggle(r.id)}
                />
                <span class="row-label">{r.label}</span>
                <span class="summary">{r.summary}</span>
              </label>
            </li>
          {/each}
        </ul>
      {/each}
    </div>

    <div class="notes">
      {#each m.notes as n}<p>{n}</p>{/each}
    </div>

    {#snippet footer()}
      <span></span>
      <div class="actions-right">
        <Button variant="secondary" onclick={() => transferConfirm.answer(false)}>{m.cancelLabel}</Button>
        <Button variant="primary" disabled={m.includedCount === 0} onclick={() => transferConfirm.answer(true)}>{m.confirmLabel}</Button>
      </div>
    {/snippet}
  </Modal>
{/if}

<style>
  /* Compteur et « Tout / Aucune » sur une ligne, filet dessous (bord à bord). */
  .top { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); min-height: var(--ctl-h-md); margin: 0 calc(-1 * var(--sp-5)); padding: 0 var(--sp-3) 0 var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .count { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .count strong { font-weight: 600; color: var(--color-text); }
  .bulk { display: flex; gap: var(--sp-1); flex-shrink: 0; }
  .bulk :global(.btn) { font-weight: 400; font-size: var(--fs-xs); color: var(--color-subtext); }
  .bulk :global(.btn:hover) { color: var(--color-text); }

  /* Groupes : titre discret, lignes d'une hauteur de contrôle, sans cartes ni filets entre les lignes. */
  .groups { display: flex; flex-direction: column; gap: var(--sp-2); margin: var(--sp-2) calc(-1 * var(--sp-5)) 0; }
  .rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .grp { padding: var(--sp-3) var(--sp-5) var(--sp-1); font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .row { display: flex; align-items: center; gap: var(--sp-4); min-height: var(--ctl-h-sm); padding: var(--sp-1) var(--sp-5); }
  .row:hover:not(.row--na) { background: var(--row-hover); }
  .row input { flex-shrink: 0; }
  .row-label { flex: none; font-size: var(--fs-sm); color: var(--color-text); }
  .summary { flex: 1; min-width: 0; text-align: right; font-size: var(--fs-xs); color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .row--off .row-label { color: var(--color-subtext); }
  .row--off .summary, .row--na .row-label, .row--na .summary { color: var(--color-subtext2); }

  /* Alerte : texte de couleur d'alerte, sans cadre ni fond teinté. */
  .warn { display: flex; gap: var(--sp-3); align-items: flex-start; margin: var(--sp-4) 0 0; font-size: var(--fs-xs); line-height: 1.4; color: var(--color-warning); }
  /* Garanties : lignes discrètes sous un filet, sans puces. */
  .notes { margin: var(--sp-4) calc(-1 * var(--sp-5)) 0; padding: var(--sp-4) var(--sp-5) 0; border-top: 1px solid var(--row-line); display: flex; flex-direction: column; gap: var(--sp-1); }
  .notes p { margin: 0; font-size: var(--fs-xs); line-height: 1.4; color: var(--color-subtext); }
  .actions-right { display: flex; align-items: center; gap: var(--sp-3); }
</style>

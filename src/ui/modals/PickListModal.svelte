<!--
  PickListModal — choisir des éléments dans une liste avant une action par lot (exporter / importer des profils
  de rangement ou des types de contenu). Même grammaire que « Même structure » (SimilarApplyModal) : ligne de
  compteur avec « tout cocher », une ligne par élément séparée par un filet, action principale en pied.
-->
<script lang="ts" module>
  export interface PickItem {
    id: string;
    label: string;
    /** Précision à droite (dossier, « actif », « remplace le réglage actuel »…). */
    detail?: string;
    /** Précision en couleur d'avertissement. */
    warn?: boolean;
  }
</script>

<script lang="ts">
  import type { Component } from "svelte";
  import { Button, Modal } from "#components/base";

  interface Props {
    title: string;
    subtitle?: string;
    icon?: Component<any>;
    items: readonly PickItem[];
    /** Cochés à l'ouverture (défaut : tous). */
    initial?: readonly string[];
    /** Libellé du bouton principal pour `n` éléments cochés. */
    confirmLabel: (n: number) => string;
    onconfirm: (ids: string[]) => void;
    onclose: () => void;
  }

  let { title, subtitle, icon, items, initial, confirmLabel, onconfirm, onclose }: Props = $props();

  // Instantané volontaire : la sélection initiale ne sert qu'à l'ouverture.
  let checked = $state(new Set<string>((() => initial ?? items.map((i) => i.id))()));
  const picked = $derived(items.filter((i) => checked.has(i.id)).map((i) => i.id));
  const all = $derived(picked.length === items.length);

  function toggle(id: string) {
    const next = new Set(checked);
    if (next.has(id)) next.delete(id); else next.add(id);
    checked = next;
  }
  const selectAll = () => (checked = new Set(items.map((i) => i.id)));
  const selectNone = () => (checked = new Set());

  function confirm() {
    if (picked.length === 0) return;
    onconfirm(picked);
  }
  function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); confirm(); }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<Modal {title} {subtitle} {icon} size="md" flush dim {onclose}>
  <div class="pl">
    <div class="line line--count">
      <input type="checkbox" checked={all} indeterminate={!all && picked.length > 0}
        aria-label={all ? "Tout décocher" : "Tout cocher"} onchange={() => (all ? selectNone() : selectAll())} />
      <span class="count">{picked.length} sur {items.length}</span>
      <span class="line-end tools">
        <Button variant="ghost" size="sm" onclick={selectAll} disabled={all}>Tous</Button>
        <Button variant="ghost" size="sm" onclick={selectNone} disabled={picked.length === 0}>Aucun</Button>
      </span>
    </div>
    <ul class="items">
      {#each items as it (it.id)}
        <li>
          <label class="row" class:row--off={!checked.has(it.id)}>
            <input type="checkbox" checked={checked.has(it.id)} onchange={() => toggle(it.id)} />
            <!-- Maquette L5-24 : nom, puis le détail (chemin) dessous ; un avertissement se place à droite. -->
            <span class="txt">
              <span class="name">{it.label}</span>
              {#if it.detail && !it.warn}<span class="detail" title={it.detail}>{it.detail}</span>{/if}
            </span>
            {#if it.detail && it.warn}<span class="detail detail--warn" title={it.detail}>{it.detail}</span>{/if}
          </label>
        </li>
      {/each}
    </ul>
  </div>

  {#snippet footer()}
    <span class="kbd-hint">Ctrl+Entrée</span>
    <div class="actions-right">
      <Button variant="ghost" onclick={onclose}>Annuler</Button>
      <Button variant="primary" disabled={picked.length === 0} title="Ctrl+Entrée" onclick={confirm}>{confirmLabel(picked.length)}</Button>
    </div>
  {/snippet}
</Modal>

<style>
  .pl { flex: 0 1 auto; min-height: 0; max-height: calc(var(--ctl-h-md) * 12); overflow: auto; display: flex; flex-direction: column; padding: var(--sp-4) var(--sp-5) var(--sp-5); }
  .pl > * { flex-shrink: 0; }
  .line { display: flex; align-items: center; gap: var(--sp-5); min-height: var(--ctl-h-lg); padding: 0 var(--sp-4); }
  .line-end { margin-left: auto; flex: none; display: inline-flex; align-items: center; }
  .count { font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .tools { gap: var(--sp-1); }
  .tools :global(.btn) { font-weight: 400; font-size: var(--fs-xs); color: var(--color-subtext); }
  .tools :global(.btn:hover:not(:disabled)) { color: var(--color-text); }
  .items { list-style: none; margin: 0; padding: 0; }
  .row { display: flex; align-items: center; gap: var(--sp-5); min-height: var(--ctl-h-lg); padding: var(--sp-3) var(--sp-4); border-radius: var(--r-ctl); }
  li + li .row { border-top: 1px solid var(--row-line); }
  .row:hover { background: var(--row-hover); }
  .row input { flex-shrink: 0; }
  .txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
  .name { min-width: 0; font-size: var(--fs-body-lg); color: var(--color-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .row--off .name { color: var(--color-subtext); }
  .detail { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); font-family: var(--font-mono), monospace; }
  .detail--warn { flex: none; max-width: 45%; color: var(--color-warning); font-family: inherit; }
  .kbd-hint { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .actions-right { display: flex; align-items: center; gap: var(--sp-3); margin-left: auto; }
</style>

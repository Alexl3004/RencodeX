<!--
  NameFormatPanel — « Tous les blocs et leurs écritures » (Nommage › Nom de sortie, replié par défaut) : une ligne par
  bloc, ceux du nom d'abord, dans leur ordre, puis les absents avec « Ajouter ». Aucune logique : chaque réglage lit et
  écrit le store `encoder` (BlockOptionControl).
-->
<script lang="ts">
  import { Button } from "#components/base";
  import { Plus } from "@lucide/svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { blockRows } from "#lib/renaming/blockSettingsModel";
  import BlockOptionControl from "./BlockOptionControl.svelte";

  let {
    inName,
    values,
    selected,
    onadd,
  }: {
    /** Identifiants des blocs du nom, dans l'ordre. */
    inName: readonly string[];
    /** Valeur d'exemple de chaque bloc (vide = vide pour cet exemple). */
    values: Readonly<Record<string, string>>;
    selected: string | null;
    /** Ajoute au nom un bloc qui n'y est pas. */
    onadd: (id: string) => void;
  } = $props();

  const rows = $derived(blockRows(inName));
</script>

<div class="nf-table" role="list" aria-label="Tous les blocs">
  {#each rows as r (r.def.id)}
    <div
      class={["nf-row", selected === r.def.id && "nf-row--on", !r.inName && "nf-row--off"]}
      role="listitem"
      data-block={r.def.id}
      title={r.def.description}
    >
      <span class="nf-label">{r.def.label}</span>
      <span class="nf-sample">{r.inName ? values[r.def.id] || "absent de cet exemple" : r.def.example}</span>
      <span class="nf-ops">
        {#each r.options as o (o.id)}<BlockOptionControl option={o} />{/each}
        {#if r.def.link}
          {@const link = r.def.link}
          <Button size="sm" title={link.label} onclick={() => void windows.open({ id: link.window })}>Ouvrir Langues</Button>
        {/if}
      </span>
      {#if !r.inName}
        <Button size="sm" aria-label="Ajouter « {r.def.label} » au nom" onclick={() => onadd(r.def.id)}><Plus class="ico-sm" aria-hidden="true" />Ajouter</Button>
      {/if}
    </div>
  {/each}
</div>

<style>
  .nf-table { display: flex; flex-direction: column; border-top: 1px solid var(--row-line); }
  .nf-row {
    display: grid; grid-template-columns: 152px 200px minmax(0, 1fr) auto; align-items: center; gap: var(--sp-5);
    min-height: 36px; padding: var(--sp-2) var(--sp-6);
  }
  .nf-row + .nf-row { border-top: 1px solid var(--row-line); }
  .nf-row:hover { background: var(--row-hover); }
  .nf-row--on, .nf-row--on:hover { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .nf-label { font-weight: 600; color: var(--color-text); }
  .nf-row--off .nf-label { font-weight: 400; color: var(--color-subtext); }
  .nf-sample { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .nf-ops { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-7); min-width: 0; }
  .nf-row :global(.btn) { gap: var(--sp-2); }
  @container win (max-width: 860px) {
    .nf-row { grid-template-columns: 128px minmax(0, 1fr) auto; }
    .nf-ops { grid-column: 1 / -1; grid-row: 2; }
    .nf-ops:empty { display: none; }
  }
</style>

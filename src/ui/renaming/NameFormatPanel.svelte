<!--
  NameFormatPanel — « Tous les blocs et leurs écritures » (Nommage › Nom de sortie) : une ligne par
  bloc, ceux du nom d'abord, dans leur ordre, puis les absents avec « Ajouter ». Aucune logique : chaque réglage lit et
  écrit le store `encoder` (BlockOptionControl).
-->
<script lang="ts">
  import { Button } from "#components/base";
  import { Plus } from "@lucide/svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { blockRows } from "#lib/renaming/blockSettingsModel";
  import ServiceTable from "#components/setting/service/ServiceTable.svelte";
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

<ServiceTable label="Tous les blocs" rows={8}>
  <thead><tr><th>Bloc</th><th>Exemple</th><th>Écriture</th><th class="num">Dans le nom</th></tr></thead>
  <tbody>
    {#each rows as r (r.def.id)}
      <tr class={[selected === r.def.id && "on"]} data-block={r.def.id} title={r.def.description}>
        <td class={["nf-label", !r.inName && "nf-off"]}>{r.def.label}</td>
        <td class="sub nf-sample">{r.inName ? values[r.def.id] || "absent de cet exemple" : r.def.example}</td>
        <td><span class="nf-ops">
          {#each r.options as o (o.id)}<BlockOptionControl option={o} />{/each}
          {#if r.def.link}
            {@const link = r.def.link}
            <Button size="sm" title={link.label} onclick={() => void windows.open({ id: link.window })}>Ouvrir Langues</Button>
          {/if}
        </span></td>
        <td class="acts">
          {#if r.inName}<span class="nf-yes">Oui</span>
          {:else}<Button size="sm" aria-label="Ajouter « {r.def.label} » au nom" onclick={() => onadd(r.def.id)}><Plus class="ico-sm" aria-hidden="true" />Ajouter</Button>{/if}
        </td>
      </tr>
    {/each}
  </tbody>
</ServiceTable>

<style>
  .nf-label { font-weight: 600; white-space: nowrap; }
  .nf-off { font-weight: 400; color: var(--color-subtext); }
  .nf-sample { overflow-wrap: anywhere; }
  .nf-ops { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-7); padding: var(--sp-2) 0; }
  .nf-yes { color: var(--color-success); }
</style>

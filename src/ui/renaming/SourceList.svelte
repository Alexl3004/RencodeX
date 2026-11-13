<script lang="ts" module>
  import { Button, Field, Note, SettingGroup, Switch } from "#components/base";
  import { listAnimate } from "#lib/actions/listAnimate";
  export type SourceDef = { label: string; aliases: string[] };
  export type Builtin = { label: string; aliases: string[]; year_hint: boolean };
  export type Sources = {
    builtin: Builtin[];
    custom: SourceDef[];
    disabled: string[];
    aliases: Record<string, string[]>;
  };
</script>

<script lang="ts">
  // Sources vidéo : table intégrée (alias + activation) et sources perso.
  // Squelette calqué sur ExclusionList (filtre, chips, erreurs, busy).
  import { invoke } from "@tauri-apps/api/core";
  import { Search, X } from "@lucide/svelte";
  import { showUndo } from "#lib/stores/app/notice.svelte";

  // État partagé avec GroupsTab (chargé par get_sources, badge de l'onglet).
  let { data = $bindable() }: { data: Sources } = $props();
  let filter = $state("");
  let busy = $state(false);
  let error = $state("");
  let newLabel = $state("");
  let newAliases = $state("");
  let aliasDraft = $state<Record<string, string>>({});

  const key = (s: string) => s.trim().toLowerCase();
  const enabled = (b: Builtin) => !data.disabled.includes(key(b.label));
  const match = (s: string, extra: string[] = []) =>
    !filter.trim() || [s, ...extra].some((x) => x.toLowerCase().includes(filter.trim().toLowerCase()));

  async function run(cmd: string, args: Record<string, unknown> = {}): Promise<boolean> {
    busy = true;
    error = "";
    try {
      data = await invoke<Sources>(cmd, args);
      return true;
    } catch (e) {
      error = String(e);
      return false;
    } finally {
      busy = false;
    }
  }

  const split = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

  async function addSource() {
    if (await run("add_custom_source", { label: newLabel, aliases: split(newAliases) })) {
      newLabel = "";
      newAliases = "";
    }
  }

  // Alias éditables : intégrées → data.aliases[label minuscule], perso → def.aliases.
  const userAliases = (label: string, custom?: SourceDef) =>
    custom ? custom.aliases : (data.aliases[key(label)] ?? []);

  async function addAlias(label: string, custom?: SourceDef) {
    const draft = (aliasDraft[label] ?? "").trim();
    if (!draft) return;
    const next = [...userAliases(label, custom), ...split(draft)];
    if (await run("set_source_aliases", { label, aliases: next })) aliasDraft[label] = "";
  }

  async function removeAlias(label: string, alias: string, custom?: SourceDef) {
    const before = [...userAliases(label, custom)];
    if (await run("set_source_aliases", { label, aliases: before.filter((a) => a !== alias) }))
      showUndo(`Alias « ${alias} » retiré de ${label}`, () => void run("set_source_aliases", { label, aliases: before }));
  }
  async function removeSource(c: SourceDef) {
    const aliases = [...c.aliases];
    if (await run("remove_custom_source", { label: c.label }))
      showUndo(`Source « ${c.label} » supprimée`, () => void run("add_custom_source", { label: c.label, aliases }));
  }
</script>

<!-- Filtre en tête (il agit sur les deux listes), puis deux colonnes : ajout et sources personnalisées à gauche, sources
     intégrées à droite. Chaque liste défile dans son cadre si elle dépasse. -->
<div class="sl">
<div class="sl-search search-wrap">
  <Search class="ico-sm search-icon" />
  <Field mono class="w-full" type="search" data-search-field placeholder="Filtrer les sources…" aria-label="Filtrer les sources" bind:value={filter} />
</div>
<div class="sl-col">
<SettingGroup
  title="Nouvelle source"
  description="Plusieurs graphies en entrée, un seul libellé en sortie. « WEB-HR » reconnaît aussi WEB.HR, WEB HR et WEBHR."
  padded
>
  <div class="add">
    <div class="row">
      <Field
        mono
        class="flex-1 min-w-40"
        placeholder="Libellé (ex : WEB-HR)"
        aria-label="Libellé de la source"
        maxlength={20}
        bind:value={newLabel}
        disabled={busy}
        onkeydown={(e) => e.key === "Enter" && newLabel.trim() && addSource()}
      />
      <Field
        mono
        class="flex-1 min-w-40"
        placeholder="Alias, séparés par des virgules"
        aria-label="Alias de la source"
        bind:value={newAliases}
        disabled={busy}
        onkeydown={(e) => e.key === "Enter" && newLabel.trim() && addSource()}
      />
      <Button variant="primary" onclick={addSource} disabled={busy || !newLabel.trim()}>Ajouter</Button>
    </div>
    {#if error}<Note tone="warn">{error}</Note>{/if}
  </div>
</SettingGroup>

{#if data.custom.length}
  <SettingGroup fill title="Sources personnalisées" description="{data.custom.length} ajoutée{data.custom.length > 1 ? 's' : ''}">
    <div class="items" use:listAnimate>
      {#each data.custom.filter((c) => match(c.label, c.aliases)) as c (c.label)}
        <div class="item">
          <div class="item-head">
            <strong class="item-label font-mono">{c.label}</strong>
            <Button variant="secondary" size="sm" class="btn-del" onclick={() => removeSource(c)} disabled={busy}>Supprimer</Button>
          </div>
          <div class="chips">
            {#each c.aliases as a (a)}
              <span class="chip chip--custom font-mono">{a}<Button variant="ghost" class="btn-chip-x btn-del" aria-label="Retirer {a}" title="Retirer" onclick={() => removeAlias(c.label, a, c)} disabled={busy}><X class="ico-sm" /></Button></span>
            {/each}
          </div>
          <Field
            size="sm"
            mono
            class="w-full"
            placeholder="Ajouter un alias"
            aria-label="Ajouter un alias à {c.label}"
            bind:value={aliasDraft[c.label]}
            disabled={busy}
            onkeydown={(e) => e.key === "Enter" && addAlias(c.label, c)}
          />
        </div>
      {/each}
    </div>
  </SettingGroup>
{/if}
</div>
<div class="sl-col">
<SettingGroup
  fill
  title="Sources intégrées"
  description="{data.builtin.filter(enabled).length}/{data.builtin.length} actives. Désactivée, une source n'est plus reconnue dans les noms."
>
  <div class="items">
    {#each data.builtin.filter((b) => match(b.label, b.aliases)) as b (b.label)}
      {@const on = enabled(b)}
      <div class="item" class:item--off={!on}>
        <div class="item-head">
          <strong class="item-label font-mono">{b.label}</strong>
          <Switch
            checked={on}
            disabled={busy}
            label={on ? `Désactiver ${b.label}` : `Activer ${b.label}`}
            onchange={(v) => run("set_source_enabled", { label: b.label, enabled: v })}
          />
        </div>
        <div class="chips">
          {#each b.aliases as a (a)}<span class="chip font-mono">{a}</span>{/each}
          {#each userAliases(b.label) as a (a)}
            <span class="chip chip--custom font-mono">{a}<Button variant="ghost" class="btn-chip-x btn-del" aria-label="Retirer {a}" title="Retirer" onclick={() => removeAlias(b.label, a)} disabled={busy}><X class="ico-sm" /></Button></span>
          {/each}
        </div>
        <Field
          size="sm"
          mono
          class="w-full"
          placeholder="Ajouter un alias"
          aria-label="Ajouter un alias à {b.label}"
          bind:value={aliasDraft[b.label]}
          disabled={busy}
          onkeydown={(e) => e.key === "Enter" && addAlias(b.label)}
        />
      </div>
    {/each}
  </div>
</SettingGroup>
</div>
</div>

<style>
  .sl { height: 100%; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); gap: var(--sp-5) var(--sp-7); }
  .sl-search { grid-column: 1 / -1; }
  .sl-col { min-height: 0; min-width: 0; display: flex; flex-direction: column; gap: var(--win-gap, var(--sp-7)); }
  @container win (max-width: 1000px) { .sl { grid-template-columns: minmax(0, 1fr); grid-template-rows: none; height: auto; } }
  .add { display: flex; flex-direction: column; gap: var(--sp-4); }
  .row { display: flex; flex-wrap: wrap; gap: var(--sp-4); }
  .search-wrap { position: relative; }
  .search-wrap :global(.ctl-input) { padding-left: 30px; }
  :global(.search-icon) {
    position: absolute;
    left: 11px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--color-subtext2);
    pointer-events: none;
  }

  /* ── Lignes ────────────────────────────────────────────────────────────── */
  .items { display: flex; flex-direction: column; }
  /* Listes pleine hauteur (comme .builtin-box d'ExclusionList) : la section défile en place. */
  .item {
    display: flex;
    flex-direction: column;
    gap: var(--sp-4);
    padding: var(--sp-4) var(--sp-6);
    transition: opacity calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .item + .item { border-top: 1px solid var(--color-border); }
  .item--off .item-label { color: var(--color-subtext); }
  .item-head { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); }
  .item-label { font-size: var(--fs-sm); font-weight: 600; }

  /* ── Alias ─────────────────────────────────────────────────────────────── */
  .chips { display: flex; flex-wrap: wrap; gap: var(--sp-3); }
  .chips:empty { display: none; }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-1) var(--sp-4);
    border-radius: var(--r-ctl);
    border: 1px solid var(--color-border2);
    background: var(--color-field);
    color: var(--color-subtext);
    font-size: var(--fs-xs);
  }
  .chip--custom { padding: var(--sp-1) var(--sp-2) var(--sp-1) var(--sp-4); color: var(--color-text); background: var(--color-muted); }
</style>

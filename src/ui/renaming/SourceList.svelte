<script lang="ts" module>
  import { Button, Field, Note, Switch, SearchField } from "#components/base";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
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
  import { X } from "@lucide/svelte";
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

  const customShown = $derived(data.custom.filter((c) => match(c.label, c.aliases)));
  const builtinShown = $derived(data.builtin.filter((b) => match(b.label, [...b.aliases, ...(data.aliases[key(b.label)] ?? [])])));

  const split = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

  async function addSource() {
    if (await run("add_custom_source", { label: newLabel, aliases: split(newAliases) })) {
      newLabel = "";
      newAliases = "";
    }
  }

  /** Source cherchée en vain : ajoutée sous ce libellé. */
  async function addFound() {
    if (await run("add_custom_source", { label: filter.trim(), aliases: [] })) filter = "";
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

<!-- Deux panneaux égaux : vos sources (ajout, liste) et les sources intégrées ; la recherche agit sur les deux listes, qui
     défilent chacune dans leur panneau. -->
<ServiceGrid>
<ServicePanel title="Vos sources" note="Plusieurs graphies reconnues, un seul libellé écrit. « WEB-HR » reconnaît aussi WEB.HR, WEB HR et WEBHR.">
  {#snippet actions()}{#if data.custom.length}<span class="count">{data.custom.length} ajoutée{data.custom.length > 1 ? "s" : ""}</span>{/if}{/snippet}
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
    <Button onclick={addSource} disabled={busy || !newLabel.trim()}>Ajouter</Button>
  </div>
  {#if error}<Note tone="warn">{error}</Note>{/if}
  {#if data.custom.length === 0}
    <p class="none">Rien d'ajouté. Ajoutez ici les sources que RenCodeX ne reconnaît pas.</p>
  {:else if customShown.length === 0}
    <p class="none">Aucune de vos sources pour « {filter} ».</p>
  {:else}
    <div class="items items--mine" use:listAnimate>
      {#each customShown as c (c.label)}
        <div class="item">
          <div class="item-head">
            <strong class="item-label">{c.label}</strong>
            <Button variant="secondary" size="sm" class="btn-del" onclick={() => removeSource(c)} disabled={busy}>Supprimer</Button>
          </div>
          <div class="chips">
            {#each c.aliases as a (a)}
              <span class="chip chip--custom">{a}<Button variant="ghost" class="btn-chip-x btn-del" aria-label="Retirer {a}" title="Retirer" onclick={() => removeAlias(c.label, a, c)} disabled={busy}><X class="ico-sm" /></Button></span>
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
  {/if}
</ServicePanel>
<ServicePanel title="Sources intégrées" note="Désactivée, une source n'est plus reconnue dans les noms.">
  {#snippet actions()}<span class="count">{data.builtin.filter(enabled).length === data.builtin.length ? `${data.builtin.length} sources` : `${data.builtin.filter(enabled).length} sur ${data.builtin.length}`}</span>{/snippet}
  <div class="find"><SearchField mono hotkey placeholder="Chercher une source : est-elle déjà reconnue ?" label="Chercher une source" bind:value={filter} /></div>
  {#if builtinShown.length === 0}
    <div class="empty">
      <span>« {filter.trim()} » n'est pas intégrée.</span>
      {#if customShown.length === 0}<Button disabled={busy} onclick={() => void addFound()}>Ajouter à vos sources</Button>{:else}<span>Elle est déjà dans vos sources.</span>{/if}
    </div>
  {/if}
  <div class="items items--builtin">
    {#each builtinShown as b (b.label)}
      {@const on = enabled(b)}
      <div class="item item--line" class:item--off={!on}>
        <div class="item-head">
          <Switch
            checked={on}
            disabled={busy}
            label={on ? `Désactiver ${b.label}` : `Activer ${b.label}`}
            onchange={(v) => run("set_source_enabled", { label: b.label, enabled: v })}
          />
          <strong class="item-label">{b.label}</strong>
        </div>
        <div class="chips">
          {#each b.aliases as a (a)}<span class="chip">{a}</span>{/each}
          {#each userAliases(b.label) as a (a)}
            <span class="chip chip--custom">{a}<Button variant="ghost" class="btn-chip-x btn-del" aria-label="Retirer {a}" title="Retirer" onclick={() => removeAlias(b.label, a)} disabled={busy}><X class="ico-sm" /></Button></span>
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
</ServicePanel>
</ServiceGrid>

<style>
  .count { font-size: var(--fs-xs); color: var(--color-subtext); }
  .empty { flex: 1 1 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--sp-4); font-size: var(--fs-body-lg); color: var(--color-subtext); }
  .none { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .row, .find { display: flex; flex-wrap: wrap; gap: var(--sp-4); margin-top: var(--sp-4); padding: var(--sp-5) 0; border-top: 1px solid var(--color-border); }
  .find :global(> *) { flex: 1 1 0; }

  /* ── Lignes ────────────────────────────────────────────────────────────── */
  .items { display: flex; flex-direction: column; flex: 1 1 0; overflow-y: auto; }
  .items--mine { min-height: calc(var(--ctl-h-lg) * 4); }
  .items--builtin { min-height: calc(var(--ctl-h-lg) * 6); }
  .item {
    display: flex;
    flex-direction: column;
    gap: var(--sp-4);
    padding: var(--sp-5) var(--sp-4) var(--sp-5) 0;
    transition: opacity calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .item + .item { border-top: 1px solid var(--row-line); }
  /* Source intégrée : interrupteur et nom, graphies, ajout d'un alias, sur une ligne. */
  .item--line { display: grid; grid-template-columns: calc(var(--ctl-h-lg) * 3.5) minmax(0, 1fr) calc(var(--ctl-h-lg) * 4); align-items: center; }
  .item--line .item-head { justify-content: flex-start; }
  @container win (max-width: 660px) { .item--line { grid-template-columns: minmax(0, 1fr); } }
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

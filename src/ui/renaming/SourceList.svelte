<script lang="ts" module>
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

  const removeAlias = (label: string, alias: string, custom?: SourceDef) =>
    run("set_source_aliases", {
      label,
      aliases: userAliases(label, custom).filter((a) => a !== alias),
    });
</script>

<div class="sources">
  <input class="filter" type="search" data-search-field placeholder="Filtrer les sources…" bind:value={filter} />
  {#if error}<p class="error" role="alert">{error}</p>{/if}

  <section>
    <h4>Nouvelle source</h4>
    <div class="row">
      <input placeholder="Libellé (ex : WEB-HR)" maxlength="20" bind:value={newLabel} disabled={busy} />
      <input placeholder="Alias, séparés par des virgules" bind:value={newAliases} disabled={busy} />
      <button onclick={addSource} disabled={busy || !newLabel.trim()}>Ajouter</button>
    </div>
    <p class="hint">
      Plusieurs graphies en entrée, un seul libellé en sortie. « WEB-HR » reconnaît aussi
      WEB.HR, WEB HR et WEBHR.
    </p>
  </section>

  {#if data.custom.length}
    <section>
      <h4>Sources personnalisées</h4>
      {#each data.custom.filter((c) => match(c.label, c.aliases)) as c (c.label)}
        <div class="card">
          <div class="head">
            <strong>{c.label}</strong>
            <button onclick={() => run("remove_custom_source", { label: c.label })} disabled={busy}>Supprimer</button>
          </div>
          <div class="chips">
            {#each c.aliases as a}
              <span class="chip">{a}<button aria-label="Retirer {a}" onclick={() => removeAlias(c.label, a, c)} disabled={busy}>×</button></span>
            {/each}
          </div>
          <input placeholder="Ajouter un alias" bind:value={aliasDraft[c.label]} disabled={busy}
            onkeydown={(e) => e.key === "Enter" && addAlias(c.label, c)} />
        </div>
      {/each}
    </section>
  {/if}

  <section>
    <h4>Sources intégrées</h4>
    {#each data.builtin.filter((b) => match(b.label, b.aliases)) as b (b.label)}
      <div class="card" class:off={!enabled(b)}>
        <div class="head">
          <strong>{b.label}</strong>
          <label>
            <input type="checkbox" checked={enabled(b)} disabled={busy}
              onchange={(e) => run("set_source_enabled", { label: b.label, enabled: e.currentTarget.checked })} />
            Activée
          </label>
        </div>
        <div class="chips">
          {#each b.aliases as a}<span class="chip ro">{a}</span>{/each}
          {#each userAliases(b.label) as a}
            <span class="chip">{a}<button aria-label="Retirer {a}" onclick={() => removeAlias(b.label, a)} disabled={busy}>×</button></span>
          {/each}
        </div>
        <input placeholder="Ajouter un alias" bind:value={aliasDraft[b.label]} disabled={busy}
          onkeydown={(e) => e.key === "Enter" && addAlias(b.label)} />
      </div>
    {/each}
  </section>
</div>

<style>
  .sources { display: flex; flex-direction: column; gap: 1rem; }
  .row { display: flex; gap: 0.5rem; }
  .row input { flex: 1; }
  .card { border: 1px solid var(--border, #8884); border-radius: 8px; padding: 0.6rem 0.8rem; margin-bottom: 0.5rem; display: flex; flex-direction: column; gap: 0.4rem; }
  .card.off { opacity: 0.55; }
  .head { display: flex; justify-content: space-between; align-items: center; }
  .chips { display: flex; flex-wrap: wrap; gap: 0.3rem; }
  .chip { border: 1px solid var(--border, #8886); border-radius: 999px; padding: 0 0.6rem; font-size: 0.85em; display: inline-flex; gap: 0.3rem; align-items: center; }
  .chip.ro { opacity: 0.7; }
  .chip button { border: 0; background: none; cursor: pointer; padding: 0; }
  .hint { font-size: 0.85em; opacity: 0.7; margin: 0.3rem 0 0; }
  .error { color: var(--color-danger); margin: 0; }
</style>
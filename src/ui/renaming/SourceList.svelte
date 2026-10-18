<script lang="ts" module>
  import { listAnimate } from "$lib/actions/listAnimate";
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
  <section class="card">
    <div class="card-title">Nouvelle source</div>
    <div class="row">
      <input class="sel" placeholder="Libellé (ex : WEB-HR)" maxlength="20" bind:value={newLabel} disabled={busy}
        onkeydown={(e) => e.key === "Enter" && newLabel.trim() && addSource()} />
      <input class="sel" placeholder="Alias, séparés par des virgules" bind:value={newAliases} disabled={busy}
        onkeydown={(e) => e.key === "Enter" && newLabel.trim() && addSource()} />
      <button type="button" class="btn btn--accent" onclick={addSource} disabled={busy || !newLabel.trim()}>Ajouter</button>
    </div>
    {#if error}<p class="hint hint--error" role="alert">{error}</p>{/if}
    <p class="hint">
      Plusieurs graphies en entrée, un seul libellé en sortie. « WEB-HR » reconnaît aussi
      WEB.HR, WEB HR et WEBHR.
    </p>
  </section>

  <div class="search-wrap">
    <Search class="ico-sm search-icon" />
    <input class="sel sel--search" type="search" data-search-field placeholder="Filtrer les sources…" bind:value={filter} />
  </div>

  {#if data.custom.length}
    <section class="card">
      <div class="card-title">Sources personnalisées <span class="count">{data.custom.length}</span></div>
      <div class="items" use:listAnimate>
        {#each data.custom.filter((c) => match(c.label, c.aliases)) as c (c.label)}
          <div class="item">
            <div class="item-head">
              <strong class="item-label">{c.label}</strong>
              <button type="button" class="btn btn--ghost btn--tiny" onclick={() => run("remove_custom_source", { label: c.label })} disabled={busy}>Supprimer</button>
            </div>
            <div class="chips">
              {#each c.aliases as a}
                <span class="chip chip--custom">{a}<button type="button" class="chip-remove" aria-label="Retirer {a}" onclick={() => removeAlias(c.label, a, c)} disabled={busy}><X class="ico-sm" /></button></span>
              {/each}
            </div>
            <input class="sel sel--sm" placeholder="Ajouter un alias" bind:value={aliasDraft[c.label]} disabled={busy}
              onkeydown={(e) => e.key === "Enter" && addAlias(c.label, c)} />
          </div>
        {/each}
      </div>
    </section>
  {/if}

  <section class="card">
    <div class="card-title">
      Sources intégrées
      <span class="count">{data.builtin.filter(enabled).length}/{data.builtin.length}</span>
    </div>
    <div class="items">
      {#each data.builtin.filter((b) => match(b.label, b.aliases)) as b (b.label)}
        {@const on = enabled(b)}
        <div class="item" class:item--off={!on}>
          <div class="item-head">
            <strong class="item-label">{b.label}</strong>
            <button
              type="button"
              class="switch"
              class:switch--on={on}
              role="switch"
              aria-checked={on}
              aria-label={on ? `Désactiver ${b.label}` : `Activer ${b.label}`}
              disabled={busy}
              onclick={() => run("set_source_enabled", { label: b.label, enabled: !on })}
            >
              <span class="switch-knob"></span>
            </button>
          </div>
          <div class="chips">
            {#each b.aliases as a}<span class="chip">{a}</span>{/each}
            {#each userAliases(b.label) as a}
              <span class="chip chip--custom">{a}<button type="button" class="chip-remove" aria-label="Retirer {a}" onclick={() => removeAlias(b.label, a)} disabled={busy}><X class="ico-sm" /></button></span>
            {/each}
          </div>
          <input class="sel sel--sm" placeholder="Ajouter un alias" bind:value={aliasDraft[b.label]} disabled={busy}
            onkeydown={(e) => e.key === "Enter" && addAlias(b.label)} />
        </div>
      {/each}
    </div>
  </section>
</div>

<style>
  .sources {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  /* ── Cartes ────────────────────────────────────────────────────────────── */
  .card {
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .card-title {
    display: flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    color: var(--color-subtext);
  }
  .count {
    font-size: var(--fs-2xs);
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--color-panel2);
    color: var(--color-subtext);
    border: 1px solid var(--color-border);
    font-weight: 400;
  }
  .hint {
    margin: 0;
    font-size: var(--fs-xs);
    line-height: 1.55;
    color: var(--color-subtext);
    opacity: 0.85;
    max-width: 64ch;
  }
  .hint--error {
    color: var(--color-danger);
    opacity: 1;
  }
  :global(.ico-sm) {
    width: 12px;
    height: 12px;
    flex-shrink: 0;
  }

  /* ── Champs & boutons ──────────────────────────────────────────────────── */
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .row .sel {
    flex: 1 1 160px;
  }
  .sel {
    min-width: 0;
    background: var(--color-surface);
    color: var(--color-text);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-xs);
    padding: 7px 10px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-sm);
    box-sizing: border-box;
    transition:
      border-color calc(0.12s * var(--motion-scale, 1)),
      box-shadow calc(0.12s * var(--motion-scale, 1));
  }
  .sel::placeholder {
    color: var(--color-subtext2);
  }
  .sel:hover:not(:disabled) {
    border-color: var(--color-subtext);
  }
  .sel:focus-visible {
    outline: none;
    border-color: var(--color-accent);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-accent) 22%, transparent);
  }
  .sel:disabled {
    opacity: 0.6;
  }
  .sel--sm {
    padding: 4px 8px;
    font-size: var(--fs-xs);
    width: 100%;
  }
  .search-wrap {
    position: relative;
  }
  :global(.search-icon) {
    position: absolute;
    left: 11px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--color-subtext2);
    pointer-events: none;
  }
  .sel--search {
    width: 100%;
    padding-left: 30px;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 600;
    letter-spacing: 0.04em;
    padding: 6px 11px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-text);
    cursor: pointer;
    white-space: nowrap;
    transition: all calc(0.12s * var(--motion-scale, 1));
  }
  .btn:hover:not(:disabled) {
    border-color: var(--color-subtext);
  }
  .btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }
  .btn--ghost {
    background: transparent;
    color: var(--color-subtext);
  }
  .btn--tiny {
    padding: 3px 8px;
  }
  .btn--accent {
    background: var(--color-accent);
    border-color: var(--color-accent);
    color: var(--color-on-accent);
  }
  .btn--accent:hover:not(:disabled) {
    opacity: 0.88;
  }

  /* ── Lignes ────────────────────────────────────────────────────────────── */
  .items {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .item {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 9px 10px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    transition:
      border-color calc(0.12s * var(--motion-scale, 1)),
      opacity calc(0.12s * var(--motion-scale, 1));
  }
  .item:hover {
    border-color: var(--color-subtext);
  }
  .item--off {
    opacity: 0.5;
  }
  .item-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .item-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-sm);
    font-weight: 700;
  }

  .switch {
    position: relative;
    width: 28px;
    height: 16px;
    flex-shrink: 0;
    padding: 0;
    cursor: pointer;
    border-radius: 999px;
    border: 1px solid var(--color-border);
    background: var(--color-panel2);
    transition:
      background calc(0.15s * var(--motion-scale, 1)),
      border-color calc(0.15s * var(--motion-scale, 1));
  }
  .switch:disabled {
    cursor: default;
  }
  .switch-knob {
    position: absolute;
    top: 1px;
    left: 1px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--color-subtext);
    transition:
      transform calc(0.15s * var(--motion-scale, 1)),
      background calc(0.15s * var(--motion-scale, 1));
  }
  .switch--on {
    background: var(--color-accent);
    border-color: var(--color-accent);
  }
  .switch--on .switch-knob {
    transform: translateX(12px);
    background: var(--color-on-accent);
  }

  /* ── Alias ─────────────────────────────────────────────────────────────── */
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chips:empty {
    display: none;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px;
    border-radius: var(--r-ctl);
    border: 1px solid var(--color-border);
    background: var(--color-panel);
    color: var(--color-subtext);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
  }
  .chip--custom {
    padding: 3px 4px 3px 10px;
    color: var(--color-text);
    background: var(--color-panel2);
    border-color: var(--color-subtext);
  }
  .chip-remove {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    padding: 0;
    border-radius: 50%;
    border: none;
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    transition: all calc(0.1s * var(--motion-scale, 1));
  }
  .chip-remove:hover:not(:disabled) {
    color: var(--color-danger);
    background: color-mix(in srgb, var(--color-danger) 12%, transparent);
  }
  .chip-remove:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .switch:focus-visible,
  .chip-remove:focus-visible,
  .btn:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-accent) 30%, transparent);
  }
</style>

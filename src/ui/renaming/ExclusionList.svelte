<script lang="ts" module>
  import { listAnimate } from "$lib/actions/listAnimate";
  export type Segment = { text: string; removed?: boolean };

  export type ExclusionConfig = {
    /** « groupe » / « tag » / « provider » (masculin dans les trois cas) */
    singular: string;
    plural: string;
    placeholder: string;
    maxLen: number;
    /** Règle principale : où et comment l'élément est retiré. */
    rule: string;
    /** Précision facultative (ex : cas qui ne matchent pas). */
    note?: string;
    /** Exemple avant / après. Les segments `removed` sont mis en évidence. */
    example: { before: Segment[]; after: string };
    addCmd: string;
    removeCmd: string;
    /** Absent = liste intégrée en lecture seule. */
    toggleCmd?: string;
    /** Retire les délimiteurs [ ] ( ) { } dans le toast (groupes). */
    stripBrackets?: boolean;
  };
</script>

<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { toasts } from "$lib/stores/app/toasts.svelte";
  import { Plus, X, Search, Lock, Check, ArrowRight } from "@lucide/svelte";

  let {
    config,
    builtin,
    custom = $bindable([]),
    disabled = $bindable([]),
  }: {
    config: ExclusionConfig;
    builtin: string[];
    custom: string[];
    disabled?: string[];
  } = $props();

  let input = $state("");
  let error = $state("");
  let busy = $state(false);
  let filter = $state("");

  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  let toggleable = $derived(!!config.toggleCmd);
  let disabledSet = $derived(new Set(disabled));

  // La liste intégrée contient des variantes de casse (« KOGi » / « KOGI »,
  // « MULTI » / « MULTi »…) qui partagent la même clé côté Rust : un seul
  // chip par nom (insensible à la casse) suffit à l'écran.
  let uniqueBuiltin = $derived.by(() => {
    const seen = new Set<string>();
    return builtin.filter((b) => {
      const k = b.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  });

  let displayBuiltin = $derived.by(() => {
    const q = filter.trim().toLowerCase();
    return q
      ? uniqueBuiltin.filter((b) => b.toLowerCase().includes(q))
      : uniqueBuiltin;
  });

  let activeCount = $derived(uniqueBuiltin.length - disabledSet.size);

  async function add() {
    if (busy) return;
    const name = input.trim();
    if (!name) {
      error = `Saisissez un ${config.singular}.`;
      return;
    }
    busy = true;
    error = "";
    try {
      custom = await invoke<string[]>(config.addCmd, { name });
      input = "";
      const shown = config.stripBrackets
        ? name.replace(/^[\[({]|[\])}]$/g, "").trim()
        : name;
      toasts.success(`${cap(config.singular)} « ${shown} » ajouté`);
    } catch (e) {
      // Le backend renvoie un message lisible (doublon, nom invalide…)
      error = String(e);
    } finally {
      busy = false;
    }
  }

  async function remove(name: string) {
    if (busy) return;
    busy = true;
    try {
      custom = await invoke<string[]>(config.removeCmd, { name });
    } catch (e) {
      toasts.fail(e, { title: "Suppression impossible" });
    } finally {
      busy = false;
    }
  }

  async function toggle(name: string) {
    if (busy || !config.toggleCmd) return;
    busy = true;
    try {
      const enabled = disabledSet.has(name.toLowerCase());
      disabled = await invoke<string[]>(config.toggleCmd, { name, enabled });
    } catch (e) {
      toasts.fail(e, { title: "Modification impossible" });
    } finally {
      busy = false;
    }
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      add();
    }
  }
</script>

<div class="stack">
  <!-- ── Comment ça marche ─────────────────────────────────────────────────── -->
  <section class="card">
    <div class="card-title">Comment ça marche</div>
    <p class="how-rule">{config.rule}</p>
    <div class="how-example" aria-label="Exemple avant et après nettoyage">
      <code class="ex ex--before">
        {#each config.example.before as seg}
          {#if seg.removed}<span class="ex-removed">{seg.text}</span>{:else}{seg.text}{/if}
        {/each}
      </code>
      <ArrowRight class="ico how-arrow" />
      <code class="ex ex--after">{config.example.after}</code>
    </div>
    {#if config.note}
      <p class="hint">{config.note}</p>
    {/if}
  </section>

  <!-- ── Ajout ─────────────────────────────────────────────────────────────── -->
  <section class="card">
    <div class="card-title">Ajouter un {config.singular}</div>
    <div class="add-row">
      <input
        type="text"
        class="sel"
        class:sel--error={!!error}
        bind:value={input}
        oninput={() => (error = "")}
        onkeydown={onKeydown}
        maxlength={config.maxLen + 2}
        placeholder={config.placeholder}
        aria-label={`Ajouter un ${config.singular}`}
        aria-invalid={!!error}
        disabled={busy}
      />
      <button
        type="button"
        class="btn btn--accent"
        onclick={add}
        disabled={busy || !input.trim()}
      >
        <Plus class="ico-sm" /> Ajouter
      </button>
    </div>
    <p class={error ? "hint hint--error" : "hint"} role={error ? "alert" : undefined}>
      {error || "Insensible à la casse. S'applique aux fichiers ajoutés ensuite."}
    </p>
  </section>

  <!-- ── Ajouts de l'utilisateur ───────────────────────────────────────────── -->
  <section class="card">
    <div class="card-title">
      Vos {config.plural} <span class="count">{custom.length}</span>
    </div>
    {#if custom.length === 0}
      <div class="callout">
        Aucun {config.singular} ajouté. Ajoutez ci-dessus ceux qui restent collés
        au titre.
      </div>
    {:else}
      <ul class="chip-list" use:listAnimate>
        {#each custom as c (c)}
          <li class="chip chip--custom">
            <span>{c}</span>
            <button
              type="button"
              class="chip-remove"
              onclick={() => remove(c)}
              disabled={busy}
              aria-label={`Supprimer ${c}`}
              title="Supprimer"
            >
              <X class="ico-sm" />
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <!-- ── Liste intégrée ────────────────────────────────────────────────────── -->
  <section class="card">
    <div class="card-head">
      <div class="card-title">
        {cap(config.plural)} intégrés
        <span class="count">
          {toggleable ? `${activeCount}/${uniqueBuiltin.length}` : uniqueBuiltin.length}
        </span>
      </div>
      {#if !toggleable}
        <span class="note"><Lock class="ico-sm inline-icon" /> Toujours retirés, non modifiable</span>
      {/if}
    </div>

    {#if toggleable}
      <div class="legend">
        <span class="legend-item">
          <span class="chip chip--toggle chip--sample"><Check class="ico-sm" />ABC</span>
          Retiré du titre
        </span>
        <span class="legend-item">
          <span class="chip chip--toggle chip--off chip--sample">ABC</span>
          Conservé dans le titre
        </span>
        <span class="legend-hint">Cliquez sur un élément pour basculer.</span>
      </div>
    {/if}

    <div class="search-wrap">
      <Search class="ico-sm search-icon" />
      <input
        type="text"
        class="sel sel--search"
        data-search-field
        bind:value={filter}
        placeholder="Filtrer la liste…"
        aria-label={`Filtrer les ${config.plural} intégrés`}
      />
    </div>

    <div class="builtin-box">
      {#if displayBuiltin.length === 0}
        <div class="empty">Aucun résultat pour « {filter} ».</div>
      {:else}
        <ul class="chip-list">
          {#each displayBuiltin as b (b.toLowerCase())}
            {#if toggleable}
              {@const off = disabledSet.has(b.toLowerCase())}
              <li>
                <button
                  type="button"
                  class="chip chip--toggle"
                  class:chip--off={off}
                  onclick={() => toggle(b)}
                  disabled={busy}
                  aria-pressed={!off}
                  title={off
                    ? "Conservé dans le titre. Cliquez pour le retirer à nouveau."
                    : "Retiré du titre. Cliquez pour le conserver."}
                >
                  {#if !off}<Check class="ico-sm" />{/if}
                  {b}
                </button>
              </li>
            {:else}
              <li class="chip">{b}</li>
            {/if}
          {/each}
        </ul>
      {/if}
    </div>

    {#if filter.trim()}
      <p class="hint">
        {displayBuiltin.length} résultat{displayBuiltin.length > 1 ? "s" : ""}
      </p>
    {:else if toggleable && disabled.length > 0}
      <p class="hint">
        {disabled.length}
        {config.singular}{disabled.length > 1 ? "s" : ""} intégré{disabled.length > 1 ? "s" : ""}
        conservé{disabled.length > 1 ? "s" : ""} dans le titre.
      </p>
    {/if}
  </section>
</div>

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  code {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-text);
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
  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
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
  .note {
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    white-space: nowrap;
  }
  :global(.inline-icon) {
    display: inline;
    vertical-align: -1px;
    margin-right: 2px;
  }
  :global(.ico) {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
  }
  :global(.ico-sm) {
    width: 12px;
    height: 12px;
    flex-shrink: 0;
  }

  /* ── Comment ça marche ─────────────────────────────────────────────────── */
  .how-rule {
    margin: 0;
    font-size: var(--fs-xs);
    line-height: 1.55;
    color: var(--color-text);
  }
  .how-example {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }
  .ex {
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    word-break: break-all;
  }
  .ex-removed {
    text-decoration: line-through;
    color: var(--color-danger);
    background: color-mix(in srgb, var(--color-danger) 14%, transparent);
    border-radius: 3px;
    padding: 0 2px;
  }
  :global(.how-arrow) {
    color: var(--color-subtext2);
  }

  /* ── Champs & boutons ──────────────────────────────────────────────────── */
  .add-row {
    display: flex;
    gap: 8px;
  }
  .sel {
    flex: 1;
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
  .sel--error,
  .sel--error:hover:not(:disabled) {
    border-color: var(--color-danger);
  }
  .sel:disabled {
    opacity: 0.6;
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
  .btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }
  .btn--accent {
    background: var(--color-accent);
    border-color: var(--color-accent);
    color: var(--color-on-accent);
  }
  .btn--accent:hover:not(:disabled) {
    opacity: 0.88;
  }

  /* ── Chips ─────────────────────────────────────────────────────────────── */
  .chip-list {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px;
    border-radius: var(--r-ctl);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    user-select: text;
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

  /* Actif = retiré du titre (coche), désactivé = conservé (pointillé). */
  .chip--toggle {
    cursor: pointer;
    color: var(--color-text);
    background: var(--color-panel2);
    border-color: var(--color-subtext);
    transition: all calc(0.1s * var(--motion-scale, 1));
  }
  .chip--toggle:hover:not(:disabled) {
    border-color: var(--color-accent);
  }
  .chip--toggle:disabled {
    cursor: default;
  }
  .chip--toggle:focus-visible,
  .chip-remove:focus-visible,
  .btn:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-accent) 30%, transparent);
  }
  .chip--off {
    color: var(--color-subtext);
    border-style: dashed;
    border-color: var(--color-border);
    background: transparent;
  }
  .chip--off:hover:not(:disabled) {
    border-color: var(--color-subtext);
    color: var(--color-text);
  }
  .chip--sample {
    cursor: default;
    pointer-events: none;
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 16px;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .legend-item {
    display: inline-flex;
    align-items: center;
    gap: 7px;
  }
  .legend-hint {
    color: var(--color-subtext2);
  }

  /* ── Liste intégrée ────────────────────────────────────────────────────── */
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
  .builtin-box {
    max-height: 280px;
    overflow-y: auto;
    padding: 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    scrollbar-width: thin;
    scrollbar-color: var(--color-border) transparent;
  }
  .empty {
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    text-align: center;
    padding: 12px 0;
  }
  .callout {
    padding: 10px 12px;
    border-radius: var(--radius-sm);
    border: 1px dashed var(--color-border);
    background: var(--color-surface);
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    line-height: 1.55;
  }
</style>

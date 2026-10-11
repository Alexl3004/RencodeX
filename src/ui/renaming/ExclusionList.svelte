<script lang="ts" module>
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

<!-- ── Comment ça marche ─────────────────────────────────────────────────── -->
<div class="how">
  <p class="how-rule">{config.rule}</p>
  <div class="how-example" aria-label="Exemple avant et après nettoyage">
    <code class="ex ex--before">
      {#each config.example.before as seg}
        {#if seg.removed}<span class="ex-removed">{seg.text}</span>{:else}{seg.text}{/if}
      {/each}
    </code>
    <ArrowRight class="w-3.5 h-3.5 how-arrow" />
    <code class="ex ex--after">{config.example.after}</code>
  </div>
  {#if config.note}
    <p class="how-note">{config.note}</p>
  {/if}
</div>

<!-- ── Ajout ─────────────────────────────────────────────────────────────── -->
<div class="block">
  <h3 class="block-title">Ajouter un {config.singular}</h3>
  <div class="add-row">
    <input
      type="text"
      class="text-input"
      class:text-input--error={!!error}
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
      class="add-btn"
      onclick={add}
      disabled={busy || !input.trim()}
    >
      <Plus class="w-3.5 h-3.5" />
      Ajouter
    </button>
  </div>
  <p class={error ? "msg msg--error" : "msg"} role={error ? "alert" : undefined}>
    {error || "Insensible à la casse. S'applique aux fichiers ajoutés ensuite."}
  </p>
</div>

<!-- ── Ajouts de l'utilisateur ───────────────────────────────────────────── -->
<div class="block">
  <h3 class="block-title">
    Vos {config.plural} <span class="count">{custom.length}</span>
  </h3>
  {#if custom.length === 0}
    <div class="callout">
      Aucun {config.singular} ajouté. Ajoutez ci-dessus ceux qui restent collés
      au titre.
    </div>
  {:else}
    <ul class="chip-list">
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
            <X class="w-3 h-3" />
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<!-- ── Liste intégrée ────────────────────────────────────────────────────── -->
<div class="block">
  <div class="block-head">
    <h3 class="block-title">
      {cap(config.plural)} intégrés
      <span class="count">
        {toggleable ? `${activeCount}/${uniqueBuiltin.length}` : uniqueBuiltin.length}
      </span>
    </h3>
    {#if !toggleable}
      <span class="note"><Lock class="w-3 h-3 inline-icon" /> Toujours retirés, non modifiable</span>
    {/if}
  </div>

  {#if toggleable}
    <div class="legend">
      <span class="legend-item">
        <span class="chip chip--toggle chip--sample"><Check class="w-3 h-3" />ABC</span>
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
    <Search class="w-3 h-3 search-icon" />
    <input
      type="text"
      class="text-input text-input--search"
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
                {#if !off}<Check class="w-3 h-3" />{/if}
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
    <p class="msg">
      {displayBuiltin.length} résultat{displayBuiltin.length > 1 ? "s" : ""}
    </p>
  {:else if toggleable && disabled.length > 0}
    <p class="msg">
      {disabled.length}
      {config.singular}{disabled.length > 1 ? "s" : ""} intégré{disabled.length > 1 ? "s" : ""}
      conservé{disabled.length > 1 ? "s" : ""} dans le titre.
    </p>
  {/if}
</div>

<style>
  code {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-text);
  }

  /* ── Comment ça marche ── */
  .how {
    padding: 14px 16px;
    margin-bottom: 24px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-panel);
  }
  .how-rule {
    margin: 0 0 10px;
    font-size: var(--fs-sm);
    line-height: 1.5;
    color: var(--color-text);
  }
  .how-example {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }
  .ex {
    padding: 5px 9px;
    border-radius: var(--radius-sm);
    background: var(--color-panel2);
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
    flex-shrink: 0;
  }
  .how-note {
    margin: 10px 0 0;
    font-size: var(--fs-xs);
    line-height: 1.5;
    color: var(--color-subtext);
  }

  /* ── Blocs ── */
  .block {
    margin-bottom: 26px;
  }
  .block-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  .block-title {
    margin: 0 0 10px;
    font-size: var(--fs-sm);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.01em;
  }
  .note {
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
    white-space: nowrap;
  }
  :global(.inline-icon) {
    display: inline;
    vertical-align: -1px;
    margin-right: 2px;
  }
  .count {
    display: inline-block;
    margin-left: 4px;
    padding: 0 6px;
    border-radius: var(--radius-full);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    color: var(--color-subtext);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 400;
    line-height: 15px;
  }

  /* ── Ajout ── */
  .add-row {
    display: flex;
    gap: 8px;
  }
  .text-input {
    flex: 1;
    min-width: 0;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-sm);
    padding: 10px 12px;
    border-radius: var(--radius-sm);
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    color: var(--color-text);
    outline: none;
    transition: border-color calc(0.15s * var(--motion-scale, 1));
    box-sizing: border-box;
  }
  .text-input:focus {
    border-color: var(--color-accent);
  }
  .text-input::placeholder {
    color: var(--color-subtext2);
  }
  .text-input--error {
    border-color: var(--color-danger);
  }
  .text-input:disabled {
    opacity: 0.6;
  }
  .add-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0 14px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 12%, var(--color-panel));
    color: var(--color-text);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    cursor: pointer;
    white-space: nowrap;
    transition: background calc(0.12s * var(--motion-scale, 1)), opacity calc(0.12s * var(--motion-scale, 1));
  }
  .add-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-accent) 22%, var(--color-panel));
  }
  .add-btn:disabled {
    opacity: 0.4;
    cursor: default;
    border-color: var(--color-border);
    background: var(--color-panel);
  }
  .msg {
    margin: 8px 0 0;
    font-size: var(--fs-xs);
    line-height: 1.5;
    color: var(--color-subtext);
  }
  .msg--error {
    color: var(--color-danger);
  }

  /* ── Chips ── */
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
    padding: 4px 9px;
    border-radius: var(--radius-full);
    border: 1px solid var(--color-border);
    background: var(--color-panel);
    color: var(--color-subtext);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    user-select: text;
  }
  .chip--custom {
    padding: 4px 4px 4px 10px;
    color: var(--color-text);
    border-color: color-mix(in srgb, var(--color-accent) 35%, var(--color-border));
    background: color-mix(in srgb, var(--color-accent) 7%, var(--color-panel));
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
    transition: background calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
  }
  .chip-remove:hover:not(:disabled) {
    background: var(--color-danger);
    color: white;
  }
  .chip-remove:disabled {
    opacity: 0.4;
    cursor: default;
  }

  /* Chip basculable : actif = retiré du titre (accent + coche),
     désactivé = conservé (neutre, pointillé, sans rature). */
  .chip--toggle {
    cursor: pointer;
    color: var(--color-text);
    border-color: color-mix(in srgb, var(--color-accent) 40%, var(--color-border));
    background: color-mix(in srgb, var(--color-accent) 10%, var(--color-panel));
    transition: background calc(0.1s * var(--motion-scale, 1)), border-color calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
  }
  .chip--toggle:hover:not(:disabled) {
    border-color: var(--color-accent);
  }
  .chip--toggle:disabled {
    cursor: default;
  }
  .chip--toggle:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 1px;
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

  /* ── Légende ── */
  .legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 16px;
    margin-bottom: 10px;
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

  /* ── Liste intégrée ── */
  .search-wrap {
    position: relative;
    margin-bottom: 10px;
  }
  :global(.search-icon) {
    position: absolute;
    left: 11px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--color-subtext2);
    pointer-events: none;
  }
  .text-input--search {
    width: 100%;
    padding-left: 30px;
  }
  .builtin-box {
    max-height: 280px;
    overflow-y: auto;
    padding: 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-panel2);
  }
  .empty {
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    text-align: center;
    padding: 12px 0;
  }
  .callout {
    padding: 12px 14px;
    border-radius: var(--radius-sm);
    background: var(--color-panel);
    border: 1px dashed var(--color-border);
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    line-height: 1.5;
  }
</style>
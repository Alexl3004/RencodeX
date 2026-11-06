<script lang="ts" module>
  import { Button, Field, Note, SettingGroup } from "#components/base";
  import { listAnimate } from "#lib/actions/listAnimate";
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
    /** Retire les délimiteurs [ ] ( ) { } dans la ligne de journal (groupes). */
    stripBrackets?: boolean;
  };
</script>

<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { appLog, appLogFail } from "#lib/stores/app/appLog";
  import { Plus, X, Search, Check, ArrowRight } from "@lucide/svelte";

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
      appLog(`${cap(config.singular)} « ${shown} » ajouté`, "success");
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
      appLogFail(e, "Suppression impossible");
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
      appLogFail(e, "Modification impossible");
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

<!-- Fragment de groupes : à poser dans un <SettingPage>.
     « Ajouter » porte aussi l'explication (règle en description, exemple avant / après en ligne). -->
<SettingGroup
  title="Ajouter un {config.singular}"
  description="{config.rule} Insensible à la casse ; s'applique aux fichiers ajoutés ensuite (bouton « Appliquer aux fichiers chargés » en bas de la fenêtre)."
  padded
>
  <div class="add">
    <div class="add-row">
      <Field
        mono
        invalid={!!error}
        class="flex-1 min-w-0"
        bind:value={input}
        oninput={() => (error = "")}
        onkeydown={onKeydown}
        maxlength={config.maxLen + 2}
        placeholder={config.placeholder}
        aria-label={`Ajouter un ${config.singular}`}
        disabled={busy}
      />
      <Button variant="primary" onclick={add} disabled={busy || !input.trim()}>
        <Plus class="ico-sm" /> Ajouter
      </Button>
    </div>
    {#if error}<Note tone="warn">{error}</Note>{/if}
    <div class="how-example" aria-label="Exemple avant et après nettoyage">
      <span class="ex-label">Exemple</span>
      <code class="ex ex--before">
        {#each config.example.before as seg}
          {#if seg.removed}<span class="ex-removed">{seg.text}</span>{:else}{seg.text}{/if}
        {/each}
      </code>
      <ArrowRight class="ico how-arrow" />
      <code class="ex ex--after">{config.example.after}</code>
    </div>
    {#if config.note}<Note>{config.note}</Note>{/if}
  </div>
</SettingGroup>

<SettingGroup
  title="Vos {config.plural}"
  description={custom.length === 0 ? undefined : `${custom.length} ajouté${custom.length > 1 ? "s" : ""}`}
  padded
>
  {#if custom.length === 0}
    <Note>Aucun {config.singular} ajouté. Ajoutez ci-dessus ceux qui restent collés au titre.</Note>
  {:else}
    <ul class="chip-list" use:listAnimate>
      {#each custom as c (c)}
        <li class="chip chip--custom font-mono">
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
</SettingGroup>

<SettingGroup
  title="{cap(config.plural)} intégrés"
  description={toggleable
    ? `${activeCount}/${uniqueBuiltin.length} retirés du titre. Cliquez sur un élément pour le basculer.`
    : `${uniqueBuiltin.length} éléments, toujours retirés du titre (non modifiable).`}
  padded
>
  <div class="builtin">
    {#if toggleable}
      <div class="legend">
        <span class="legend-item">
          <span class="chip chip--toggle chip--sample font-mono"><Check class="ico-sm" />ABC</span>
          Retiré du titre
        </span>
        <span class="legend-item">
          <span class="chip chip--toggle chip--off chip--sample font-mono">ABC</span>
          Conservé dans le titre
        </span>
      </div>
    {/if}

    <div class="search-wrap">
      <Search class="ico-sm search-icon" />
      <Field
        mono
        class="w-full"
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
                  class="chip chip--toggle font-mono"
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
              <li class="chip font-mono">{b}</li>
            {/if}
          {/each}
        </ul>
      {/if}
    </div>

    {#if filter.trim()}
      <p class="count-hint">{displayBuiltin.length} résultat{displayBuiltin.length > 1 ? "s" : ""}</p>
    {:else if toggleable && disabled.length > 0}
      <p class="count-hint">
        {disabled.length}
        {config.singular}{disabled.length > 1 ? "s" : ""} intégré{disabled.length > 1 ? "s" : ""}
        conservé{disabled.length > 1 ? "s" : ""} dans le titre.
      </p>
    {/if}
  </div>
</SettingGroup>

<style>
  code { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text); }

  /* ── Exemple avant / après (dans « Ajouter ») ──────────────────────────── */
  .how-example { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); }
  .ex-label { font-size: var(--fs-xs); color: var(--color-subtext); }
  .ex {
    padding: 2px var(--sp-4);
    border-radius: var(--r-ctl);
    background: var(--color-field);
    border: 1px solid var(--color-border2);
    word-break: break-all;
  }
  .ex-removed {
    text-decoration: line-through;
    color: var(--color-danger);
    background: color-mix(in srgb, var(--color-danger) 14%, transparent);
    border-radius: 3px;
    padding: 0 2px;
  }
  :global(.how-arrow) { color: var(--color-subtext2); }

  /* ── Ajout ─────────────────────────────────────────────────────────────── */
  .add { display: flex; flex-direction: column; gap: var(--sp-4); }
  .add-row { display: flex; gap: var(--sp-4); }

  /* ── Chips ─────────────────────────────────────────────────────────────── */
  .chip-list { display: flex; flex-wrap: wrap; gap: var(--sp-3); list-style: none; margin: 0; padding: 0; }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-3);
    padding: 2px 10px;
    border-radius: var(--r-ctl);
    border: 1px solid var(--color-border2);
    background: var(--color-field);
    color: var(--color-subtext);
    font-size: var(--fs-xs);
    user-select: text;
  }
  .chip--custom { padding: 2px 4px 2px 10px; color: var(--color-text); background: var(--color-muted); }
  .chip-remove {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    border-radius: var(--r-ctl);
    border: none;
    background: transparent;
    color: var(--color-subtext);
  }
  .chip-remove:hover:not(:disabled) { color: var(--color-danger); background: color-mix(in srgb, var(--color-danger) 12%, transparent); }
  .chip-remove:disabled { opacity: 0.4; cursor: default; }

  /* Actif = retiré du titre (coche), désactivé = conservé (pointillé). */
  .chip--toggle {color: var(--color-text); background: var(--color-muted); font-family: var(--font-mono), monospace; }
  .chip--toggle:hover:not(:disabled) { border-color: var(--color-subtext2); }
  .chip--toggle:disabled { cursor: default; }
  .chip--off { color: var(--color-subtext); border-style: dashed; background: transparent; }
  .chip--off:hover:not(:disabled) { color: var(--color-text); }
  .chip--sample { cursor: default; pointer-events: none; }

  .legend { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-6); font-size: var(--fs-xs); color: var(--color-subtext); }
  .legend-item { display: inline-flex; align-items: center; gap: var(--sp-4); }

  /* ── Liste intégrée ────────────────────────────────────────────────────── */
  .builtin { display: flex; flex-direction: column; gap: var(--sp-5); }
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
  /* Plafond de la liste intégrée : 280 px par défaut ; --win-list-max (WindowBody dense) le réduit. */
  .builtin-box {
    max-height: var(--win-list-max, 280px);
    overflow-y: auto;
    padding: var(--sp-5);
    border-radius: var(--r-ctl);
    border: 1px solid var(--color-border);
    background: var(--color-layer-0);
  }
  .empty { font-size: var(--fs-xs); color: var(--color-subtext); text-align: center; padding: var(--sp-5) 0; }
  .count-hint { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>

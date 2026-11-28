<script lang="ts" module>
  import { Button, Field, Note, SettingGroup, SearchField } from "#components/base";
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
  import { showUndo } from "#lib/stores/app/notice.svelte";
  import { Plus, X, Check, ArrowRight } from "@lucide/svelte";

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
      showUndo(`${cap(config.singular)} « ${name} » supprimé`, () => void restore(name));
    } catch (e) {
      appLogFail(e, "Suppression impossible");
    } finally {
      busy = false;
    }
  }

  /** Annulation d'une suppression : on rajoute le même élément. */
  async function restore(name: string) {
    try {
      custom = await invoke<string[]>(config.addCmd, { name });
    } catch (e) {
      appLogFail(e, "Annulation impossible");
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

<!-- Deux colonnes sur toute la hauteur : « Ajouter » (règle + exemple) et vos éléments à gauche, la liste intégrée à
     droite (seule sa grille de puces défile si elle dépasse). -->
<div class="el">
<div class="el-col">
<SettingGroup
  boxed
  title="Ajouter un {config.singular}"
  description="{config.rule} Insensible à la casse. Pour les fichiers déjà en liste : « Appliquer aux fichiers chargés », en haut de la page."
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
  boxed
  fill
  title="Vos {config.plural}"
  description={custom.length === 0 ? undefined : `${custom.length} ajouté${custom.length > 1 ? "s" : ""}`}
  padded
>
  {#if custom.length === 0}
    <Note>Aucun {config.singular} ajouté. Ajoutez ci-dessus ceux qui restent collés au titre.</Note>
  {:else}
    <ul class="chip-list" use:listAnimate>
      {#each custom as c (c)}
        <li class="chip chip--custom">
          <span>{c}</span>
          <Button
            variant="ghost"
            class="btn-chip-x btn-del"
            onclick={() => remove(c)}
            disabled={busy}
            aria-label={`Supprimer ${c}`}
            title="Supprimer"
          >
            <X class="ico-sm" />
          </Button>
        </li>
      {/each}
    </ul>
  {/if}
</SettingGroup>

</div>
<div class="el-col">
<SettingGroup
  boxed
  fill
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
          <span class="chip chip--toggle chip--sample"><Check class="ico-sm" />ABC</span>
          Retiré du titre
        </span>
        <span class="legend-item">
          <span class="chip chip--toggle chip--off chip--sample">ABC</span>
          Conservé dans le titre
        </span>
      </div>
    {/if}

    <SearchField mono hotkey bind:value={filter} placeholder="Filtrer la liste…" label={`Filtrer les ${config.plural} intégrés`} />

    <div class="builtin-box">
      {#if displayBuiltin.length === 0}
        <div class="empty">Aucun résultat pour « {filter} ».</div>
      {:else}
        <ul class="chip-list">
          {#each displayBuiltin as b (b.toLowerCase())}
            {#if toggleable}
              {@const off = disabledSet.has(b.toLowerCase())}
              <li>
                <Button
                  variant="ghost"
                  size="sm"
                  class={["chip chip--toggle", off && "chip--off"].filter(Boolean).join(" ")}
                  onclick={() => toggle(b)}
                  disabled={busy}
                  aria-pressed={!off}
                  title={off
                    ? "Conservé dans le titre. Cliquez pour le retirer à nouveau."
                    : "Retiré du titre. Cliquez pour le conserver."}
                >
                  {#if !off}<Check class="ico-sm" />{/if}
                  {b}
                </Button>
              </li>
            {:else}
              <li class="chip">{b}</li>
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
</div>
</div>

<style>
  /* Direction B : deux colonnes de cartes de même hauteur. */
  .el { height: 100%; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--sp-5); }
  .el-col { min-height: 0; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-5); }
  @container win (max-width: 1000px) { .el { grid-template-columns: minmax(0, 1fr); height: auto; } }
  code { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text); }

  /* ── Exemple avant / après (dans « Ajouter ») ──────────────────────────── */
  .how-example { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); }
  .ex-label { font-size: var(--fs-xs); color: var(--color-subtext); }
  .ex {
    padding: var(--sp-2) var(--sp-4);
    border-radius: var(--r-ctl);
    background: var(--color-layer-1);
    border: 1px solid var(--color-border);
    word-break: break-all;
  }
  .ex-removed {
    text-decoration: line-through;
    color: var(--color-danger);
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
    min-height: var(--ctl-h-sm);
    box-sizing: border-box;
    padding: 0 var(--sp-4);
    border-radius: var(--radius-full);
    border: 1px solid transparent;
    background: var(--color-layer-2);
    color: var(--color-text);
    font-size: var(--fs-xs);
    user-select: text;
  }
  /* Maquette L4-12 : pastilles arrondies (couche 2), croix de retrait à droite. */
  .chip--custom { padding: 0 var(--sp-2) 0 var(--sp-4); background: var(--color-layer-3); }

  /* Actif = retiré du titre (coche), désactivé = conservé (pointillé). Puce à bascule = <Button> : mêmes mesures que
     .chip (taille, filet, police), le voile de survol de .btn s'ajoute par-dessus. */
  .chip-list :global(.btn.chip--toggle) {
    min-height: var(--ctl-h-sm); gap: var(--sp-3); padding: 0 var(--sp-4);
    border-radius: var(--radius-full); border: 1px solid transparent;
    font-size: var(--fs-xs); font-weight: 400;
    color: var(--color-text); background-color: var(--color-layer-2);
  }
  .chip-list :global(.btn.chip--toggle:hover:not(:disabled)) { border-color: var(--color-subtext2); }
  .chip-list :global(.btn.chip--off) { color: var(--color-subtext); border: 1px dashed var(--color-border2); background-color: transparent; }
  .chip-list :global(.btn.chip--off:hover:not(:disabled)) { color: var(--color-text); }
  .chip--sample { cursor: default; pointer-events: none; }

  .legend { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-6); font-size: var(--fs-xs); color: var(--color-subtext); }
  .legend-item { display: inline-flex; align-items: center; gap: var(--sp-4); }

  /* ── Liste intégrée ────────────────────────────────────────────────────── */
  .builtin { height: 100%; min-height: 0; display: flex; flex-direction: column; gap: var(--sp-5); }
  /* Liste intégrée : pleine hauteur (la section défile en place ; le filtre au-dessus réduit la liste). */
  .builtin-box {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    /* Posée à plat dans la carte : pas de second cadre. */
    padding: var(--sp-1) 0;
  }
  .empty { font-size: var(--fs-xs); color: var(--color-subtext); text-align: center; padding: var(--sp-5) 0; }
  .count-hint { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>

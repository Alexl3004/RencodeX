<script lang="ts" module>
  import { Button, Field, Note, SearchField } from "#components/base";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import { listAnimate } from "#lib/actions/listAnimate";
  export type Segment = { text: string; removed?: boolean };

  export type ExclusionConfig = {
    /** « groupe » / « tag » / « plateforme » */
    singular: string;
    plural: string;
    feminine?: boolean;
    placeholder: string;
    maxLen: number;
    /** Règle principale : où et comment l'élément est retiré. */
    rule: string;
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

  const e = $derived(config.feminine ? "e" : "");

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

  /** Ajoute le mot saisi, ou celui cherché en vain dans la liste intégrée. */
  async function add(word = input) {
    if (busy) return;
    const name = word.trim();
    if (!name) {
      error = `Saisissez un${e} ${config.singular}.`;
      return;
    }
    busy = true;
    error = "";
    try {
      custom = await invoke<string[]>(config.addCmd, { name });
      if (word === input) input = "";
      else filter = "";
      const shown = config.stripBrackets
        ? name.replace(/^[\[({]|[\])}]$/g, "").trim()
        : name;
      appLog(`${cap(config.singular)} « ${shown} » ajouté${e}`, "success");
    } catch (err) {
      // Le backend renvoie un message lisible (doublon, nom invalide…)
      error = String(err);
    } finally {
      busy = false;
    }
  }

  async function remove(name: string) {
    if (busy) return;
    busy = true;
    try {
      custom = await invoke<string[]>(config.removeCmd, { name });
      showUndo(`${cap(config.singular)} « ${name} » supprimé${e}`, () => void restore(name));
    } catch (err) {
      appLogFail(err, "Suppression impossible");
    } finally {
      busy = false;
    }
  }

  /** Annulation d'une suppression : on rajoute le même élément. */
  async function restore(name: string) {
    try {
      custom = await invoke<string[]>(config.addCmd, { name });
    } catch (err) {
      appLogFail(err, "Annulation impossible");
    }
  }

  async function toggle(name: string) {
    if (busy || !config.toggleCmd) return;
    busy = true;
    try {
      const enabled = disabledSet.has(name.toLowerCase());
      disabled = await invoke<string[]>(config.toggleCmd, { name, enabled });
    } catch (err) {
      appLogFail(err, "Modification impossible");
    } finally {
      busy = false;
    }
  }

  function onKeydown(ev: KeyboardEvent) {
    if (ev.key === "Enter") {
      ev.preventDefault();
      add();
    }
  }
</script>

<!-- Deux panneaux égaux : vos mots (ajout, liste, exemple) et la liste intégrée, qui défile dans son panneau. -->
<ServiceGrid>
<ServicePanel title="Vos {config.plural}" note={config.rule}>
  {#snippet actions()}{#if custom.length > 0}<span class="count">{custom.length} ajouté{e}{custom.length > 1 ? "s" : ""}</span>{/if}{/snippet}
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
      aria-label="Ajouter un{e} {config.singular}"
      disabled={busy}
    />
    <Button onclick={() => add()} disabled={busy || !input.trim()}><Plus class="ico-sm" /> Ajouter</Button>
  </div>
  {#if error}<Note tone="warn">{error}</Note>{/if}
  {#if custom.length === 0}
    <p class="none">Rien d'ajouté. Ajoutez ici ce qui reste collé au titre.</p>
  {:else}
    <ul class="chip-list mine" use:listAnimate>
      {#each custom as c (c)}
        <li class="chip chip--custom">
          <span>{c}</span>
          <Button variant="ghost" class="btn-chip-x btn-del" onclick={() => remove(c)} disabled={busy} aria-label={`Supprimer ${c}`} title="Supprimer"><X class="ico-sm" /></Button>
        </li>
      {/each}
    </ul>
  {/if}
  <div class="how-example">
    <span class="count">Exemple</span>
    <code>{#each config.example.before as seg}{#if seg.removed}<s>{seg.text}</s>{:else}{seg.text}{/if}{/each}</code>
    <ArrowRight class="ico how-arrow" aria-label="devient" />
    <code>{config.example.after}</code>
  </div>
</ServicePanel>

<ServicePanel
  title="{cap(config.plural)} intégré{e}s"
  note={toggleable ? "Coché : retiré du titre. Cliquez sur un mot pour le garder." : "Toujours retirés du titre."}
>
  {#snippet actions()}<span class="count">{toggleable && disabled.length > 0 ? `${activeCount} sur ${uniqueBuiltin.length}` : `${uniqueBuiltin.length} ${config.plural}`}</span>{/snippet}
  <div class="find"><SearchField mono hotkey bind:value={filter} placeholder="Chercher un mot : est-il déjà reconnu ?" label={`Chercher dans les ${config.plural} intégré${e}s`} /></div>
  <div class="builtin-box">
    {#if displayBuiltin.length === 0}
      <div class="empty">
        <span>« {filter.trim()} » n'est pas intégré{e}.</span>
        {#if custom.some((c) => c.toLowerCase() === filter.trim().toLowerCase())}<span>Il est déjà dans vos {config.plural}.</span>
        {:else}<Button onclick={() => add(filter)} disabled={busy}>Ajouter à vos {config.plural}</Button>{/if}
        {#if error}<Note tone="warn">{error}</Note>{/if}
      </div>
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
                title={off ? "Gardé dans le titre. Cliquez pour le retirer à nouveau." : "Retiré du titre. Cliquez pour le garder."}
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
</ServicePanel>
</ServiceGrid>

<style>
  code { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text); }

  s { color: var(--color-danger); }
  .count { font-size: var(--fs-xs); color: var(--color-subtext); }
  .none { flex: 1 1 auto; margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .add-row, .find { display: flex; gap: var(--sp-4); margin-top: var(--sp-4); padding: var(--sp-5) 0; border-top: 1px solid var(--color-border); }
  .find :global(> *) { flex: 1 1 0; }
  .how-example { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-4); margin-top: var(--sp-5); padding-top: var(--sp-5); border-top: 1px solid var(--color-border); }
  .how-example code { overflow-wrap: anywhere; }
  :global(.how-arrow) { color: var(--color-subtext2); }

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
    background: var(--color-layer-3);
    color: var(--color-text);
    font-size: var(--fs-xs);
    user-select: text;
  }
  /* Croix de retrait à droite. */
  .chip--custom { padding: 0 var(--sp-2) 0 var(--sp-4); }
  .mine { align-content: flex-start; flex: 1 1 0; min-height: calc(var(--ctl-h-lg) * 2); overflow-y: auto; }

  /* Actif = retiré du titre (coche), désactivé = conservé (pointillé). Puce à bascule = <Button> : mêmes mesures que
     .chip (taille, filet, police), le voile de survol de .btn s'ajoute par-dessus. */
  .chip-list :global(.btn.chip--toggle) {
    min-height: var(--ctl-h-sm); gap: var(--sp-3); padding: 0 var(--sp-4);
    border-radius: var(--radius-full); border: 1px solid transparent;
    font-size: var(--fs-xs); font-weight: 400;
    color: var(--color-text); background-color: var(--color-layer-3);
  }
  .chip-list :global(.btn.chip--toggle:hover:not(:disabled)) { border-color: var(--color-subtext2); }
  .chip-list :global(.btn.chip--off) { color: var(--color-subtext); border: 1px dashed var(--color-border2); background-color: transparent; }
  .chip-list :global(.btn.chip--off:hover:not(:disabled)) { color: var(--color-text); }

  /* ── Liste intégrée : pleine hauteur, elle défile dans son panneau. ──────── */
  .builtin-box { flex: 1 1 0; min-height: calc(var(--ctl-h-lg) * 5); overflow-y: auto; }
  .empty { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--sp-4); font-size: var(--fs-body-lg); color: var(--color-subtext); }
</style>

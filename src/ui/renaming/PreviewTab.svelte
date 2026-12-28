<!--
  PreviewTab — Nommage › Banc d'essai : un ou plusieurs noms collés (un par ligne), le nom que chacun recevrait, et ce que
  RenCodeX y a lu. Un mot de trop dans le titre s'exclut d'un clic. État partagé avec le bandeau des pages Langues et
  Mots exclus (nameTrial) : le nom essayé y reste affiché.
-->
<script lang="ts">
  import { onMount, tick } from "svelte";
  import { ArrowRight, ChevronDown } from "@lucide/svelte";
  import { Button, Field, Menu, MenuItem, Note, Segmented, Select, SettingPage } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { TEMPLATE_KIND_LABELS } from "#lib/stores/app/namingMenuModel";
  import type { MediaKind } from "#lib/stores/types";
  import { MAX_TRIAL_NAMES, TRIAL_EXAMPLES, TRIAL_LANGS, titleWords } from "#lib/renaming/nameTrialModel";
  import { nameTrial } from "#lib/renaming/nameTrial.svelte";

  const KINDS: readonly MediaKind[] = ["movie", "series", "anime"];
  const LINKS = [
    { id: "renaming-template", label: "Nom de sortie" },
    { id: "renaming-langtags", label: "Langues" },
    { id: "renaming-exclusions", label: "Mots exclus" },
  ] as const;

  // Champ vidé puis page quittée : on retrouve l'exemple, jamais une page vide.
  onMount(() => { if (!nameTrial.active) nameTrial.reset(); });
  $effect(() => nameTrial.watch());

  const row = $derived(nameTrial.current);
  const many = $derived(nameTrial.names.length > 1);
  const fields = $derived(row ? nameTrial.fieldsOf(row) : []);
  const removed = $derived(row ? nameTrial.removedOf(row) : []);
  const missing = $derived(row ? nameTrial.missingOf(row) : []);
  const words = $derived(row ? titleWords(row.cleaned.title) : []);
  const langOptions = $derived(TRIAL_LANGS.map((l) => ({
    value: l.id, label: l.id === "auto" && nameTrial.fromQueue ? "Comme dans le fichier" : l.label,
  })));

  let menu = $state<{ kind: "examples" | "word"; word: string; x: number; y: number } | null>(null);
  let excludeError = $state("");
  let titleEl = $state<HTMLElement | null>(null);

  function openMenu(kind: "examples" | "word", e: MouseEvent, word = "") {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu = { kind, word, x: r.left, y: r.bottom + 4 };
  }
  function select(i: number) {
    nameTrial.selected = i;
    excludeError = "";
  }
  async function exclude(anywhere: boolean) {
    const word = menu?.word;
    menu = null;
    if (!word) return;
    excludeError = await nameTrial.exclude(word, anywhere);
    // Le mot cliqué a disparu : le focus revient sur le titre, sinon il serait perdu.
    await tick();
    if (document.activeElement === document.body) titleEl?.querySelector("button")?.focus();
  }
</script>

{#snippet context()}
  <div class="nt-ctx">
    {#if row}
      <span class="nt-op">
        <span class="nt-k">Type</span>
        <Segmented options={KINDS.map((k) => ({ id: k, label: TEMPLATE_KIND_LABELS[k] }))} value={row.kind} onchange={(k) => nameTrial.setKind(row.raw, k)} label={many ? "Type du nom choisi" : "Type"} />
        {#if row.forced}
          <Button variant="ghost" size="sm" title="Laisser RenCodeX reconnaître le type" onclick={() => nameTrial.setKind(row.raw, null)}>Reconnaître tout seul</Button>
        {:else}
          <span class="nt-k">reconnu tout seul</span>
        {/if}
      </span>
    {/if}
    <span class="nt-op">
      <span class="nt-k" id="nt-langs">{many ? "Langues des fichiers" : "Langues du fichier"}</span>
      <Select size="sm" class="w-56" options={langOptions} value={nameTrial.langs} aria-labelledby="nt-langs"
        title="Un nom ne dit pas quelles pistes contient la vidéo : elles servent au bloc Langue et à reconnaître un animé." onchange={(v) => nameTrial.setLangs(v)} />
    </span>
  </div>
{/snippet}

<SettingPage title="Banc d'essai">
  <section aria-labelledby="nt-title">
    <div class="nt-head">
      <h3 id="nt-title" class="nt-title">Quel nom voulez-vous essayer ?</h3>
      <span class="nt-k nt-sub">Un ou plusieurs, un par ligne. Rien n'est renommé ni ajouté à la file.</span>
      <Button size="sm" disabled={encoder.files.length === 0} title={encoder.files.length ? "Essayer les noms des fichiers de la file, avec leurs vraies pistes" : "La file est vide"} onclick={() => nameTrial.takeQueue()}>Prendre ceux de la file</Button>
      <Button variant="ghost" size="sm" aria-haspopup="menu" aria-expanded={menu?.kind === "examples"} onclick={(e) => openMenu("examples", e)}>
        Exemples <ChevronDown class="ico-sm" aria-hidden="true" />
      </Button>
    </div>
    <Field
      multiline
      rows={1}
      mono
      class="nt-input"
      aria-labelledby="nt-title"
      placeholder="Collez un nom de fichier, ou plusieurs"
      spellcheck="false"
      autocomplete="off"
      bind:value={() => nameTrial.text, (v) => { nameTrial.setText(String(v ?? "")); excludeError = ""; }}
    />
    {#if nameTrial.allNames.length > MAX_TRIAL_NAMES}
      <Note class="nt-note">Seuls les {MAX_TRIAL_NAMES} premiers noms sont essayés, sur {nameTrial.allNames.length}.</Note>
    {/if}
  </section>

  {#if nameTrial.error}
    <Note tone="warn">Ce nom n'a pas pu être lu : {nameTrial.error}</Note>
  {/if}

  {#if row}
    {#if many}
      <section class="nt" aria-label="Noms essayés">
        <div class="nt-row nt-row--head" aria-hidden="true"><span>{nameTrial.names.length} noms essayés</span><span></span><span>Deviendra</span><span>Type</span></div>
        <div class="nt-list">
          {#each nameTrial.rows as r, i (r.raw)}
            <Button variant="bare" class="nt-row {r === row ? 'nt-row--on' : ''}" aria-pressed={r === row} title="{r.raw}&#10;{r.name}{r.ext}" onclick={() => select(i)}>
              <span class="nt-cut nt-from">{r.raw}</span>
              <ArrowRight class="ico-sm" aria-hidden="true" />
              <span class="nt-cut nt-out">{r.name || "Nom vide"}</span>
              <span class={["nt-kind", r.doubtful && "nt-kind--warn"]}>{r.doubtful ? (r.cleaned.title ? "Ni année ni épisode" : "Sans titre") : TEMPLATE_KIND_LABELS[r.kind]}</span>
            </Button>
          {/each}
        </div>
        {@render context()}
      </section>
    {:else}
      <section class="nt" aria-label="Nom produit">
        <div class="nt-res" role="status" aria-live="polite">
          <span class="nt-k">Deviendra</span>
          <span class="nt-to">{row.name || "Nom vide"}<span class="nt-ext">{row.ext}</span></span>
        </div>
        {@render context()}
      </section>
    {/if}

    <section class="nt" aria-labelledby="nt-read">
      <div class="nt-bar">
        <h3 id="nt-read" class="nt-lbl">Ce que RenCodeX a lu</h3>
        <span class="nt-k nt-sub">Un mot de trop dans le titre ? Cliquez dessus.</span>
        <span class="nt-links"><span class="nt-k">Régler :</span>
          {#each LINKS as l (l.id)}<Button variant="ghost" size="sm" onclick={() => void windows.open({ id: l.id })}>{l.label}</Button>{/each}
        </span>
      </div>
      <div class="nt-tiles">
        <div class="nt-tile" bind:this={titleEl}>
          <span class="nt-k">Titre</span>
          <span class="nt-words">
            {#each words as w, i (i)}
              {#if w.word}
                <Button variant="bare" class="nt-word" disabled={nameTrial.busy} aria-haspopup="menu" aria-expanded={menu?.kind === "word" && menu.word === w.word} title="Toujours retirer « {w.word} »…" onclick={(e) => openMenu("word", e, w.word)}>{w.text}</Button>
              {:else}<span>{w.text}</span>{/if}
            {:else}<span class="nt-ext">Aucun titre</span>{/each}
          </span>
        </div>
        {#each fields as f (f.key)}
          <div class="nt-tile"><span class="nt-k">{f.label}</span><span class="nt-val">{f.value}</span></div>
        {/each}
      </div>
      {#if excludeError}<Note tone="warn" class="nt-in">{excludeError}</Note>{/if}
      {#if nameTrial.keepsOriginal(row)}
        <Note class="nt-in">Votre choix « Nom d'origine » reprend le nom lettre pour lettre : ce qui est lu ici ne change pas le résultat.</Note>
      {/if}
      <dl class="nt-more">
        {#if removed.length > 0}
          <dt>Retiré du nom</dt>
          <dd class="nt-gone">{#each removed as w (w)}<span class={[nameTrial.excluded.includes(w.toLowerCase()) && "nt-new"]}>{w}</span>{/each}</dd>
        {/if}
        {#if missing.length > 0}
          <dt>Pas trouvé</dt>
          <dd>{missing.join(", ")}</dd>
        {/if}
      </dl>
    </section>
  {:else if nameTrial.names.length === 0}
    <Note>Le nouveau nom s'affichera ici, avec ce que RenCodeX a lu dans l'ancien.</Note>
  {/if}
</SettingPage>

{#if menu?.kind === "examples"}
  <Menu x={menu.x} y={menu.y} anchor="element" label="Exemples" onclose={() => (menu = null)}>
    {#each TRIAL_EXAMPLES as ex (ex.label)}
      <MenuItem title={ex.text} onclick={() => { nameTrial.setText(ex.text, ex.langs); menu = null; }}>{ex.label}</MenuItem>
    {/each}
    <MenuItem onclick={() => { nameTrial.setText(TRIAL_EXAMPLES.map((x) => x.text).join("\n"), "auto"); menu = null; }}>Plusieurs noms</MenuItem>
  </Menu>
{:else if menu?.kind === "word"}
  <Menu x={menu.x} y={menu.y} width={360} anchor="element" label="Toujours retirer « {menu.word} »" onclose={() => (menu = null)}>
    <p class="nt-mh">Toujours retirer « {menu.word} »</p>
    <MenuItem wrap onclick={() => void exclude(true)}>
      <span class="nt-mi"><span>Partout dans le nom</span><span class="nt-k">Le mot entier, où qu'il soit</span></span>
    </MenuItem>
    <MenuItem wrap onclick={() => void exclude(false)}>
      <span class="nt-mi"><span>Seulement à la fin</span><span class="nt-k">Pour un nom de groupe : …x265-{menu.word}</span></span>
    </MenuItem>
  </Menu>
{/if}

<style>
  .nt-head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-4); margin-bottom: var(--sp-4); }
  .nt-title { margin: 0; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .nt-sub { flex: 1 1 0; min-width: 0; }
  .nt-k { font-size: var(--fs-xs); color: var(--color-subtext); }
  :global(textarea.ctl-input.nt-input) { font-family: var(--font-mono); field-sizing: content; min-height: var(--ctl-h-lg); max-height: 200px; line-height: 22px; padding: var(--sp-4) var(--sp-5); resize: none; overflow-wrap: anywhere; }
  :global(.note.nt-note) { margin-top: var(--sp-3); }

  .nt { display: flex; flex-direction: column; min-width: 0; overflow: hidden; background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card); }
  .nt :global(.btn-ghost.btn-sm) { font-weight: 400; color: var(--color-subtext); }
  .nt :global(.btn-ghost.btn-sm:hover:not(:disabled)) { color: var(--color-text); }
  .nt > :global(.nt-in) { margin: 0 var(--sp-6) var(--sp-5); }

  /* Un seul nom : le résultat en grand. */
  .nt-res { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: baseline; gap: var(--sp-5); padding: var(--sp-5) var(--sp-6); }
  .nt-to { min-width: 0; font-size: var(--fs-subtitle); font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; color: var(--color-text); }
  .nt-ext { font-weight: 400; color: var(--color-subtext); }
  .nt-ctx { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4) var(--sp-7); padding: var(--sp-4) var(--sp-6); border-top: 1px solid var(--color-border); }
  .nt-op { display: inline-flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); }

  /* Plusieurs noms : une ligne chacun ; la ligne choisie est détaillée dessous. */
  .nt-list { max-height: 45vh; overflow-y: auto; }
  .nt-row, .nt-list :global(.btn-bare.nt-row) {
    display: grid; grid-template-columns: minmax(0, 1fr) 16px minmax(0, 1fr) 144px; align-items: center; gap: var(--sp-5);
    width: 100%; min-height: 32px; padding: 0 var(--sp-6); box-sizing: border-box; border-radius: 0; text-align: left; font-size: var(--fs-body); color: var(--color-text);
  }
  .nt-row--head { min-height: 28px; font-size: var(--fs-xs); color: var(--color-subtext); }
  .nt-list :global(.btn-bare.nt-row) { border-top: 1px solid var(--color-border); }
  .nt-list :global(.btn-bare.nt-row:hover) { background: var(--row-hover); }
  .nt-list :global(.btn-bare.nt-row--on), .nt-list :global(.btn-bare.nt-row--on:hover) { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .nt-list :global(.btn-bare.nt-row:focus-visible) { outline: none; box-shadow: var(--sh-focus-ring); }
  .nt-list :global(.nt-row svg) { color: var(--color-subtext); }
  .nt-cut { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nt-from { color: var(--color-subtext); }
  .nt-out { font-weight: 600; }
  .nt-kind { font-size: var(--fs-xs); color: var(--color-subtext); }
  .nt-kind--warn { color: var(--color-warning); }

  /* Ce qui a été lu. */
  .nt-bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-4); min-height: 40px; padding: var(--sp-2) var(--sp-5) var(--sp-2) var(--sp-6); box-sizing: border-box; border-bottom: 1px solid var(--color-border); }
  .nt-lbl { margin: 0; font-size: var(--fs-body); font-weight: 600; color: var(--color-text); }
  .nt-links { display: inline-flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1); }
  .nt-tiles { display: flex; flex-wrap: wrap; align-items: stretch; gap: var(--sp-3); padding: var(--sp-6); }
  .nt-tile { display: flex; flex-direction: column; justify-content: center; min-width: 0; min-height: 44px; padding: var(--sp-2) var(--sp-4); box-sizing: border-box; border-radius: var(--r-ctl); background: var(--color-layer-2); }
  .nt-val, .nt-words { font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); overflow-wrap: anywhere; }
  .nt-words { display: flex; flex-wrap: wrap; gap: 0 var(--sp-3); }
  .nt-words :global(.btn-bare.nt-word) { display: inline; padding: 0; border-radius: 0; font: inherit; color: inherit; border-bottom: 1px dashed var(--color-control-stroke); }
  .nt-words :global(.btn-bare.nt-word:hover), .nt-words :global(.btn-bare.nt-word[aria-expanded="true"]) { background: var(--row-selected); border-bottom: 1px solid var(--color-accent); }
  .nt-words :global(.btn-bare.nt-word:focus-visible) { outline: none; box-shadow: var(--sh-focus-ring); }
  .nt-more { display: grid; grid-template-columns: 120px minmax(0, 1fr); align-items: baseline; gap: var(--sp-2) var(--sp-5); margin: 0; padding: var(--sp-4) var(--sp-6); border-top: 1px solid var(--color-border); font-size: var(--fs-xs); color: var(--color-subtext); }
  .nt-more:empty { display: none; }
  .nt-more dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
  .nt-gone { display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-5); font-family: var(--font-mono); color: var(--color-text); }
  .nt-new { font-weight: 600; text-decoration: underline; text-underline-offset: 3px; }

  .nt-mh { margin: 0; padding: var(--sp-3) var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); }
  .nt-mi { display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-1) 0; }

  /* Fenêtre étroite : le nom de départ passe au-dessus. */
  @container win (max-width: 860px) {
    .nt-list :global(.btn-bare.nt-row) { grid-template-columns: minmax(0, 1fr) auto; gap: 0 var(--sp-5); padding: var(--sp-3) var(--sp-6); }
    .nt-list :global(.nt-row svg) { display: none; }
    .nt-from { grid-column: 1 / -1; }
    .nt-row--head { grid-template-columns: minmax(0, 1fr); }
    .nt-row--head > :not(:first-child) { display: none; }
  }
</style>

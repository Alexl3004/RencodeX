<!--
  PreviewTab — Nommage › Banc d'essai, en trois panneaux : un ou plusieurs noms collés (un par ligne), le nom que chacun
  recevrait, et ce que RenCodeX a lu dans le nom choisi. Un mot de trop dans le titre s'exclut d'un clic, et
  chaque valeur mène au réglage qui la décide. État partagé avec la page Mots exclus (nameTrial).
-->
<script lang="ts">
  import { onMount, tick } from "svelte";
  import { ChevronDown, FlaskConical } from "@lucide/svelte";
  import { Button, Field, Menu, MenuItem, Note, Segmented, Select } from "#components/base";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import ServicePage from "#components/setting/service/ServicePage.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { TEMPLATE_KIND_LABELS } from "#lib/stores/app/namingMenuModel";
  import type { MediaKind } from "#lib/stores/types";
  import { MAX_TRIAL_NAMES, TRIAL_EXAMPLES, TRIAL_LANGS, titleWords } from "#lib/renaming/nameTrialModel";
  import { blockDef } from "#lib/renaming/blockSettingsModel";
  import { nameExample } from "#lib/renaming/nameExample.svelte";
  import { nameTrial } from "#lib/renaming/nameTrial.svelte";

  const KINDS: readonly MediaKind[] = ["movie", "series", "anime"];
  // Champ vidé puis page quittée : on retrouve l'exemple, jamais une page vide.
  onMount(() => { if (!nameTrial.active) nameTrial.reset(); });
  $effect(() => nameTrial.watch());

  const row = $derived(nameTrial.current);
  const many = $derived(nameTrial.names.length > 1);
  const head = $derived.by(() => {
    const n = nameTrial.names.length, bad = nameTrial.rows.filter((r) => r.doubtful).length;
    if (n === 0) return { title: "Aucun nom à essayer", color: "var(--color-control-stroke)" };
    return {
      title: `${n} nom${n > 1 ? "s" : ""} essayé${n > 1 ? "s" : ""}${bad ? `, ${bad} à vérifier` : ""}`,
      color: bad || nameTrial.error ? "var(--color-warning)" : "var(--color-success)",
    };
  });
  /** Champ lu → bloc du nom qui l'écrit. */
  const BLOCK_OF: Record<string, string> = { season_episode: "se" };
  const fields = $derived.by(() => {
    if (!row) return [];
    const list = nameTrial.fieldsOf(row).map((f) => ({ ...f, block: BLOCK_OF[f.key] ?? f.key }));
    const lang = nameTrial.langOf(row);
    const at = list.findIndex((f) => !["year", "season_episode", "edition"].includes(f.key));
    if (lang) list.splice(at < 0 ? list.length : at, 0, { key: "audio", label: "Langue", value: lang, block: "audio" });
    return list;
  });
  const removed = $derived(row ? nameTrial.removedOf(row) : []);
  const missing = $derived(row ? nameTrial.missingOf(row) : []);
  const words = $derived(row ? titleWords(row.cleaned.title) : []);
  const langOptions = $derived(TRIAL_LANGS.map((l) => ({
    value: l.id, label: l.id === "auto" && nameTrial.fromQueue ? "Comme dans le fichier" : l.label,
  })));

  let menu = $state<{ kind: "examples" | "word"; word: string; x: number; y: number } | null>(null);
  let excludeError = $state("");
  let titleEl = $state<HTMLElement | null>(null);

  /** Ouvre le réglage qui décide de cette valeur : les règles de langue, ou le bloc du nom (absent du modèle : sa ligne du tableau). */
  function settle(block: string) {
    if (!row) return;
    if (block === "audio") return void windows.open({ id: "renaming-langtags" });
    const label = blockDef(block)?.label ?? "";
    const inName = new RegExp(`\\{${block}[:}]`).test(encoder.namingTemplates[row.kind]);
    if (inName) nameExample.wanted = { block, kind: row.kind };
    void windows.open({ id: "renaming-template", anchor: inName ? `Bloc « ${label} »` : label });
  }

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

<ServicePage label="Banc d'essai" example>
  {#snippet header()}
    <ServiceHeader title={head.title} detail="Rien n'est renommé ni ajouté à la file" color={head.color}>
      {#snippet mark()}<FlaskConical class="ico" />{/snippet}
      {#snippet actions()}
        <Button disabled={encoder.files.length === 0} title={encoder.files.length ? "Essayer les noms des fichiers de la file, avec leurs vraies pistes" : "La file est vide"} onclick={() => nameTrial.takeQueue()}>Prendre ceux de la file</Button>
        <Button aria-haspopup="menu" aria-expanded={menu?.kind === "examples"} onclick={(e) => openMenu("examples", e)}>Exemples <ChevronDown class="ico-sm" aria-hidden="true" /></Button>
      {/snippet}
    </ServiceHeader>
  {/snippet}

  <ServiceGrid cols="third">
    <ServicePanel title="Noms à essayer" note="Un par ligne">
      <Field
        multiline
        rows={4}
        mono
        class="nt-input"
        aria-label="Noms à essayer"
        placeholder="Collez un nom de fichier, ou plusieurs"
        spellcheck="false"
        autocomplete="off"
        bind:value={() => nameTrial.text, (v) => { nameTrial.setText(String(v ?? "")); excludeError = ""; }}
      />
      {#if nameTrial.allNames.length > MAX_TRIAL_NAMES}
        <Note class="nt-note">Seuls les {MAX_TRIAL_NAMES} premiers noms sont essayés, sur {nameTrial.allNames.length}.</Note>
      {/if}
      <div><ServiceRow label={many ? "Langues des fichiers" : "Langues du fichier"} detail="Un nom ne dit pas quelles pistes il contient" wrap>
        <Select class="w-56" options={langOptions} value={nameTrial.langs} aria-label={many ? "Langues des fichiers" : "Langues du fichier"}
          title="Elles servent au bloc Langue et à reconnaître un animé." onchange={(v) => nameTrial.setLangs(v)} />
      </ServiceRow></div>
    </ServicePanel>

    <ServicePanel title="Deviendra" note="Choisissez un nom pour voir comment il a été lu">
      {#if nameTrial.error}<Note tone="warn">Ce nom n'a pas pu être lu : {nameTrial.error}</Note>{/if}
      <div class="nt-list" role="group" aria-label="Noms obtenus" aria-live="polite">
        {#each nameTrial.rows as r, i (r.raw)}
          <Button variant="bare" class="nt-row {r === row ? 'nt-row--on' : ''}" aria-pressed={r === row} title={r.raw} onclick={() => select(i)}>
            <span class="nt-both"><span class="nt-out">{r.name || "Nom vide"}<span class="nt-ext">{r.ext}</span></span><span class="nt-raw">{r.raw}</span></span>
            <span class={["nt-kind", r.doubtful && "nt-kind--warn"]}>{r.doubtful ? (r.cleaned.title ? "Ni année ni épisode" : "Sans titre") : TEMPLATE_KIND_LABELS[r.kind]}</span>
          </Button>
        {:else}
          <p>Le nouveau nom s'affichera ici.</p>
        {/each}
      </div>
    </ServicePanel>

    <ServicePanel title="Ce que RenCodeX a lu" note="Un mot de trop dans le titre ? Cliquez dessus pour le retirer.">
      {#if row}
        <ServiceRow label="Type" detail={row.forced ? "Choisi par vous" : "Reconnu tout seul"}>
          <div class="nt-type">
            <Segmented options={KINDS.map((k) => ({ id: k, label: TEMPLATE_KIND_LABELS[k] }))} value={row.kind} onchange={(k) => nameTrial.setKind(row.raw, k)} label={many ? "Type du nom choisi" : "Type"} />
            {#if row.forced}<Button variant="ghost" size="sm" title="Laisser RenCodeX reconnaître le type" onclick={() => nameTrial.setKind(row.raw, null)}>Automatique</Button>{/if}
          </div>
        </ServiceRow>
        {#if excludeError}<Note tone="warn">{excludeError}</Note>{/if}
        {#if nameTrial.keepsOriginal(row)}<Note>Votre choix « Nom d'origine » reprend le nom lettre pour lettre : ce qui est lu ici ne change pas le résultat.</Note>{/if}
        <ServiceRow label="Titre">
          <span class="nt-words" bind:this={titleEl}>
            {#each words as w, i (i)}
              {#if w.word}
                <Button size="sm" class="nt-word" disabled={nameTrial.busy} aria-haspopup="menu" aria-expanded={menu?.kind === "word" && menu.word === w.word} title="Toujours retirer « {w.word} »…" onclick={(e) => openMenu("word", e, w.word)}>{w.text}</Button>
              {:else}<span>{w.text}</span>{/if}
            {:else}<span class="nt-ext">Aucun titre</span>{/each}
          </span>
        </ServiceRow>
        {#each fields as f (f.key)}
          <ServiceRow label={f.label}>
            <b class="nt-v">{f.value}</b>
            <Button variant="ghost" aria-label="Régler : {f.label}" onclick={() => settle(f.block)}>Régler</Button>
          </ServiceRow>
        {/each}
        {#if removed.length > 0}
          <ServiceRow label="Retiré du titre">
            <b class="nt-v nt-gone">{#each removed as w (w)}<span class={[nameTrial.excluded.includes(w.toLowerCase()) && "nt-new"]}>{w}</span>{/each}</b>
            <Button variant="ghost" aria-label="Régler : mots retirés" onclick={() => void windows.open({ id: "renaming-exclusions" })}>Régler</Button>
          </ServiceRow>
        {/if}
        <div class="nt-foot">{missing.length > 0 ? `Pas trouvé : ${missing.join(", ")}` : "Tout a été trouvé dans ce nom."}</div>
      {/if}
    </ServicePanel>
  </ServiceGrid>
</ServicePage>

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
  :global(textarea.ctl-input.nt-input) { font-family: var(--font-mono); flex: 1 1 auto; min-height: calc(var(--ctl-h-lg) * 4); margin: var(--sp-5) 0; padding: var(--sp-5); line-height: 1.7; resize: none; overflow-wrap: anywhere; }
  :global(.note.nt-note) { margin-bottom: var(--sp-5); }
  p { margin: 0; font-size: var(--fs-sm); color: var(--color-subtext); }

  /* Un nom par ligne ; la ligne choisie est détaillée dans le panneau de droite. */
  .nt-list { flex: 1 1 0; margin-top: var(--sp-4); border-top: 1px solid var(--color-border); min-height: calc(var(--ctl-h-lg) * 4); overflow-y: auto; }
  .nt-list :global(.btn-bare.nt-row) {
    display: flex; align-items: center; justify-content: space-between; gap: var(--sp-5); width: 100%; min-height: calc(var(--ctl-h-lg) * 1.5);
    padding: var(--sp-4) var(--sp-5); border-radius: 0; border-bottom: 1px solid var(--color-border); text-align: left; white-space: normal;
  }
  .nt-list :global(.btn-bare.nt-row:hover) { background: var(--row-hover); }
  .nt-list :global(.btn-bare.nt-row--on), .nt-list :global(.btn-bare.nt-row--on:hover) { background: var(--row-selected); }
  .nt-list :global(.btn-bare.nt-row:focus-visible) { outline: none; box-shadow: var(--sh-focus-ring); }
  .nt-both { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
  .nt-raw { font-size: var(--fs-xs); line-height: 1.42; overflow-wrap: anywhere; color: var(--color-subtext); }
  .nt-out { font-size: var(--fs-body-lg); font-weight: 600; line-height: 1.42; overflow-wrap: anywhere; color: var(--color-text); }
  .nt-ext { font-weight: 400; color: var(--color-subtext); }
  .nt-kind { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); }
  .nt-kind--warn { color: var(--color-warning); }

  /* Ce qui a été lu. */
  .nt-type { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--sp-3); }
  .nt-v { flex: 0 1 auto; min-width: 0; font-weight: 600; text-align: right; overflow-wrap: anywhere; }
  .nt-words { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--sp-2); min-width: 0; }
  .nt-words :global(.btn.nt-word) { font-weight: 600; }
  .nt-gone { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--sp-1) var(--sp-5); font-weight: 400; font-family: var(--font-mono); font-size: var(--fs-sm); }
  .nt-new { font-weight: 600; text-decoration: underline; text-underline-offset: 3px; }
  .nt-foot { margin-top: auto; padding-top: var(--sp-5); border-top: 1px solid var(--color-border); font-size: var(--fs-xs); color: var(--color-subtext); }

  .nt-mh { margin: 0; padding: var(--sp-3) var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); }
  .nt-mi { display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-1) 0; }
  .nt-k { font-size: var(--fs-xs); color: var(--color-subtext); }
</style>

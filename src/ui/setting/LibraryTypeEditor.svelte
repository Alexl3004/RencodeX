<!--
  LibraryTypeEditor — configuration d'UN type de contenu de la bibliothèque (ouverte par double-clic dans LibraryTab).
  Chaque type est indépendant : activé, dossier racine propre, modèle / schéma de rangement, et (types personnalisés)
  nom + règles de rattachement. Travaille sur un BROUILLON ; « Enregistrer » ne remplace que CE type dans la config.
-->
<script lang="ts">
  import { LIBRARY_HELP } from "#lib/ui/settingsHelp";
  import { Button, Field, Note, Segmented, SettingGroup, SettingPage, SettingRow, Switch, Select } from "#components/base";
  import { fromSegments } from "#lib/ui/selectModel";
  import { Check, ChevronDown, ChevronLeft, ChevronUp, FolderOpen, Plus, RotateCcw, Trash2 } from "@lucide/svelte";
  import { invoke } from "@tauri-apps/api/core";
  import FolderTree from "./FolderTree.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { LibraryCustomTypeId, LibraryPreview, LibraryProfile, LibrarySortConfig, LibraryTypeRef } from "#lib/stores/types";
  import {
    DEFAULT_LIBRARY_TEMPLATES, LIBRARY_ATTACHMENT_RULES_MAX, LIBRARY_CUSTOM_EXAMPLE, LIBRARY_LAYOUTS, LIBRARY_TOKENS,
    SEASON_STYLE_OPTIONS, buildLibraryTemplate, illustrateTemplate, libraryExampleFor, libraryTreeOf, parseLibraryTemplate,
    validateLibraryTypeName, type LibraryLayoutId,
  } from "#lib/stores/encoding/librarySort";
  import {
    ATTACHMENT_RULE_KINDS, addAttachmentRule, attachmentKindOf, attachmentValueProblem, customTypeOf, detectTypeLayout, draftFrom,
    exampleJobForType, isAbsoluteLibraryPath, moveAttachmentRule, removeAttachmentRule, renameCustomType, ruleOfType, typeHasSeason,
    typeLabel, updateAttachmentRule, withTypeEnabled, withTypeLayout, withTypeRoot, withTypeTemplate, withCustomTypeEnabled,
    type AttachmentRuleKind,
  } from "#lib/stores/app/libraryWizardModel";

  let { typeRef, onclose }: { typeRef: LibraryTypeRef; onclose: () => void } = $props();

  // Brouillon : copie de travail de la config entière, dont seul `typeRef` est reporté à l'enregistrement.
  let draft = $state<LibrarySortConfig>(draftFrom($state.snapshot(encoder.librarySort)));
  let nameError = $state<string | null>(null);

  const custom = $derived(customTypeOf(draft, typeRef));
  const rule = $derived(ruleOfType(draft, typeRef));
  const label = $derived(typeLabel(draft, typeRef));
  const parts = $derived(custom || !rule ? null : parseLibraryTemplate(rule.template));
  const layoutNow = $derived(detectTypeLayout(draft, typeRef));
  const example = $derived(libraryExampleFor(typeRef));
  const effectiveRoot = $derived((rule?.root.trim() || draft.root.trim()));

  const nameProblem = $derived.by(() => {
    if (!custom) return null;
    if (!custom.name.trim()) return "Le nom ne peut pas être vide.";
    const v = validateLibraryTypeName(custom.name, draft.custom_types, custom.id);
    return v.ok ? null : v.message;
  });
  const rootProblem = $derived.by(() => {
    const r = rule?.root.trim() ?? "";
    if (r && !isAbsoluteLibraryPath(r)) return "Chemin absolu attendu (ex. D:\\Films ou \\\\NAS\\Films).";
    if (!effectiveRoot) return "Aucun dossier : indiquez un dossier propre à ce type ou une racine commune.";
    return null;
  });
  const canSave = $derived(!nameProblem && !(rule?.enabled && rootProblem));

  const layoutFolders = (l: (typeof LIBRARY_LAYOUTS)[number]): string[] =>
    custom
      ? illustrateTemplate(l.customTemplate, LIBRARY_CUSTOM_EXAMPLE, custom.name)
      : illustrateTemplate(l.templates[typeRef as LibraryProfile], example);

  function setParts(patch: Partial<NonNullable<typeof parts>>) {
    if (!parts) return;
    draft = withTypeTemplate(draft, typeRef, buildLibraryTemplate({ ...parts, ...patch }));
  }
  function setName(name: string) {
    if (!custom) return;
    const r = renameCustomType(draft, custom.id, name);
    // Le nom est saisi librement : on le garde tel quel dans le brouillon, la validation bloque « Enregistrer ».
    if (r.ok) { draft = r.config; nameError = null; }
    else {
      nameError = r.message;
      draft = { ...draft, custom_types: draft.custom_types.map((t) => (t.id === custom.id ? { ...t, name } : t)) };
    }
  }
  const setEnabled = (on: boolean) => {
    draft = custom ? withCustomTypeEnabled(draft, custom.id, on) : withTypeEnabled(draft, typeRef, on);
  };
  const onActivate = (e: KeyboardEvent, run: () => void) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); run(); }
  };

  async function browse() {
    try {
      const dialog = await import("@tauri-apps/plugin-dialog");
      const selected = await dialog.open({ directory: true });
      if (selected && typeof selected === "string") draft = withTypeRoot(draft, typeRef, selected);
    } catch (e) {
      console.warn("[library] sélection de dossier impossible", e);
    }
  }

  function save() {
    if (!canSave) return;
    const cur = encoder.librarySort;
    if (custom) {
      const mine = customTypeOf(draft, custom.id);
      if (mine) encoder.setLibrarySort({ ...cur, custom_types: cur.custom_types.map((t) => (t.id === mine.id ? $state.snapshot(mine) : t)) });
    } else if (rule) {
      encoder.setLibraryRule(typeRef as Exclude<LibraryTypeRef, LibraryCustomTypeId>, $state.snapshot(rule));
    }
    onclose();
  }

  // ── Aperçu réel (calculé par Rust) pour ce seul type ─────────────────────
  let preview = $state<LibraryPreview | null>(null);
  let seq = 0;
  $effect(() => {
    const snapshot = $state.snapshot(withTypeEnabled({ ...draft, enabled: true }, typeRef, true));
    const mine = ++seq;
    void (async () => {
      const { job, fileName } = exampleJobForType(typeRef, snapshot);
      let out: LibraryPreview;
      try { out = await invoke<LibraryPreview>("preview_library_path", { job, fileName }); }
      catch (e) { out = { status: "kept", reason: String(e) }; }
      if (mine === seq) preview = out;
    })();
  });
  const tree = $derived(libraryTreeOf(preview?.status === "ok" ? preview.path : undefined, effectiveRoot));
  function levelTags(count: number): (string | undefined)[] {
    if (!parts) return [];
    const tags: string[] = [];
    if (parts.category.trim()) tags.push("catégorie");
    tags.push("titre");
    if (parts.season !== "none") tags.push("saison");
    return tags.length === count ? tags : [];
  }
  const ruleKindOptions = ATTACHMENT_RULE_KINDS.map((k) => ({ id: k.id, label: k.label }));
</script>

{#if rule}
  <SettingPage title={`Bibliothèque › ${label}`}>
    <div class="head">
      <Button variant="ghost" size="sm" onclick={onclose}><ChevronLeft class="ico" /> Types de contenu</Button>
      <h2 class="title">{label}</h2>
      <span class="spacer"></span>
      <Button variant="ghost" size="sm" onclick={onclose}>Annuler</Button>
      <Button variant="primary" size="sm" disabled={!canSave} onclick={save}><Check class="ico" /> Enregistrer</Button>
    </div>

    <SettingGroup title="Général" description="Ces réglages ne concernent que ce type de contenu.">
      <SettingRow title="Ranger ce type" description="Désactivé, ses fichiers restent dans le dossier de sortie.">
        <Switch checked={rule.enabled} label={`Ranger : ${label}`} onchange={setEnabled} />
      </SettingRow>
      {#if custom}
        <SettingRow title="Nom du type" description="Unique, 40 caractères max. Renommer ne change pas les fichiers déjà affectés." stacked>
          <Field size="sm" class="w-full" value={custom.name} maxlength={40} spellcheck="false" invalid={!!nameProblem}
            aria-label="Nom du type" oninput={(e) => setName((e.target as HTMLInputElement).value)} />
          {#if nameProblem}<Note tone="warn">{nameProblem}</Note>{/if}
        </SettingRow>
      {/if}
    </SettingGroup>

    <SettingGroup title="Dossier de rangement" description="Où ce type est rangé. Vide : la racine commune de la bibliothèque.">
      <SettingRow title="Dossier racine" stacked>
        <div class="path">
          <Field size="sm" mono class="flex-1 min-w-0" value={rule.root} spellcheck="false" placeholder={draft.root || "D:\\Médias"}
            aria-label={`Dossier racine : ${label}`} invalid={!!rule.root.trim() && !isAbsoluteLibraryPath(rule.root.trim())}
            oninput={(e) => (draft = withTypeRoot(draft, typeRef, (e.target as HTMLInputElement).value))} />
          <Button variant="secondary" size="sm" aria-label="Parcourir" title="Parcourir" onclick={browse}><FolderOpen class="ico" /></Button>
        </div>
        {#if rootProblem && rule.enabled}<Note tone="warn">{rootProblem}</Note>{/if}
      </SettingRow>
    </SettingGroup>

    <SettingGroup title="Schéma" description="Chaque carte montre où irait un fichier de ce type.">
      <div class="cards" role="radiogroup" aria-label={`Organisation des dossiers : ${label}`}>
        {#each LIBRARY_LAYOUTS as l (l.id)}
          {@const on = layoutNow === l.id}
          <div role="radio" aria-checked={on} tabindex="0" class={["card", on && "on"]}
            onclick={() => (draft = withTypeLayout(draft, typeRef, l.id as LibraryLayoutId))}
            onkeydown={(e) => onActivate(e, () => (draft = withTypeLayout(draft, typeRef, l.id as LibraryLayoutId)))}>
            <span class="card-head">
              <span class="card-title">{l.label}</span>
              {#if on}<span class="card-check" aria-hidden="true"><Check class="ico-sm" /></span>{/if}
            </span>
            <span class="card-desc">{l.desc}</span>
            <span class="layout-demo">
              <FolderTree compact label={`${l.label} : ${label}`} root="Bibliothèque" folders={layoutFolders(l)} file={custom ? LIBRARY_CUSTOM_EXAMPLE.file : example.file} />
            </span>
          </div>
        {/each}
      </div>
    </SettingGroup>

    <SettingGroup title="Ajuster le modèle" description="Facultatif : affinez la structure de ce type.">
      {#if parts}
        <SettingRow title="Dossier de catégorie" help={LIBRARY_HELP.category} description="Un dossier devant celui du titre (ex. Séries). Vide = aucun." stacked>
          <Field size="sm" value={parts.category} spellcheck="false" placeholder="ex. Séries" aria-label={`Dossier de catégorie : ${label}`}
            oninput={(e) => setParts({ category: (e.target as HTMLInputElement).value })} />
        </SettingRow>
        <SettingRow title="Ajouter l'année au dossier du titre" description="Dune (2021) au lieu de Dune.">
          <Switch checked={parts.year} label={`Année dans le dossier du titre : ${label}`} onchange={(v) => setParts({ year: v })} />
        </SettingRow>
        {#if typeHasSeason(draft, typeRef) || parts.season !== "none"}
          <SettingRow title="Dossier par saison" help={LIBRARY_HELP.seasonFolder}>
            <Select size="sm" class="w-48" options={fromSegments(SEASON_STYLE_OPTIONS)} value={parts.season} aria-label={`Dossier de saison : ${label}`}
              onchange={(id) => setParts({ season: id })} />
          </SettingRow>
          {#if parts.season !== "none"}
            <SettingRow title="Format du dossier de saison" help={LIBRARY_HELP.seasonFormat} description="« Saison 02 » ou le format court « S02 ».">
              <Select size="sm" class="w-48" placeholder="Personnalisé"
                options={fromSegments([{ id: "long", label: "Saison 02" }, { id: "short", label: "S02" }])}
                value={parts.seasonJoined && parts.seasonLabel === "S" ? "short" : parts.seasonLabel === "Saison" && !parts.seasonJoined ? "long" : ""}
                aria-label={`Format du dossier de saison : ${label}`}
                onchange={(id) => setParts(id === "short" ? { seasonLabel: "S", seasonJoined: true, season: "pad" } : { seasonLabel: "Saison", seasonJoined: false })} />
            </SettingRow>
            <SettingRow title="Texte devant le numéro de saison" description="Vide = numéro seul." stacked>
              <Field size="sm" value={parts.seasonLabel} spellcheck="false" placeholder="Saison" aria-label={`Texte du dossier de saison : ${label}`}
                oninput={(e) => setParts({ seasonLabel: (e.target as HTMLInputElement).value })} />
            </SettingRow>
            <SettingRow title="Espace entre le texte et le numéro" description="Désactivé : « S02 ». Activé : « S 02 ».">
              <Switch checked={!parts.seasonJoined} label={`Espace avant le numéro de saison : ${label}`} onchange={(v) => setParts({ seasonJoined: !v })} />
            </SettingRow>
          {/if}
        {/if}
      {/if}
      <SettingRow title="Modèle texte" help={LIBRARY_HELP.template} description={parts ? "Pour les structures que les réglages ci-dessus ne couvrent pas." : "Relatif à la racine. Séparez les dossiers par /. {kind} = le nom du type."} stacked>
        <div class="path">
          <Field size="sm" mono class="flex-1 min-w-0" value={rule.template} spellcheck="false"
            placeholder={custom ? "{kind}/{title}/Saison {season}" : DEFAULT_LIBRARY_TEMPLATES[typeRef as LibraryProfile]}
            aria-label={`Modèle de dossier : ${label}`}
            oninput={(e) => (draft = withTypeTemplate(draft, typeRef, (e.target as HTMLInputElement).value))} />
          {#if !custom}
            <Button variant="secondary" size="sm" title="Modèle par défaut" aria-label="Modèle par défaut"
              disabled={rule.template === DEFAULT_LIBRARY_TEMPLATES[typeRef as LibraryProfile]}
              onclick={() => (draft = withTypeTemplate(draft, typeRef, DEFAULT_LIBRARY_TEMPLATES[typeRef as LibraryProfile]))}>
              <RotateCcw class="ico" />
            </Button>
          {/if}
        </div>
        <ul class="tokens">
          {#each LIBRARY_TOKENS as t (t.token)}<li><code>{t.token}</code> {t.desc}</li>{/each}
        </ul>
      </SettingRow>
    </SettingGroup>

    {#if custom}
      {@const rid = custom.id}
      <SettingGroup title="Règles de rattachement"
        description="Un fichier est rangé dans ce type dès qu'une règle correspond (la première gagne). Sans règle, le type n'est attribué qu'à la main, fichier par fichier.">
        {#if custom.rules.length === 0}<p class="msg">Aucune règle : attribution manuelle uniquement.</p>{/if}
        <ol class="rules">
          {#each custom.rules as r, i (i)}
            {@const kind = attachmentKindOf(r)}
            {@const bad = attachmentValueProblem(r.value)}
            <li class="rule">
              <span class="rule-n" aria-hidden="true">{i + 1}</span>
              <div class="rule-body">
                {#if kind}
                  <Segmented options={ruleKindOptions} value={kind} label={`Type de la règle ${i + 1}`} compact
                    onchange={(k) => (draft = updateAttachmentRule(draft, rid, i, { kind: k as AttachmentRuleKind }))} />
                {:else}
                  <span class="msg">Règle avancée conservée telle quelle (champ « {r.field} », opérateur « {r.op} »{r.base ? `, type de base « ${r.base} »` : ""}).</span>
                {/if}
                <Field size="sm" mono class="w-full" value={r.value} spellcheck="false" invalid={!!bad}
                  placeholder={ATTACHMENT_RULE_KINDS.find((k) => k.id === kind)?.placeholder ?? "Texte à rechercher"}
                  aria-label={`Valeur de la règle ${i + 1}`}
                  oninput={(e) => (draft = updateAttachmentRule(draft, rid, i, { value: (e.target as HTMLInputElement).value }))} />
                {#if bad}<span class="msg msg--warn">{bad} Une règle vide est ignorée à l'enregistrement.</span>{/if}
              </div>
              <div class="rule-actions">
                <Button variant="ghost" size="sm" disabled={i === 0} aria-label={`Monter la règle ${i + 1}`} onclick={() => (draft = moveAttachmentRule(draft, rid, i, -1))}><ChevronUp class="ico" /></Button>
                <Button variant="ghost" size="sm" disabled={i === custom.rules.length - 1} aria-label={`Descendre la règle ${i + 1}`} onclick={() => (draft = moveAttachmentRule(draft, rid, i, 1))}><ChevronDown class="ico" /></Button>
                <Button variant="ghost" size="sm" aria-label={`Supprimer la règle ${i + 1}`} onclick={() => (draft = removeAttachmentRule(draft, rid, i))}><Trash2 class="ico" /></Button>
              </div>
            </li>
          {/each}
        </ol>
        <div class="bulk">
          {#each ATTACHMENT_RULE_KINDS as k (k.id)}
            <Button variant="secondary" size="sm" title={k.desc} disabled={custom.rules.length >= LIBRARY_ATTACHMENT_RULES_MAX}
              onclick={() => (draft = addAttachmentRule(draft, rid, k.id))}><Plus class="ico" /> {k.label}</Button>
          {/each}
        </div>
      </SettingGroup>
    {/if}

    <SettingGroup title="Aperçu" description="Où serait rangé un fichier d'exemple de ce type (calcul réel de l'encodage)." padded>
      {#if tree}
        <div class="demo">
          <FolderTree label={`Aperçu : ${label}`} root={tree.root} folders={tree.folders} file={tree.file} tags={levelTags(tree.folders.length)} />
        </div>
      {:else if preview?.status === "kept"}
        <p class="msg msg--warn">Non trié : {preview.reason ?? "réglage incomplet"}</p>
      {:else}
        <p class="msg">…</p>
      {/if}
    </SettingGroup>
  </SettingPage>
{/if}

<style>
  .head { display: flex; align-items: center; gap: var(--sp-3, 8px); }
  .title { margin: 0; font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .spacer { flex: 1; }
  .path { display: flex; align-items: center; gap: 6px; }
  .msg { margin: var(--sp-3, 10px) 0 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .msg--warn { color: var(--color-warning); }
  .bulk { display: flex; flex-wrap: wrap; gap: var(--sp-2, 6px); margin-top: var(--sp-3, 10px); }
  .tokens { list-style: none; margin: var(--sp-3, 8px) 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: var(--fs-xs); color: var(--color-subtext); }
  .tokens code { color: var(--color-text); }

  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: var(--sp-4, 12px); }
  .card { display: flex; flex-direction: column; gap: var(--sp-3, 10px); padding: var(--sp-4, 12px); color: inherit; border: 1px solid var(--row-line); border-radius: var(--radius-md, 8px); background: var(--color-surface); }
  .card:hover { background: var(--row-hover); }
  .card.on { border-color: var(--color-accent); box-shadow: var(--sh-mark); }
  .card:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
  .card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .card-title { font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .card-check { display: inline-flex; color: var(--color-accent); }
  .card-desc { font-size: var(--fs-xs); line-height: 1.45; color: var(--color-subtext); }
  .layout-demo { display: flex; flex-direction: column; margin-top: auto; padding-top: var(--sp-3, 10px); border-top: 1px solid var(--row-line); }

  .rules { display: flex; flex-direction: column; gap: var(--sp-3, 10px); margin: 0; padding: 0; list-style: none; }
  .rule { display: flex; align-items: flex-start; gap: var(--sp-3, 10px); padding: var(--sp-3, 10px); border: 1px solid var(--row-line); border-radius: var(--radius-md, 8px); background: var(--color-surface); }
  .rule-n { flex: none; width: 18px; padding-top: 4px; font-size: var(--fs-xs); font-weight: 600; text-align: center; color: var(--color-subtext); }
  .rule-body { display: flex; flex: 1 1 0; flex-direction: column; gap: 6px; min-width: 0; }
  .rule-actions { display: flex; flex: none; gap: 2px; }

  .demo { padding: var(--sp-4, 12px); border: 1px solid var(--row-line); border-radius: var(--radius-md, 8px); background: var(--color-muted); }
</style>

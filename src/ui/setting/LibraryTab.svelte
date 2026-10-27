<script lang="ts">
  // LibraryTab.svelte — Paramètres › Bibliothèque : tri automatique du fichier ENCODÉ.
  //
  // Deux vues, comme pour les préréglages (on est GUIDÉ au lieu de tout voir d'un coup) :
  //   - ASSISTANT : une question par étape (emplacement → contenus → dossiers → cas particuliers → contrôle → récapitulatif).
  //     Il s'ouvre tout seul tant que la bibliothèque n'est pas configurée, ou à la demande (« Reprendre pas à pas »,
  //     « Modifier » d'une ligne du résumé : il s'ouvre alors directement sur la bonne étape). Il travaille sur un
  //     BROUILLON : rien n'est appliqué avant « Activer le tri » / « Enregistrer ».
  //   - RÉSUMÉ : une fois configurée, la fenêtre montre les réponses en une ligne chacune, l'aperçu réel, et replie tout
  //     le détail technique (modèles de dossier par type, jetons, réinitialisation) sous « Options avancées ».
  // La logique (étapes, validité, brouillon) vit dans libraryWizardModel.ts ; le calcul des chemins, dans Rust.
  import { Button, Field, Note, Segmented, SettingGroup, SettingPage, SettingRow, Switch } from "#components/base";
  import { Check, FolderOpen, Pencil, RotateCcw, WandSparkles } from "@lucide/svelte";
  import { invoke } from "@tauri-apps/api/core";
  import FolderTree from "./FolderTree.svelte";
  import LibraryWizard from "./LibraryWizard.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { LibraryExistsPolicy, LibraryPreview, LibraryProfile, LibraryReviewMode, LibrarySortConfig, NoSeasonPolicy, TitleSource } from "#lib/stores/types";
  import {
    LIBRARY_PROFILES, LIBRARY_PROFILE_LABELS, LIBRARY_TOKENS, NO_SEASON_OPTIONS, EXISTS_OPTIONS, REVIEW_OPTIONS,
    DEFAULT_LIBRARY_TEMPLATES, exampleLibraryJob, isDefaultLibrarySortConfig, defaultLibrarySortConfig,
    SEASON_STYLE_OPTIONS, libraryTreeOf, LIBRARY_LAYOUTS, LIBRARY_EXAMPLES, illustrateTemplate,
    parseLibraryTemplate, buildLibraryTemplate, profileHasSeason, type LibraryLayoutId, type TemplateParts,
  } from "#lib/stores/encoding/librarySort";
  import {
    LIBRARY_LAST, TITLE_SOURCE_CHOICES, asksAboutSeason, canFinish, canGoNext, commitDraft, draftFrom, goNext, goPrev, goTo,
    initialLibraryWizard, isLibraryConfigured, libraryStepIndex, rootProblem, summarizeLibrary, typesProblem,
    withLayout, withProfileEnabled, withProfileLayout, withProfileTemplate, withProfileRoot, detectProfileLayout, profileTabs,
    enabledProfiles, type LibraryStepId, type LibraryWizardState,
  } from "#lib/stores/app/libraryWizardModel";

  let cfg = $derived(encoder.librarySort);
  let enabled = $derived(cfg.enabled);
  let isDefault = $derived(isDefaultLibrarySortConfig(cfg));
  let configured = $derived(isLibraryConfigured(cfg));
  let summary = $derived(summarizeLibrary(cfg));
  let seasonAsked = $derived(asksAboutSeason(cfg));

  // ─── Assistant : état et actions ───────────────────────────────────────────
  /** `null` = résumé affiché ; sinon l'assistant est ouvert. */
  let wiz = $state<LibraryWizardState | null>(null);
  /** Copie de travail de l'assistant : appliquée seulement à la fin. */
  let draft = $state<LibrarySortConfig>(draftFrom(encoder.librarySort));
  let draftSummary = $derived(summarizeLibrary(draft));
  /** Type affiché dans l'étape « Dossiers » (un onglet par type rangé). */
  let layoutProfile = $state<LibraryProfile>("movie");
  let tabs = $derived(profileTabs(draft));
  let curProfile = $derived<LibraryProfile>(enabledProfiles(draft).includes(layoutProfile) ? layoutProfile : (tabs[0]?.id ?? layoutProfile));

  function startSetup() { draft = draftFrom(cfg); wiz = initialLibraryWizard("setup"); }
  function startEdit(id: LibraryStepId, profile?: LibraryProfile) {
    draft = draftFrom(cfg);
    if (profile) layoutProfile = profile;
    wiz = initialLibraryWizard("edit", libraryStepIndex(id));
  }
  const next = () => { if (wiz) wiz = goNext(wiz, draft); };
  const prev = () => { if (wiz) wiz = goPrev(wiz); };
  const jump = (i: number) => { if (wiz) wiz = goTo(wiz, i, draft); };
  function finish() {
    if (!wiz || !canFinish(wiz, draft)) return;
    encoder.setLibrarySort(commitDraft(draft, wiz.mode));
    wiz = null;
  }
  const cancel = () => { wiz = null; };

  // Pas encore configurée (première ouverture, ou après une réinitialisation) : on est guidé d'emblée.
  $effect(() => { if (wiz === null && !configured) startSetup(); });

  // ─── Aperçu (Rust) ─────────────────────────────────────────────────────────
  // Résumé : la config réelle. Assistant : le brouillon, et seulement au récapitulatif (inutile de calculer avant).
  let previewCfg = $derived<LibrarySortConfig | null>(wiz ? (wiz.step === LIBRARY_LAST ? { ...draft, enabled: true } : null) : cfg);
  let pcfg = $derived<LibrarySortConfig>(previewCfg ?? cfg);
  let previews = $state<Partial<Record<LibraryProfile, LibraryPreview>>>({});
  let seq = 0;
  $effect(() => {
    const c = previewCfg;
    if (!c) return;
    const snapshot = $state.snapshot(c);
    const mine = ++seq; // ignore les réponses d'une frappe déjà dépassée
    void (async () => {
      const out: Partial<Record<LibraryProfile, LibraryPreview>> = {};
      for (const p of LIBRARY_PROFILES) {
        const { job, fileName } = exampleLibraryJob(p, snapshot);
        try {
          out[p] = await invoke<LibraryPreview>("preview_library_path", { job, fileName });
        } catch (e) {
          out[p] = { status: "kept", reason: String(e) };
        }
      }
      if (mine === seq) previews = out;
    })();
  });

  function previewText(p: LibraryPreview | undefined): { text: string; tone: "ok" | "off" | "warn" } {
    if (!p) return { text: "…", tone: "off" };
    if (p.status === "ok") return { text: p.path ?? p.dir ?? "", tone: "ok" };
    if (p.status === "kept") return { text: `Non trié : ${p.reason ?? "réglage incomplet"}`, tone: "warn" };
    return { text: "Ce type n'est pas trié.", tone: "off" };
  }

  /** Étiquette (à droite de chaque dossier) du bloc qu'il illustre — seulement si le nombre de niveaux colle aux blocs. */
  function levelTags(parts: TemplateParts | null, count: number): (string | undefined)[] {
    if (!parts) return [];
    const tags: string[] = [];
    if (parts.category.trim()) tags.push("catégorie");
    tags.push("titre");
    if (parts.season !== "none") tags.push("saison");
    return tags.length === count ? tags : [];
  }

  // Un type d'exemple parmi ceux qui sont rangés
  let exProfile = $state<LibraryProfile>("series");
  let exOptions = $derived(LIBRARY_PROFILES.filter((p) => pcfg[p].enabled).map((p) => ({ id: p, label: LIBRARY_PROFILE_LABELS[p] })));
  let shown = $derived<LibraryProfile>(pcfg[exProfile].enabled ? exProfile : (exOptions[0]?.id ?? exProfile));
  let shownPv = $derived(previews[shown]);
  let shownParts = $derived(parseLibraryTemplate(pcfg[shown].template));
  let shownTree = $derived(libraryTreeOf(shownPv?.status === "ok" ? shownPv.path : undefined, pcfg[shown].root.trim() || pcfg.root));
  let shownMsg = $derived(!pcfg.enabled
    ? { text: "Le tri est désactivé : le fichier encodé reste dans le dossier de sortie.", tone: "off" as const }
    : previewText(shownPv));

  // ─── Étapes : petites aides ────────────────────────────────────────────────
  let rootMsg = $derived(draft.root.trim() ? rootProblem(draft) : null);
  let typesMsg = $derived(typesProblem(draft));
  let draftSeasonAsked = $derived(asksAboutSeason(draft));

  const toggleType = (p: LibraryProfile, on: boolean) => { draft = withProfileEnabled(draft, p, on); };
  const pickLayout = (id: LibraryLayoutId) => { draft = withProfileLayout(draft, curProfile, id); };
  const pickLayoutForAll = (id: LibraryLayoutId) => { draft = withLayout(draft, id); };
  function setParts(profile: LibraryProfile, parts: TemplateParts, patch: Partial<TemplateParts>) {
    draft = withProfileTemplate(draft, profile, buildLibraryTemplate({ ...parts, ...patch }));
  }
  /** Entrée / Espace activent une carte (ce sont des <div role="radio|checkbox">, comme les cartes d'organisation d'avant). */
  function onActivate(e: KeyboardEvent, run: () => void) {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); run(); }
  }

  function setAllTypes(on: boolean) {
    let c = draft;
    for (const p of LIBRARY_PROFILES) c = withProfileEnabled(c, p, on);
    draft = c;
  }

  async function browse(apply: (dir: string) => void) {
    try {
      const dialog = await import("@tauri-apps/plugin-dialog");
      const selected = await dialog.open({ directory: true });
      if (selected && typeof selected === "string") apply(selected);
    } catch (e) {
      console.warn("[library] sélection de dossier impossible", e);
    }
  }
</script>

<!-- ─── Réponses à choix unique, en cartes « bouton radio » (descriptions lisibles, pas de petits segments) ─── -->
{#snippet choices(opts: readonly { id: string; label: string; desc: string }[], value: string, pick: (id: string) => void, label: string)}
  <div class="choices" role="radiogroup" aria-label={label}>
    {#each opts as o (o.id)}
      {@const on = value === o.id}
      <div role="radio" aria-checked={on} tabindex="0" class={["choice", on && "on"]}
        onclick={() => pick(o.id)} onkeydown={(e) => onActivate(e, () => pick(o.id))}>
        <span class="choice-dot" aria-hidden="true">{#if on}<Check size={11} />{/if}</span>
        <span class="choice-text">
          <span class="choice-title">{o.label}</span>
          <span class="choice-desc">{o.desc}</span>
        </span>
      </div>
    {/each}
  </div>
{/snippet}

<!-- ─── Aperçu réel (Rust) : arborescence d'un fichier d'exemple, au type de votre choix ─── -->
{#snippet previewBlock()}
  {#if exOptions.length > 0}
    <Segmented options={exOptions} value={shown} label="Type de l'exemple" onchange={(id) => (exProfile = id)} />
    {#if shownTree}
      <div class="demo">
        <FolderTree label={`Aperçu : ${LIBRARY_PROFILE_LABELS[shown]}`} root={shownTree.root} folders={shownTree.folders} file={shownTree.file}
          tags={levelTags(shownParts, shownTree.folders.length)} />
      </div>
    {:else}
      <p class="msg msg--{shownMsg.tone}">{shownMsg.text}</p>
    {/if}
  {:else}
    <p class="msg msg--off">Aucun type n'est coché : rien ne sera rangé.</p>
  {/if}
{/snippet}

<!-- ═══════════════ ASSISTANT : une étape = une question ═══════════════ -->
{#snippet rootStep()}
  <SettingGroup title="Dossier de la bibliothèque" description="Chemin complet, par exemple D:\Médias ou \\NAS\Médias." padded>
    <div class="path">
      <Field size="md" mono class="flex-1 min-w-0" value={draft.root} placeholder="D:\Médias" spellcheck="false"
        invalid={rootMsg !== null} aria-label="Racine de la bibliothèque"
        oninput={(e) => (draft.root = (e.target as HTMLInputElement).value)}
        onkeydown={(e: KeyboardEvent) => { if (e.key === "Enter" && wiz && canGoNext(wiz, draft)) next(); }} />
      <Button variant="secondary" onclick={() => browse((d) => (draft.root = d))}>
        <FolderOpen size={14} /> Parcourir…
      </Button>
    </div>
    {#if rootMsg}<Note tone="warn">{rootMsg}</Note>{/if}
  </SettingGroup>
  <Note>Seul le dossier change : le nom du fichier vient toujours du Nommage. Un fichier existant n'est jamais écrasé.</Note>
{/snippet}

{#snippet typesStep()}
  <SettingGroup title="Types de contenu" description="Cliquez pour cocher ou décocher. Le type de chaque fichier est reconnu automatiquement (voir Détection)." padded>
    <div class="cards cards--types" role="group" aria-label="Types de contenu à ranger">
      {#each LIBRARY_PROFILES as p (p)}
        {@const on = draft[p].enabled}
        <div role="checkbox" aria-checked={on} tabindex="0" class={["card", on && "on"]}
          onclick={() => toggleType(p, !on)} onkeydown={(e) => onActivate(e, () => toggleType(p, !on))}>
          <span class="card-head">
            <span class="card-title">{LIBRARY_PROFILE_LABELS[p]}</span>
            {#if on}<span class="card-check" aria-hidden="true"><Check size={14} /></span>{/if}
          </span>
          <span class="card-desc">ex. {LIBRARY_EXAMPLES[p].file}</span>
        </div>
      {/each}
    </div>
    <div class="bulk">
      <Button variant="ghost" size="sm" onclick={() => setAllTypes(true)}>Tout cocher</Button>
      <Button variant="ghost" size="sm" onclick={() => setAllTypes(false)}>Tout décocher</Button>
    </div>
    {#if typesMsg}<Note tone="warn">{typesMsg}</Note>{/if}
  </SettingGroup>
{/snippet}

{#snippet layoutStep()}
  <Segmented options={tabs} value={curProfile} label="Type de contenu à organiser" onchange={(id) => (layoutProfile = id)} />
  {@const p = curProfile}
  {@const rule = draft[p]}
  {@const parts = parseLibraryTemplate(rule.template)}
  {@const now = detectProfileLayout(draft, p)}
  <SettingGroup title={`Schéma : ${LIBRARY_PROFILE_LABELS[p]}`} description="Chaque carte montre où irait un fichier de ce type." padded>
    <div class="cards cards--layouts" role="radiogroup" aria-label={`Organisation des dossiers : ${LIBRARY_PROFILE_LABELS[p]}`}>
      {#each LIBRARY_LAYOUTS as l (l.id)}
        {@const on = now === l.id}
        <div role="radio" aria-checked={on} tabindex="0" class={["card", "card--layout", on && "on"]}
          onclick={() => pickLayout(l.id)} onkeydown={(e) => onActivate(e, () => pickLayout(l.id))}>
          <span class="card-head">
            <span class="card-title">{l.label}</span>
            {#if on}<span class="card-check" aria-hidden="true"><Check size={14} /></span>{/if}
          </span>
          <span class="card-desc">{l.desc}</span>
          <span class="layout-demo">
            <FolderTree compact label={`${l.label} : ${LIBRARY_PROFILE_LABELS[p]}`} root="Bibliothèque"
              folders={illustrateTemplate(l.templates[p], LIBRARY_EXAMPLES[p])} file={LIBRARY_EXAMPLES[p].file} />
          </span>
        </div>
      {/each}
    </div>
    <div class="bulk">
      <Button variant="ghost" size="sm" disabled={now === "custom"} onclick={() => now !== "custom" && pickLayoutForAll(now)}>
        Appliquer ce schéma à tous les types
      </Button>
    </div>
  </SettingGroup>

  <SettingGroup title="Ajuster ce type" description="Facultatif : affinez la structure ou donnez à ce type son propre dossier.">
    {#if parts}
      <SettingRow title="Dossier de catégorie" description="Un dossier devant celui du titre (ex. Séries). Vide = aucun." stacked>
        <Field size="sm" value={parts.category} spellcheck="false" placeholder="ex. Séries" aria-label={`Dossier de catégorie : ${LIBRARY_PROFILE_LABELS[p]}`}
          oninput={(e) => setParts(p, parts, { category: (e.target as HTMLInputElement).value })} />
      </SettingRow>
      <SettingRow title="Ajouter l'année au dossier du titre" description="Dune (2021) au lieu de Dune.">
        <Switch checked={parts.year} label={`Année dans le dossier du titre : ${LIBRARY_PROFILE_LABELS[p]}`} onchange={(v) => setParts(p, parts, { year: v })} />
      </SettingRow>
      {#if profileHasSeason(p) || parts.season !== "none"}
        <SettingRow title="Dossier par saison" stacked>
          <Segmented options={SEASON_STYLE_OPTIONS} value={parts.season} label={`Dossier de saison : ${LIBRARY_PROFILE_LABELS[p]}`}
            onchange={(id) => setParts(p, parts, { season: id })} />
        </SettingRow>
        {#if parts.season !== "none"}
          <SettingRow title="Texte devant le numéro de saison" description="Vide = numéro seul." stacked>
            <Field size="sm" value={parts.seasonLabel} spellcheck="false" placeholder="Saison" aria-label={`Texte du dossier de saison : ${LIBRARY_PROFILE_LABELS[p]}`}
              oninput={(e) => setParts(p, parts, { seasonLabel: (e.target as HTMLInputElement).value })} />
          </SettingRow>
        {/if}
      {/if}
    {:else}
      <SettingRow title="Modèle personnalisé" description="Ce type utilise un modèle texte libre, conservé tel quel : choisissez un schéma ci-dessus pour le remplacer, ou modifiez-le dans Options avancées." stacked>
        <code class="tpl">{rule.template}</code>
      </SettingRow>
    {/if}
    <SettingRow title="Dossier racine propre à ce type" description="Vide = la racine de la bibliothèque." stacked>
      <div class="path">
        <Field size="sm" mono class="flex-1 min-w-0" value={rule.root} spellcheck="false" placeholder={draft.root || "D:\\Médias"}
          aria-label={`Racine : ${LIBRARY_PROFILE_LABELS[p]}`}
          oninput={(e) => (draft = withProfileRoot(draft, p, (e.target as HTMLInputElement).value))} />
        <Button variant="secondary" size="sm" aria-label="Parcourir" title="Parcourir" onclick={() => browse((d) => (draft = withProfileRoot(draft, p, d)))}>
          <FolderOpen size={14} />
        </Button>
      </div>
    </SettingRow>
  </SettingGroup>
{/snippet}

{#snippet casesStep()}
  {#if draftSeasonAsked}
    <SettingGroup title="Si la saison est introuvable" description="Par exemple un épisode absolu comme EP1180, sans numéro de saison." padded>
      {@render choices(NO_SEASON_OPTIONS, draft.no_season, (id) => (draft.no_season = id as NoSeasonPolicy), "Saison introuvable")}
    </SettingGroup>
  {/if}
  <SettingGroup title="Si le fichier existe déjà" description="Un fichier de même nom est déjà rangé dans le dossier de destination." padded>
    {@render choices(EXISTS_OPTIONS, draft.if_exists, (id) => (draft.if_exists = id as LibraryExistsPolicy), "Fichier déjà présent")}
  </SettingGroup>
  <SettingGroup title="Source du titre" description="D'où vient le nom du dossier du film ou de la série." padded>
    {@render choices(TITLE_SOURCE_CHOICES, draft.title_source, (id) => (draft.title_source = id as TitleSource), "Source du titre")}
  </SettingGroup>
{/snippet}

{#snippet controlStep()}
  <SettingGroup title="Valider les déplacements" description="Quand voir le tableau « fichier → destination » ?" padded>
    {@render choices(REVIEW_OPTIONS, draft.review, (id) => (draft.review = id as LibraryReviewMode), "Validation des déplacements")}
  </SettingGroup>
  <SettingGroup title="Garde-fous">
    <SettingRow title="Réutiliser un dossier de titre déjà présent" description="« dark », « Dark » et « Dark (2017) » vont dans le même dossier s'il existe. Un film d'une autre année n'est jamais fusionné.">
      <Switch checked={draft.merge_variants} label="Réutiliser un dossier de titre déjà présent" onchange={(v) => (draft.merge_variants = v)} />
    </SettingRow>
    <SettingRow title="Trier seulement si la vérification est OK" description="Un échec de vérification bloque toujours le tri ; l'avertissement le bloque aussi si coché.">
      <Switch checked={draft.only_if_verified} label="Trier seulement si la vérification est OK" onchange={(v) => (draft.only_if_verified = v)} />
    </SettingRow>
  </SettingGroup>
{/snippet}

{#snippet recapStep()}
  <SettingGroup title="Vos choix" padded>
    <dl class="recap">
      <dt>Racine</dt><dd class="mono">{draftSummary.root}</dd>
      <dt>Types rangés</dt><dd>{draftSummary.types}</dd>
      {#each draftSummary.perType as t (t.profile)}
        <dt>{t.label}</dt><dd>{t.layout}{#if t.root} · <span class="mono">{t.root}</span>{/if}</dd>
      {/each}
      {#if draftSeasonAsked}<dt>Saison introuvable</dt><dd>{draftSummary.noSeason}</dd>{/if}
      <dt>Fichier déjà présent</dt><dd>{draftSummary.ifExists}</dd>
      <dt>Source du titre</dt><dd>{draftSummary.titleSource}</dd>
      <dt>Validation</dt><dd>{draftSummary.review}</dd>
    </dl>
  </SettingGroup>
  <SettingGroup title="Aperçu" description="Où serait rangé un fichier d'exemple avec ces choix (calcul réel de l'encodage)." padded>
    {@render previewBlock()}
  </SettingGroup>
  {#if wiz?.mode === "setup"}
    <Note>Le tri s'activera en cliquant sur « Activer le tri ». Vous pourrez ensuite tout modifier, ligne par ligne, depuis cette fenêtre.</Note>
  {/if}
{/snippet}

{#snippet body(step: number)}
  {#if step === 0}{@render rootStep()}
  {:else if step === 1}{@render typesStep()}
  {:else if step === 2}{@render layoutStep()}
  {:else if step === 3}{@render casesStep()}
  {:else if step === 4}{@render controlStep()}
  {:else}{@render recapStep()}{/if}
{/snippet}

<!-- ═══════════════ RÉSUMÉ : une ligne par réponse, « Modifier » ouvre l'assistant sur la bonne étape ═══════════════ -->
{#snippet item(title: string, value: string, step: LibraryStepId, profile?: LibraryProfile)}
  <SettingRow {title}>
    <span class="val" title={value}>{value}</span>
    <Button variant="secondary" size="sm" aria-label={`Modifier : ${title}`} onclick={() => startEdit(step, profile)}>
      <Pencil size={12} /> Modifier
    </Button>
  </SettingRow>
{/snippet}

<SettingPage title="Bibliothèque">
  {#if wiz}
    <LibraryWizard wizard={wiz} {draft} onprev={prev} onnext={next} ongoto={jump} onfinish={finish}
      oncancel={configured ? cancel : undefined} {body} />
  {:else}
    <SettingGroup title="Activation" description="Le fichier encodé est rangé dans votre bibliothèque selon son titre et sa saison. Désactivé : il reste dans le dossier de sortie.">
      <SettingRow title="Trier automatiquement les fichiers encodés" description="Seul le dossier change : le nom du fichier vient du Nommage.">
        <Switch checked={enabled} label="Trier automatiquement les fichiers encodés" onchange={(v) => encoder.patchLibrarySort({ enabled: v })} />
      </SettingRow>
    </SettingGroup>

    <SettingGroup title="Emplacement" description="Cliquez sur « Modifier » : l'assistant s'ouvre directement sur la bonne question.">
      {@render item("Racine de la bibliothèque", summary.root, "root")}
      {@render item("Types de contenu rangés", summary.types, "types")}
    </SettingGroup>

    <SettingGroup title="Organisation des dossiers" description="Chaque type a sa propre structure.">
      {#each summary.perType as t (t.profile)}
        {@render item(t.label, t.root ? `${t.layout} · ${t.root}` : t.layout, "layout", t.profile)}
      {/each}
    </SettingGroup>

    <SettingGroup title="Cas particuliers">
      {#if seasonAsked}{@render item("Si la saison est introuvable", summary.noSeason, "cases")}{/if}
      {@render item("Si le fichier existe déjà", summary.ifExists, "cases")}
      {@render item("Source du titre", summary.titleSource, "cases")}
    </SettingGroup>

    <SettingGroup title="Contrôle avant déplacement">
      {@render item("Valider les déplacements", summary.review, "control")}
      {@render item("Réutiliser un dossier de titre déjà présent", summary.mergeVariants, "control")}
      {@render item("Trier seulement si la vérification est OK", summary.onlyIfVerified, "control")}
    </SettingGroup>

    <SettingGroup title="Aperçu" description="Où serait rangé un fichier d'exemple avec vos réglages (calcul réel de l'encodage)." padded>
      {@render previewBlock()}
    </SettingGroup>

    <div class="again">
      <Button variant="secondary" size="sm" onclick={startSetup}><WandSparkles size={13} /> Reprendre pas à pas</Button>
    </div>

    <details class="adv">
      <summary>Options avancées</summary>
      <div class="adv-body">
        <SettingGroup title="Modèle texte par type" description="Pour les structures que l'assistant ne propose pas. Les structures simples se règlent dans « Modifier » › Organisation des dossiers.">
          {#each LIBRARY_PROFILES as profile (profile)}
            {@const rule = cfg[profile]}
            <SettingRow title={LIBRARY_PROFILE_LABELS[profile]} stacked disabled={!enabled}>
              <div class="path">
                <Field size="sm" mono class="flex-1 min-w-0" value={rule.template} spellcheck="false"
                  placeholder={DEFAULT_LIBRARY_TEMPLATES[profile]} disabled={!enabled}
                  aria-label={`Modèle de dossier : ${LIBRARY_PROFILE_LABELS[profile]}`}
                  oninput={(e) => encoder.setLibraryRule(profile, { template: (e.target as HTMLInputElement).value })} />
                <Button variant="secondary" size="sm" title="Modèle par défaut" aria-label="Modèle par défaut"
                  disabled={!enabled || rule.template === DEFAULT_LIBRARY_TEMPLATES[profile]}
                  onclick={() => encoder.setLibraryRule(profile, { template: DEFAULT_LIBRARY_TEMPLATES[profile] })}>
                  <RotateCcw size={14} />
                </Button>
              </div>
            </SettingRow>
          {/each}
        </SettingGroup>

        <SettingGroup title="Modèles de dossier">
          <SettingRow title="Jetons disponibles" stacked>
            {#snippet below()}
              <ul class="tokens">
                {#each LIBRARY_TOKENS as t (t.token)}
                  <li><code>{t.token}</code> <span>{t.desc} — ex. <code>{t.example}</code></span></li>
                {/each}
              </ul>
              <Note>Séparez les dossiers par <code>/</code>. Un jeton vide est retiré proprement (<code>Dune ()</code> devient <code>Dune</code>). Un modèle ne peut jamais sortir de la racine.</Note>
            {/snippet}
          </SettingRow>
        </SettingGroup>

        <SettingGroup title="Réinitialiser">
          <SettingRow title="Rétablir les réglages par défaut de la bibliothèque" description="Tri désactivé, schéma « Par catégorie », racines vides. L'assistant se rouvre ensuite.">
            <Button variant="secondary" size="sm" disabled={isDefault} onclick={() => encoder.setLibrarySort(defaultLibrarySortConfig())}>Réinitialiser</Button>
          </SettingRow>
        </SettingGroup>
      </div>
    </details>
  {/if}
</SettingPage>

<style>
  .path { display: flex; align-items: center; gap: 6px; }
  .tpl { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text); overflow-wrap: anywhere; }
  .again { display: flex; justify-content: flex-start; padding: 0 var(--sp-1); }

  /* Résumé : valeur à droite de chaque ligne, avant le bouton « Modifier » */
  .val { max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }

  /* Cartes cliquables (types de contenu, schémas d'organisation) : <div role="radio|checkbox">, clavier géré par onActivate */
  .cards { display: grid; gap: var(--sp-4, 12px); }
  .cards--types { grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); }
  .cards--layouts { grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); }
  .card {
    display: flex; flex-direction: column; align-items: stretch; gap: var(--sp-3, 10px); padding: var(--sp-4, 12px); margin: 0;
    color: inherit;
    border: 1px solid var(--row-line); border-radius: var(--radius-md, 8px); background: var(--color-surface);
  }
  .card:hover { background: var(--row-hover); }
  .card.on { border-color: var(--color-accent); box-shadow: var(--sh-mark); }
  .card:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
  .card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .card-title { font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .card-check { display: inline-flex; color: var(--color-accent); }
  .card-desc { font-size: var(--fs-xs); line-height: 1.45; color: var(--color-subtext); }
  .layout-demo { display: flex; flex-direction: column; gap: var(--sp-3, 10px); margin-top: auto; padding-top: var(--sp-3, 10px); border-top: 1px solid var(--row-line); }
  .bulk { display: flex; gap: var(--sp-2, 6px); margin-top: var(--sp-3, 10px); }

  /* Réponses à choix unique */
  .choices { display: flex; flex-direction: column; gap: var(--sp-3, 8px); }
  .choice {
    display: flex; align-items: flex-start; gap: var(--sp-4, 12px); width: 100%; padding: var(--sp-3, 10px) var(--sp-4, 12px); margin: 0;
    color: inherit;
    border: 1px solid var(--row-line); border-radius: var(--radius-md, 8px); background: var(--color-surface);
  }
  .choice:hover { background: var(--row-hover); }
  .choice.on { border-color: var(--color-accent); box-shadow: var(--sh-mark); }
  .choice:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
  .choice-dot {
    display: inline-flex; flex: none; align-items: center; justify-content: center; width: 16px; height: 16px; margin-top: 1px;
    border: 1px solid var(--color-border2); border-radius: 50%; color: var(--color-accent);
  }
  .choice.on .choice-dot { border-color: var(--color-accent); }
  .choice-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .choice-title { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .choice-desc { font-size: var(--fs-xs); line-height: 1.45; color: var(--color-subtext); }

  /* Récapitulatif */
  .recap { display: grid; grid-template-columns: max-content 1fr; gap: 6px var(--sp-5, 16px); margin: 0; font-size: var(--fs-sm); }
  .recap dt { color: var(--color-subtext); }
  .recap dd { margin: 0; min-width: 0; overflow-wrap: anywhere; color: var(--color-text); }
  .recap .mono { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); }

  /* Aperçu */
  .demo { margin-top: var(--sp-4, 12px); padding: var(--sp-4, 12px); border: 1px solid var(--row-line); border-radius: var(--radius-md, 8px); background: var(--color-muted); }
  .msg { margin: var(--sp-3, 10px) 0 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .msg--warn { color: var(--color-warning); }

  /* Options avancées */
  .adv > summary { font-size: var(--fs-md); font-weight: 600; color: var(--color-text); padding: 0 var(--sp-1); }
  .adv > summary:hover { color: var(--color-text); }
  .adv-body { display: flex; flex-direction: column; gap: var(--win-gap, 24px); padding-top: var(--sp-4); }
  .tokens { list-style: none; margin: 0 0 var(--sp-3, 10px); padding: 0; display: flex; flex-direction: column; gap: 4px; font-size: var(--fs-xs); color: var(--color-subtext); }
  .tokens code { color: var(--color-text); }
</style>

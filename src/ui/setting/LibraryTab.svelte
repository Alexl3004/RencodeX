<script lang="ts">
  // LibraryTab.svelte — Paramètres › Bibliothèque : tri automatique du fichier ENCODÉ.
  // Écran en 4 étapes, du plus simple au plus fin : Activation (interrupteur + racine) → Organisation (3 cartes
  // illustrées : un schéma pour tous les types) → Types de contenu (pastilles à cocher) → Aperçu (arborescence réelle,
  // calculée par Rust). Tout le reste (modèle et racine par type, cas particuliers…) est replié sous « Options avancées ».
  import { Button, Field, Note, Segmented, SettingGroup, SettingPage, SettingRow, Switch } from "#components/base";
  import { Check, FolderOpen, RotateCcw } from "@lucide/svelte";
  import { invoke } from "@tauri-apps/api/core";
  import FolderTree from "./FolderTree.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { LibraryPreview, LibraryProfile } from "#lib/stores/types";
  import {
    LIBRARY_PROFILES, LIBRARY_PROFILE_LABELS, LIBRARY_TOKENS, NO_SEASON_OPTIONS, EXISTS_OPTIONS,
    TITLE_SOURCE_OPTIONS, REVIEW_OPTIONS, DEFAULT_LIBRARY_TEMPLATES, exampleLibraryJob, isDefaultLibrarySortConfig,
    defaultLibrarySortConfig, SEASON_STYLE_OPTIONS, libraryTreeOf, LIBRARY_LAYOUTS, LIBRARY_EXAMPLES,
    detectLibraryLayout, withLibraryLayout, illustrateTemplate, sanitizeLibrarySortConfig, type LibraryLayoutId, parseLibraryTemplate, buildLibraryTemplate, profileHasSeason,
    type TemplateParts,
  } from "#lib/stores/encoding/librarySort";

  let cfg = $derived(encoder.librarySort);
  let enabled = $derived(cfg.enabled);
  let noSeasonDesc = $derived(NO_SEASON_OPTIONS.find((o) => o.id === cfg.no_season)?.desc ?? "");
  let reviewDesc = $derived(REVIEW_OPTIONS.find((o) => o.id === cfg.review)?.desc ?? "");
  let existsDesc = $derived(EXISTS_OPTIONS.find((o) => o.id === cfg.if_exists)?.desc ?? "");
  let isDefault = $derived(isDefaultLibrarySortConfig(cfg));

  // ─── Aperçu (Rust) ─────────────────────────────────────────────────────────
  let previews = $state<Partial<Record<LibraryProfile, LibraryPreview>>>({});
  let seq = 0;
  $effect(() => {
    const snapshot = $state.snapshot(cfg);
    const mine = ++seq; // ignore les réponses d'une frappe déjà dépassée
    void (async () => {
      const next: Partial<Record<LibraryProfile, LibraryPreview>> = {};
      for (const p of LIBRARY_PROFILES) {
        const { job, fileName } = exampleLibraryJob(p, snapshot);
        try {
          next[p] = await invoke<LibraryPreview>("preview_library_path", { job, fileName });
        } catch (e) {
          next[p] = { status: "kept", reason: String(e) };
        }
      }
      if (mine === seq) previews = next;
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

  // ─── Étape « Organisation » ────────────────────────────────────────────────
  let layout = $derived(detectLibraryLayout(cfg));
  function pickLayout(id: LibraryLayoutId) {
    if (!enabled || id === layout) return;
    encoder.setLibrarySort(withLibraryLayout(sanitizeLibrarySortConfig(cfg), id));
  }
  function onCardKey(e: KeyboardEvent, id: LibraryLayoutId) {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pickLayout(id); }
  }

  // ─── Étape « Aperçu » : un type d'exemple parmi ceux qui sont rangés ───────
  let exProfile = $state<LibraryProfile>("series");
  let exOptions = $derived(LIBRARY_PROFILES.filter((p) => cfg[p].enabled).map((p) => ({ id: p, label: LIBRARY_PROFILE_LABELS[p] })));
  let shown = $derived<LibraryProfile>(cfg[exProfile].enabled ? exProfile : (exOptions[0]?.id ?? exProfile));
  let shownPv = $derived(previews[shown]);
  let shownParts = $derived(parseLibraryTemplate(cfg[shown].template));
  let shownTree = $derived(libraryTreeOf(shownPv?.status === "ok" ? shownPv.path : undefined, cfg[shown].root.trim() || cfg.root));
  let shownMsg = $derived(!enabled
    ? { text: "Le tri est désactivé : le fichier encodé reste dans le dossier de sortie.", tone: "off" as const }
    : previewText(shownPv));

  /** Modifie un bloc de la structure d'un type : le modèle texte est reconstruit (Rust ne voit que la chaîne). */
  function setParts(profile: LibraryProfile, parts: TemplateParts, patch: Partial<TemplateParts>) {
    encoder.setLibraryRule(profile, { template: buildLibraryTemplate({ ...parts, ...patch }) });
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
<SettingPage title="Bibliothèque">
  <SettingGroup title="Activation" description="Le fichier encodé est rangé dans votre bibliothèque selon son titre et sa saison. Désactivé : il reste dans le dossier de sortie.">
    <SettingRow title="Trier automatiquement les fichiers encodés" description="Seul le dossier change : le nom du fichier vient du Nommage.">
      <Switch checked={enabled} label="Trier automatiquement les fichiers encodés" onchange={(v) => encoder.patchLibrarySort({ enabled: v })} />
    </SettingRow>

    <SettingRow title="Racine de la bibliothèque" description="Le dossier qui contient tout le reste (chemin absolu, par exemple D:\Médias)." stacked disabled={!enabled}>
      <div class="path">
        <Field size="sm" mono class="flex-1 min-w-0" value={cfg.root} placeholder="D:\Médias" spellcheck="false" disabled={!enabled}
          aria-label="Racine de la bibliothèque"
          oninput={(e) => encoder.patchLibrarySort({ root: (e.target as HTMLInputElement).value })} />
        <Button variant="secondary" size="sm" aria-label="Parcourir" title="Parcourir" disabled={!enabled}
          onclick={() => browse((d) => encoder.patchLibrarySort({ root: d }))}>
          <FolderOpen size={14} />
        </Button>
      </div>
    </SettingRow>
  </SettingGroup>

  <SettingGroup title="Organisation" description="Choisissez le schéma qui vous parle : il s'applique à tous les types de contenu." padded>
    <div class={["layouts", !enabled && "dim"]} role="radiogroup" aria-label="Organisation des dossiers">
      {#each LIBRARY_LAYOUTS as l (l.id)}
        {@const on = layout === l.id}
        <div class={["layout", on && "on"]} role="radio" aria-checked={on} aria-disabled={!enabled} tabindex={enabled ? 0 : -1}
          onclick={() => pickLayout(l.id)} onkeydown={(e) => onCardKey(e, l.id)}>
          <div class="layout-head">
            <span class="layout-title">{l.label}</span>
            {#if on}<span class="layout-check" aria-hidden="true"><Check size={14} /></span>{/if}
          </div>
          <p class="layout-desc">{l.desc}</p>
          <div class="layout-demo">
            <FolderTree compact label={`${l.label} : série`} root="Bibliothèque"
              folders={illustrateTemplate(l.templates.series, LIBRARY_EXAMPLES.series)} file={LIBRARY_EXAMPLES.series.file} />
            <FolderTree compact label={`${l.label} : film`} root="Bibliothèque"
              folders={illustrateTemplate(l.templates.movie, LIBRARY_EXAMPLES.movie)} file={LIBRARY_EXAMPLES.movie.file} />
          </div>
        </div>
      {/each}
    </div>
    {#if layout === "custom"}
      <Note>Vos modèles de dossier sont personnalisés (Options avancées › Réglages par type). Choisir un schéma ci-dessus les remplace.</Note>
    {/if}
  </SettingGroup>

  <SettingGroup title="Types de contenu" description="Cochez ce qui doit être rangé. Les autres restent dans le dossier de sortie." padded>
    <div class={["chips", !enabled && "dim"]} role="group" aria-label="Types de contenu à ranger">
      {#each LIBRARY_PROFILES as profile (profile)}
        {@const on = cfg[profile].enabled}
        <Button variant={on ? "primary" : "secondary"} size="sm" class="chip" aria-pressed={on} disabled={!enabled}
          onclick={() => encoder.setLibraryRule(profile, { enabled: !on })}>
          {#if on}<Check size={12} />{/if}{LIBRARY_PROFILE_LABELS[profile]}
        </Button>
      {/each}
    </div>
  </SettingGroup>

  <SettingGroup title="Aperçu" description="Où serait rangé un fichier d'exemple avec vos réglages (calcul réel de l'encodage)." padded>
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
  </SettingGroup>

  <details class="adv">
    <summary>Options avancées</summary>
    <div class="adv-body">
      <SettingGroup title="Réglages par type" description="Modèle de dossier et racine propres à un type. Choisir un schéma plus haut remplace les modèles.">
        {#each LIBRARY_PROFILES as profile (profile)}
          {@const rule = cfg[profile]}
          {@const parts = parseLibraryTemplate(rule.template)}
          {@const custom = rule.template !== DEFAULT_LIBRARY_TEMPLATES[profile] || rule.root.trim() !== ""}
          <SettingRow title={LIBRARY_PROFILE_LABELS[profile]} stacked disabled={!enabled}>
            {#snippet below()}
              <details class="fold">
                <summary>Modifier{custom ? " (modifié)" : ""}</summary>
                <div class="fold-body">
                  {#if parts}
                    <div class="blocks" role="group" aria-label={`Structure des dossiers : ${LIBRARY_PROFILE_LABELS[profile]}`}>
                      <label class="lbl">
                        <span>Dossier de catégorie <em>(vide = aucun)</em></span>
                        <Field size="sm" value={parts.category} spellcheck="false" placeholder="ex. Séries"
                          aria-label={`Dossier de catégorie : ${LIBRARY_PROFILE_LABELS[profile]}`}
                          oninput={(e) => setParts(profile, parts, { category: (e.target as HTMLInputElement).value })} />
                      </label>

                      <div class="opt">
                        <span>Ajouter l'année au dossier du titre <em>(Dune (2021))</em></span>
                        <Switch checked={parts.year} label={`Année dans le dossier du titre : ${LIBRARY_PROFILE_LABELS[profile]}`}
                          onchange={(v) => setParts(profile, parts, { year: v })} />
                      </div>

                      {#if profileHasSeason(profile) || parts.season !== "none"}
                        <div class="lbl">
                          <span>Dossier par saison</span>
                          <Segmented options={SEASON_STYLE_OPTIONS} value={parts.season} label={`Dossier de saison : ${LIBRARY_PROFILE_LABELS[profile]}`}
                            onchange={(id) => setParts(profile, parts, { season: id })} />
                        </div>
                        {#if parts.season !== "none"}
                          <label class="lbl">
                            <span>Texte devant le numéro <em>(vide = numéro seul)</em></span>
                            <Field size="sm" value={parts.seasonLabel} spellcheck="false" placeholder="Saison"
                              aria-label={`Texte du dossier de saison : ${LIBRARY_PROFILE_LABELS[profile]}`}
                              oninput={(e) => setParts(profile, parts, { seasonLabel: (e.target as HTMLInputElement).value })} />
                          </label>
                        {/if}
                      {/if}
                    </div>
                  {:else}
                    <Note tone="warn">Modèle personnalisé : il est conservé tel quel et les blocs ne s'y appliquent pas. Modifiez-le dans « Modèle texte » plus bas, ou revenez à la structure par défaut.</Note>
                    <div>
                      <Button variant="secondary" size="sm" onclick={() => encoder.setLibraryRule(profile, { template: DEFAULT_LIBRARY_TEMPLATES[profile] })}>Revenir à la structure par défaut</Button>
                    </div>
                  {/if}

                  <label class="lbl">
                    <span>Racine propre à ce type <em>(vide = racine de la bibliothèque)</em></span>
                    <div class="path">
                      <Field size="sm" mono class="flex-1 min-w-0" value={rule.root} spellcheck="false"
                        placeholder={cfg.root || "D:\\Médias"} disabled={!enabled}
                        aria-label={`Racine : ${LIBRARY_PROFILE_LABELS[profile]}`}
                        oninput={(e) => encoder.setLibraryRule(profile, { root: (e.target as HTMLInputElement).value })} />
                      <Button variant="secondary" size="sm" aria-label="Parcourir" title="Parcourir" disabled={!enabled}
                        onclick={() => browse((d) => encoder.setLibraryRule(profile, { root: d }))}>
                        <FolderOpen size={14} />
                      </Button>
                    </div>
                  </label>

                  <details class="fold fold--sub" open={!parts}>
                    <summary>Modèle texte</summary>
                    <div class="fold-body">
                      <label class="lbl">
                        <span>Modèle de dossier <em>(jetons : voir plus bas)</em></span>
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
                      </label>
                    </div>
                  </details>
                </div>
              </details>
            {/snippet}
          </SettingRow>
        {/each}
      </SettingGroup>

      <SettingGroup title="Cas particuliers">
        <SettingRow title="Si la saison est introuvable" stacked disabled={!enabled}>
          <fieldset class="bare" disabled={!enabled}>
            <Segmented options={NO_SEASON_OPTIONS} value={cfg.no_season} label="Saison introuvable" onchange={(id) => encoder.patchLibrarySort({ no_season: id })} />
          </fieldset>
          {#snippet below()}<p class="current">{noSeasonDesc}</p>{/snippet}
        </SettingRow>

        <SettingRow title="Si le fichier existe déjà dans la bibliothèque" stacked disabled={!enabled}>
          <fieldset class="bare" disabled={!enabled}>
            <Segmented options={EXISTS_OPTIONS} value={cfg.if_exists} label="Fichier déjà présent" onchange={(id) => encoder.patchLibrarySort({ if_exists: id })} />
          </fieldset>
          {#snippet below()}<p class="current">{existsDesc}</p>{/snippet}
        </SettingRow>

        <SettingRow title="Source du titre" description="Nom du fichier nettoyé, ou titre officiel TMDB quand la base le confirme." stacked disabled={!enabled}>
          <fieldset class="bare" disabled={!enabled}>
            <Segmented options={TITLE_SOURCE_OPTIONS} value={cfg.title_source} label="Source du titre" onchange={(id) => encoder.patchLibrarySort({ title_source: id })} />
          </fieldset>
        </SettingRow>

        <SettingRow title="Trier seulement si la vérification est OK" description="Un échec bloque toujours le tri ; l'avertissement le bloque aussi si coché." disabled={!enabled}>
          <Switch checked={cfg.only_if_verified} label="Trier seulement si la vérification est OK" disabled={!enabled}
            onchange={(v) => encoder.patchLibrarySort({ only_if_verified: v })} />
        </SettingRow>

        <SettingRow title="Réutiliser un dossier de titre déjà présent" description="« dark », « Dark » et « Dark (2017) » vont dans le même dossier s'il existe. Un film d'une autre année n'est jamais fusionné." disabled={!enabled}>
          <Switch checked={cfg.merge_variants} label="Réutiliser un dossier de titre déjà présent" disabled={!enabled}
            onchange={(v) => encoder.patchLibrarySort({ merge_variants: v })} />
        </SettingRow>

        <SettingRow title="Valider les déplacements" description="Voir où chaque fichier ira avant que quoi que ce soit ne bouge." stacked disabled={!enabled}>
          <fieldset class="bare" disabled={!enabled}>
            <Segmented options={REVIEW_OPTIONS} value={cfg.review} label="Validation des déplacements" onchange={(id) => encoder.patchLibrarySort({ review: id })} />
          </fieldset>
          {#snippet below()}<p class="current">{reviewDesc}</p>{/snippet}
        </SettingRow>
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
        <SettingRow title="Rétablir les réglages par défaut de la bibliothèque" description="Tri désactivé, schéma « Par catégorie », racines vides.">
          <Button variant="secondary" size="sm" disabled={isDefault} onclick={() => encoder.setLibrarySort(defaultLibrarySortConfig())}>Réinitialiser</Button>
        </SettingRow>
      </SettingGroup>
    </div>
  </details>
</SettingPage>

<style>
  .bare { margin: 0; padding: 0; border: 0; min-width: 0; }
  .current { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .path { display: flex; align-items: center; gap: 6px; }
  .dim { opacity: 0.5; }

  /* Étape « Organisation » : 3 cartes illustrées */
  .layouts { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: var(--sp-4, 12px); }
  .layout { display: flex; flex-direction: column; gap: var(--sp-3, 10px); padding: var(--sp-4, 12px); border: 1px solid var(--row-line); border-radius: var(--radius-md, 8px); background: var(--color-surface); }
  .layout:hover { background: var(--row-hover); }
  .layout.on { border-color: var(--color-accent); box-shadow: var(--sh-mark); }
  .layout-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .layout-title { font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .layout-check { display: inline-flex; color: var(--color-accent); }
  .layout-desc { margin: 0; font-size: var(--fs-xs); line-height: 1.45; color: var(--color-subtext); }
  .layout-demo { display: flex; flex-direction: column; gap: var(--sp-3, 10px); margin-top: auto; padding-top: var(--sp-3, 10px); border-top: 1px solid var(--row-line); }

  /* Étape « Types de contenu » : pastilles */
  .chips { display: flex; flex-wrap: wrap; gap: var(--sp-3, 8px); }
  .chips :global(.chip) { display: inline-flex; align-items: center; gap: 6px; border-radius: var(--radius-full); }

  /* Étape « Aperçu » */
  .demo { margin-top: var(--sp-4, 12px); padding: var(--sp-4, 12px); border: 1px solid var(--row-line); border-radius: var(--radius-md, 8px); background: var(--color-muted); }
  .msg { margin: var(--sp-3, 10px) 0 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .msg--warn { color: var(--color-warning); }

  /* Options avancées */
  .lbl { display: flex; flex-direction: column; gap: 4px; font-size: var(--fs-xs); color: var(--color-subtext); }
  .lbl em { font-style: normal; color: var(--color-subtext2); }
  .fold summary, .adv > summary { font-size: var(--fs-xs); color: var(--color-subtext); }
  .fold summary:hover, .adv > summary:hover { color: var(--color-text); }
  .fold--sub { margin-top: var(--sp-1, 4px); }
  .blocks { display: flex; flex-direction: column; gap: var(--sp-3, 10px); padding: var(--sp-3, 10px); border: 1px solid var(--row-line); border-radius: var(--radius-md, 8px); }
  .opt { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4, 12px); font-size: var(--fs-xs); color: var(--color-subtext); }
  .opt em { font-style: normal; color: var(--color-subtext2); }
  .fold-body { display: flex; flex-direction: column; gap: var(--sp-3, 10px); padding-top: var(--sp-3, 10px); }
  .adv > summary { font-size: var(--fs-md); font-weight: 600; color: var(--color-text); padding: 0 var(--sp-1); }
  .adv-body { display: flex; flex-direction: column; gap: var(--win-gap, 24px); padding-top: var(--sp-4); }
  .tokens { list-style: none; margin: 0 0 var(--sp-3, 10px); padding: 0; display: flex; flex-direction: column; gap: 4px; font-size: var(--fs-xs); color: var(--color-subtext); }
  .tokens code { color: var(--color-text); }
</style>

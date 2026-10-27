<script lang="ts">
  // LibraryTab.svelte — Paramètres › Bibliothèque : tri automatique du fichier ENCODÉ.
  // Réglages globaux (interrupteur, racine, politiques) + une règle par type de contenu (film, série, animé,
  // film / série d'animation : activée, racine propre, modèle de dossier). L'aperçu de chaque règle vient de
  // Rust (`preview_library_path`) : c'est exactement le chemin que l'encodage produira.
  import { Button, Field, Note, Segmented, SettingGroup, SettingPage, SettingRow, Switch } from "#components/base";
  import { FolderOpen, RotateCcw } from "@lucide/svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { LibraryPreview, LibraryProfile } from "#lib/stores/types";
  import {
    LIBRARY_PROFILES, LIBRARY_PROFILE_LABELS, LIBRARY_TOKENS, NO_SEASON_OPTIONS, EXISTS_OPTIONS,
    TITLE_SOURCE_OPTIONS, REVIEW_OPTIONS, DEFAULT_LIBRARY_TEMPLATES, exampleLibraryJob, isDefaultLibrarySortConfig,
    defaultLibrarySortConfig,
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
  <SettingGroup title="Activation" description="Une fois l'encodage terminé (et vérifié), le fichier produit est rangé dans votre bibliothèque selon son titre et sa saison. Désactivé par défaut : la sortie reste dans le dossier de sortie.">
    <SettingRow title="Trier automatiquement les fichiers encodés" description="Seul le dossier change : le nom du fichier vient du Nommage.">
      <Switch checked={enabled} label="Trier automatiquement les fichiers encodés" onchange={(v) => encoder.patchLibrarySort({ enabled: v })} />
    </SettingRow>

    <SettingRow title="Racine de la bibliothèque" description="Chemin absolu (ex. D:\Médias). Chaque type peut avoir sa propre racine plus bas." stacked disabled={!enabled}>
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

  <SettingGroup title="Types de contenu" description="Une règle par type : le type est celui détecté pour chaque fichier (modifiable à la main dans l'onglet Infos).">
    {#each LIBRARY_PROFILES as profile (profile)}
      {@const rule = cfg[profile]}
      {@const pv = previewText(previews[profile])}
      <SettingRow title={LIBRARY_PROFILE_LABELS[profile]} stacked disabled={!enabled}>
        <div class="rule">
          <div class="rule-head">
            <Switch checked={rule.enabled} label={`Trier les ${LIBRARY_PROFILE_LABELS[profile]}`} disabled={!enabled}
              onchange={(v) => encoder.setLibraryRule(profile, { enabled: v })} />
            <span class="rule-state">{rule.enabled ? "Trié" : "Non trié (reste dans le dossier de sortie)"}</span>
          </div>

          <div class:dim={!enabled || !rule.enabled} class="rule-fields">
            <label class="lbl">
              <span>Modèle de dossier</span>
              <div class="path">
                <Field size="sm" mono class="flex-1 min-w-0" value={rule.template} spellcheck="false"
                  placeholder={DEFAULT_LIBRARY_TEMPLATES[profile]} disabled={!enabled || !rule.enabled}
                  aria-label={`Modèle de dossier : ${LIBRARY_PROFILE_LABELS[profile]}`}
                  oninput={(e) => encoder.setLibraryRule(profile, { template: (e.target as HTMLInputElement).value })} />
                <Button variant="secondary" size="sm" title="Modèle par défaut" aria-label="Modèle par défaut"
                  disabled={!enabled || !rule.enabled || rule.template === DEFAULT_LIBRARY_TEMPLATES[profile]}
                  onclick={() => encoder.setLibraryRule(profile, { template: DEFAULT_LIBRARY_TEMPLATES[profile] })}>
                  <RotateCcw size={14} />
                </Button>
              </div>
            </label>

            <label class="lbl">
              <span>Racine propre à ce type <em>(vide = racine globale)</em></span>
              <div class="path">
                <Field size="sm" mono class="flex-1 min-w-0" value={rule.root} spellcheck="false"
                  placeholder={cfg.root || "D:\\Médias"} disabled={!enabled || !rule.enabled}
                  aria-label={`Racine : ${LIBRARY_PROFILE_LABELS[profile]}`}
                  oninput={(e) => encoder.setLibraryRule(profile, { root: (e.target as HTMLInputElement).value })} />
                <Button variant="secondary" size="sm" aria-label="Parcourir" title="Parcourir" disabled={!enabled || !rule.enabled}
                  onclick={() => browse((d) => encoder.setLibraryRule(profile, { root: d }))}>
                  <FolderOpen size={14} />
                </Button>
              </div>
            </label>
          </div>

          <p class="preview preview--{pv.tone}" title={pv.text}><span class="preview-k">Aperçu</span> {pv.text}</p>
        </div>
      </SettingRow>
    {/each}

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

    <SettingRow title="Trier seulement si la vérification est OK" description="Avec la vérification activée : un échec bloque toujours le tri ; l'avertissement le bloque aussi quand cette option est cochée. Sans vérification, tout est trié." disabled={!enabled}>
      <Switch checked={cfg.only_if_verified} label="Trier seulement si la vérification est OK" disabled={!enabled}
        onchange={(v) => encoder.patchLibrarySort({ only_if_verified: v })} />
    </SettingRow>

    <SettingRow title="Source du titre" description="Nom du fichier nettoyé, ou titre officiel TMDB quand la base le confirme (même principe que le Nommage)." stacked disabled={!enabled}>
      <fieldset class="bare" disabled={!enabled}>
        <Segmented options={TITLE_SOURCE_OPTIONS} value={cfg.title_source} label="Source du titre" onchange={(id) => encoder.patchLibrarySort({ title_source: id })} />
      </fieldset>
    </SettingRow>
  </SettingGroup>

  <SettingGroup title="Validation" description="Utile surtout en configurant les modèles : voyez où chaque fichier irait avant que quoi que ce soit ne bouge.">
    <SettingRow title="Valider les déplacements" stacked disabled={!enabled}>
      <fieldset class="bare" disabled={!enabled}>
        <Segmented options={REVIEW_OPTIONS} value={cfg.review} label="Validation des déplacements" onchange={(id) => encoder.patchLibrarySort({ review: id })} />
      </fieldset>
      {#snippet below()}<p class="current">{reviewDesc}</p>{/snippet}
    </SettingRow>
  </SettingGroup>

  <SettingGroup title="Dossiers existants">
    <SettingRow title="Réutiliser un dossier de titre déjà présent" description="« dark », « Dark » et « Dark (2017) » vont dans le même dossier s'il existe déjà : casse, accents, ponctuation et année entre parenthèses sont ignorés. Un film d'une autre année n'est jamais fusionné." disabled={!enabled}>
      <Switch checked={cfg.merge_variants} label="Réutiliser un dossier de titre déjà présent" disabled={!enabled}
        onchange={(v) => encoder.patchLibrarySort({ merge_variants: v })} />
    </SettingRow>
  </SettingGroup>

  <SettingGroup title="Réinitialiser">
    <SettingRow title="Rétablir les réglages par défaut de la bibliothèque" description="Tri désactivé, modèles d'origine, racines vides.">
      <Button variant="secondary" size="sm" disabled={isDefault} onclick={() => encoder.setLibrarySort(defaultLibrarySortConfig())}>Réinitialiser</Button>
    </SettingRow>
  </SettingGroup>
</SettingPage>

<style>
  .bare { margin: 0; padding: 0; border: 0; min-width: 0; }
  .current { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .path { display: flex; align-items: center; gap: 6px; }
  .rule { display: flex; flex-direction: column; gap: var(--sp-3, 10px); width: 100%; }
  .rule-head { display: flex; align-items: center; gap: 10px; }
  .rule-state { font-size: var(--fs-xs); color: var(--color-subtext); }
  .rule-fields { display: flex; flex-direction: column; gap: var(--sp-3, 10px); }
  .rule-fields.dim { opacity: 0.55; }
  .lbl { display: flex; flex-direction: column; gap: 4px; font-size: var(--fs-xs); color: var(--color-subtext); }
  .lbl em { font-style: normal; color: var(--color-subtext2); }
  .preview { margin: 0; font-size: var(--fs-xs); line-height: 1.5; font-family: var(--font-mono, monospace); overflow-wrap: anywhere; color: var(--color-subtext); }
  .preview-k { font-family: inherit; font-size: var(--fs-2xs); text-transform: uppercase; letter-spacing: 0.06em; color: var(--color-subtext2); margin-right: 6px; }
  .preview--ok { color: var(--color-text); }
  .preview--warn { color: var(--color-warning); }
  .tokens { list-style: none; margin: 0 0 var(--sp-3, 10px); padding: 0; display: flex; flex-direction: column; gap: 4px; font-size: var(--fs-xs); color: var(--color-subtext); }
  .tokens code { color: var(--color-text); }
</style>

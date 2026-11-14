<script lang="ts">
  import { Badge, Button, Field, Note, Segmented, Select, SettingGroup, SettingPage, SettingRow, SettingSection, Switch } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { parseTolerance, VERIFY_OVERRIDE_VALUES, VERIFY_OVERRIDE_LABEL } from "#lib/stores/encoding/verify";
  import type { VerifyCheckId, VerifyCheckOverride } from "#lib/stores/types";
  import { SIZE_GUARD_OPTIONS } from "#lib/stores/encoding/sizeGuard";
  import {
    SOURCE_ACTION_OPTIONS, DEFAULT_SOURCE_MOVE_DIR, isSourceActionEffective,
  } from "#lib/stores/encoding/sourceAction";
  import {
    QUALITY_OPTIONS, QUALITY_COST_WARNING, QUALITY_THRESHOLD_OPTIONS,
    defaultQualityThreshold, parseQualityThreshold,
  } from "#lib/stores/encoding/qualityMetric";
  import { REVEAL_TAB_EVENT } from "#lib/ui/tabsModel";
  import { ChevronRight, FolderOpen } from "@lucide/svelte";

  let enabled = $derived(encoder.verifyEnabled);
  let tolSecs = $derived(encoder.verifyDurationTolSecs);
  let tolPct  = $derived(encoder.verifyDurationTolPct);
  let sizeGuard = $derived(encoder.sizeGuardMode);
  let sizeGuardDesc = $derived(SIZE_GUARD_OPTIONS.find((o) => o.id === sizeGuard)?.desc ?? "");
  let quality = $derived(encoder.qualityMetric);
  let qualityDesc = $derived(QUALITY_OPTIONS.find((o) => o.id === quality)?.desc ?? "");
  let thresholdMode = $derived(encoder.qualityThresholdMode);
  let thresholdDesc = $derived(QUALITY_THRESHOLD_OPTIONS.find((o) => o.id === thresholdMode)?.desc ?? "");
  let threshold = $derived(encoder.qualityThreshold);
  /** Seuil appliqué quand le champ est vide : celui de la métrique choisie. */
  let thresholdDefault = $derived(defaultQualityThreshold(quality));
  let audioCheck = $derived(encoder.audioCheckEnabled);
  let sourceAction = $derived(encoder.sourceAction);
  let sourceMoveDir = $derived(encoder.sourceMoveDir);
  let sourceActionDesc = $derived(SOURCE_ACTION_OPTIONS.find((o) => o.id === sourceAction)?.desc ?? "");
  /** Vrai si l'action peut réellement s'exécuter (elle exige la vérification). */
  let sourceActionLive = $derived(isSourceActionEffective(enabled, sourceAction));

  async function browseMoveDir() {
    try {
      const dialog = await import("@tauri-apps/plugin-dialog");
      const selected = await dialog.open({ directory: true });
      if (selected && typeof selected === "string") encoder.setSourceMoveDir(selected);
    } catch (e) {
      console.error("Plugin dialog non disponible", e);
    }
  }

  type Severity = "failed" | "warning";
  const SEV_TONE = { failed: "danger", warning: "warn", off: "muted" } as const;
  const SEV_LABEL = { failed: "Échec", warning: "Avert.", off: "Ignoré" } as const;
  /** `ids` : critères Rust pilotés par cette ligne (vide = non réglable séparément). */
  interface CheckRow { label: string; desc: string; severity: Severity; ids: VerifyCheckId[] }
  interface CheckGroup { title: string; rows: CheckRow[] }

  /** Ce que la vérification contrôle, par thème (miroir de `services::verify`). */
  const CHECK_GROUPS: CheckGroup[] = [
    { title: "Fichier", rows: [
      { label: "Lecture", desc: "ffprobe lit le fichier sans erreur", severity: "failed", ids: ["probe"] },
      { label: "Durée", desc: "proche de celle de la source (tolérance réglée dans Contrôle)", severity: "failed", ids: ["duration"] },
    ] },
    { title: "Vidéo", rows: [
      { label: "Codec et profil", desc: "HEVC Main 10 ou H.264 High selon le codec choisi en encodage ; codec de la source en copie", severity: "failed", ids: ["video_codec"] },
      { label: "Espace pixel", desc: "4:2:0 10 bits en HEVC, 8 bits en H.264 (encodage seulement)", severity: "failed", ids: ["video_pixfmt"] },
      { label: "Résolution et images/s", desc: "identiques à la source", severity: "failed", ids: ["video_resolution", "video_fps"] },
      { label: "HDR", desc: "primaires, transfert et espace colorimétrique conservés (source HDR)", severity: "failed", ids: ["hdr"] },
      { label: "Dolby Vision", desc: "données RPU présentes si « préserver DV » est activé", severity: "warning", ids: ["dolby_vision"] },
      { label: "Débit", desc: "ni très bas ni très haut pour le CRF choisi (encodage seulement)", severity: "warning", ids: ["video_bitrate"] },
    ] },
    { title: "Pistes audio et sous-titres", rows: [
      { label: "Nombre de pistes", desc: "aucune piste manquante (une piste en trop = avertissement)", severity: "failed", ids: ["video_tracks", "audio_tracks", "subtitle_tracks"] },
      { label: "Langues", desc: "celles demandées (un ordre différent = avertissement)", severity: "failed", ids: ["audio_languages", "sub_languages"] },
      { label: "Piste par défaut", desc: "audio et sous-titres, comme demandé (MP4 : avertissement)", severity: "failed", ids: ["audio_default", "sub_default"] },
      { label: "Piste forcée", desc: "uniquement si vous l'avez imposée à la main", severity: "warning", ids: [] },
      { label: "Synchro audio / vidéo", desc: "départ (start_time) et durée de chaque piste audio proches de la vidéo (départ > 100 ms ou durée très différente : avertissement ; > 500 ms ou > 2 % : échec)", severity: "failed", ids: ["av_sync"] },
      { label: "Volume audio", desc: "piste entièrement muette ou écrêtée (si activé dans Mesures)", severity: "warning", ids: ["audio_levels"] },
    ] },
    { title: "Titres et chapitres", rows: [
      { label: "Titres des pistes audio", desc: "garder, effacer ou normaliser, selon le mode choisi", severity: "warning", ids: ["track_titles"] },
      { label: "Titre du fichier", desc: "conforme au mode choisi", severity: "warning", ids: ["title"] },
      { label: "Chapitres", desc: "supprimés si demandé", severity: "warning", ids: ["chapters"] },
    ] },
  ];
  const CHECK_TOTAL = CHECK_GROUPS.reduce((n, g) => n + g.rows.length, 0);

  let overrides = $derived(encoder.verifyCheckOverrides);
  /** Réglage courant d'une ligne (le premier critère fait foi ; les lignes groupées sont toujours écrites ensemble). */
  function rowMode(r: CheckRow): VerifyCheckOverride | "default" {
    return (r.ids[0] && overrides[r.ids[0]]) || "default";
  }
  function setRowMode(r: CheckRow, value: string) {
    encoder.setVerifyCheckOverride(r.ids, (VERIFY_OVERRIDE_VALUES as readonly string[]).includes(value) ? (value as VerifyCheckOverride) : null);
  }
  /** Sévérité effective affichée : le réglage s'il existe, sinon la sévérité d'origine. */
  function effective(r: CheckRow): "off" | Severity {
    const m = rowMode(r);
    return m === "default" ? r.severity : m;
  }
  let customCount = $derived(Object.keys(overrides).length);
  let customLabel = $derived(customCount > 0 ? `${customCount} personnalisé${customCount > 1 ? "s" : ""}` : "");

  /** Saisie du seuil : vide = défaut de la métrique ; hors plage = ignorée, valeur courante remise. */
  function commitThreshold(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const v = parseQualityThreshold(input.value, quality);
    if (v === null) input.value = threshold === 0 ? "" : String(threshold);
    else encoder.setQualityThreshold(v);
  }

  /** Saisie invalide (vide, négative…) : on ignore et on remet la valeur courante dans le champ. */
  function commit(e: Event, apply: (v: number) => void, current: number) {
    const input = e.currentTarget as HTMLInputElement;
    const v = parseTolerance(input.value);
    if (v === null) input.value = String(current);
    else apply(v);
  }

  // ── Navigation entre sections ────────────────────────────────────────────────────────────────────────────────
  type SectionTitle = "Contrôle" | "Critères" | "Mesures" | "Taille" | "Source";
  let root = $state<HTMLElement | null>(null);
  /** Ouvre une section de la page (même mécanisme que la recherche Ctrl+K : le panneau caché se sélectionne). */
  function openSection(title: SectionTitle) {
    root?.querySelector<HTMLElement>(`[data-tab-panel][aria-label="${title}"]`)?.dispatchEvent(new CustomEvent(REVEAL_TAB_EVENT));
  }

  /** Résumé des autres sections, affiché dans Contrôle : l'état de chaque étape en une ligne. */
  let summary = $derived<{ title: SectionTitle; value: string; idle: boolean }[]>([
    {
      title: "Critères",
      value: enabled ? `${CHECK_TOTAL} critères${customLabel ? ` · ${customLabel}` : " · sévérités par défaut"}` : "Sans effet : contrôle désactivé",
      idle: !enabled,
    },
    {
      title: "Mesures",
      value: [quality === "none" ? null : `Score ${quality.toUpperCase()}`, audioCheck ? "volume audio" : null].filter(Boolean).join(" · ") || "Aucune",
      idle: quality === "none" && !audioCheck,
    },
    {
      title: "Taille",
      value: SIZE_GUARD_OPTIONS.find((o) => o.id === sizeGuard)?.label ?? "—",
      idle: sizeGuard === "off",
    },
    {
      title: "Source",
      value: !enabled ? "Conservée : contrôle désactivé" : (SOURCE_ACTION_OPTIONS.find((o) => o.id === sourceAction)?.label ?? "—"),
      idle: !sourceActionLive,
    },
  ]);
</script>

<!-- Bandeau en tête des sections qui dépendent du contrôle, tant qu'il est coupé. -->
{#snippet needsCheck(what: string)}
  <div class="needs">
    <Note tone="warn">Le contrôle est désactivé : {what}</Note>
    <Button variant="secondary" size="sm" onclick={() => openSection("Contrôle")}>Ouvrir Contrôle</Button>
  </div>
{/snippet}

<div class="vt" bind:this={root}>
<SettingPage title="Vérification" nav>
  <!-- 1 · Contrôle : l'interrupteur, la tolérance, puis le résumé des quatre autres étapes. -->
  <SettingSection title="Contrôle">
    <SettingGroup
      title="Contrôle du fichier produit"
      description="Après chaque encodage, le fichier produit est relu avec ffprobe et comparé à vos réglages. Le résultat s'affiche en badge dans la liste ; cliquez dessus pour ouvrir le rapport détaillé."
    >
      <SettingRow title="Vérifier chaque fichier après l'encodage" description="Par défaut : désactivé. Sans effet sur l'encodage.">
        <Switch checked={enabled} label="Vérifier chaque fichier après l'encodage" onchange={(v) => encoder.setVerifyEnabled(v)} />
      </SettingRow>

      <SettingRow title="Tolérance sur la durée" description="Le plus large des deux s'applique (% de la durée source) ; 0 = neutralisé." disabled={!enabled}>
        <div class="tol">
          <label class="tol-item">
            <span>±</span>
            <Field size="sm" class="w-22"
              type="number" min="0" step="0.5" inputmode="decimal"
              aria-label="Tolérance de durée en secondes"
              value={tolSecs}
              disabled={!enabled}
              onchange={(e) => commit(e, (v) => encoder.setVerifyDurationTolSecs(v), tolSecs)}
            />
            <span>s</span>
          </label>
          <span class="or">ou</span>
          <label class="tol-item">
            <span>±</span>
            <Field size="sm" class="w-22"
              type="number" min="0" step="0.1" inputmode="decimal"
              aria-label="Tolérance de durée en pourcentage de la source"
              value={tolPct}
              disabled={!enabled}
              onchange={(e) => commit(e, (v) => encoder.setVerifyDurationTolPct(v), tolPct)}
            />
            <span>%</span>
          </label>
        </div>
      </SettingRow>
    </SettingGroup>

    <SettingGroup title="Étapes suivantes" description="Ce qui se passe une fois le fichier relu, dans l'ordre du traitement.">
      {#each summary as s (s.title)}
        <SettingRow title={s.title}>
          <span class="sum-v" class:sum-v--idle={s.idle}>{s.value}</span>
          <Button variant="ghost" size="sm" aria-label="Ouvrir la section {s.title}" onclick={() => openSection(s.title)}>
            Modifier <ChevronRight class="ico-sm" aria-hidden="true" />
          </Button>
        </SettingRow>
      {/each}
    </SettingGroup>
  </SettingSection>

  <!-- 2 · Critères : la liste complète, rangée par thème, toujours visible. -->
  <SettingGroup
    title="Critères"
    description="Sévérité de chaque critère pour les prochains encodages. Échec : contenu différent de la demande · Avert. : anomalie à vérifier · Ignoré : retiré du rapport et de la décision sur la source."
    fill
  >
    {#snippet toolbar()}
      <span class="count">{CHECK_TOTAL} critères{customLabel ? ` · ${customLabel}` : ""}</span>
      <Button variant="secondary" size="sm" disabled={customCount === 0} onclick={() => encoder.resetVerifyCheckOverrides()}>
        Tout remettre par défaut
      </Button>
    {/snippet}
    {#if !enabled}{@render needsCheck("les critères ne sont pas évalués.")}{/if}
    <div class="groups">
      {#each CHECK_GROUPS as g (g.title)}
        <div class="group">
          <h4 class="group-title section-title">{g.title}</h4>
          <ul class="rows">
            {#each g.rows as r (r.label)}
              <li class="row" class:row--off={effective(r) === "off"}>
                <span class="row-main">
                  <strong>{r.label}</strong>
                  <span class="row-desc">{r.desc}</span>
                </span>
                {#if r.ids.length > 0}
                  <Select
                    size="sm"
                    class="shrink-0 grow-0 basis-38"
                    value={rowMode(r)}
                    disabled={!enabled}
                    aria-label="Sévérité du critère {r.label}"
                    onchange={(v) => setRowMode(r, v)}
                    options={[
                      { value: "default", label: `Par défaut (${r.severity === "failed" ? "Échec" : "Avert."})` },
                      ...VERIFY_OVERRIDE_VALUES.map((v) => ({ value: v as string, label: VERIFY_OVERRIDE_LABEL[v] })),
                    ]}
                  />
                {:else}
                  <Badge tone={SEV_TONE[r.severity]} title="Suit le réglage de « Piste par défaut »">{SEV_LABEL[r.severity]}</Badge>
                {/if}
              </li>
            {/each}
          </ul>
        </div>
      {/each}
    </div>
    <Note>
      Seuls les réglages que vous avez demandés sont contrôlés : ce que la source portait et que vous
      n'avez pas modifié n'est pas comparé. En MP4, les titres de piste ne sont contrôlés que lorsqu'ils
      doivent être effacés, et un drapeau « par défaut » faux n'est qu'un avertissement.
    </Note>
  </SettingGroup>

  <!-- 3 · Mesures : plus lentes, indépendantes du contrôle (sauf le seuil, critère du rapport). -->
  <SettingGroup title="Mesures" description="Mesures complémentaires, plus lentes. Indépendantes du contrôle, sauf le seuil de qualité.">
    <SettingRow title="Score de qualité">
      <Segmented options={QUALITY_OPTIONS} value={quality} onchange={(id) => encoder.setQualityMetric(id)} label="Score de qualité" />
      {#snippet below()}
        <p class="current">{qualityDesc}</p>
        {#if quality !== "none"}
          <Note tone="warn">{QUALITY_COST_WARNING} Sans libvmaf dans FFmpeg, le score n'est pas calculé : simple avertissement.</Note>
        {/if}
      {/snippet}
    </SettingRow>

    <SettingRow
      title="Seuil de qualité"
      description={quality === "none"
        ? "Choisissez VMAF ou SSIM d'abord."
        : "Critère du rapport. Sous le seuil, une source à déplacer ou à mettre à la corbeille est conservée."}
    >
      <fieldset class="bare" disabled={quality === "none"}>
        <Segmented options={QUALITY_THRESHOLD_OPTIONS} value={thresholdMode} onchange={(id) => encoder.setQualityThresholdMode(id)} label="Seuil de qualité" />
      </fieldset>
      {#snippet below()}
        <p class="current">{thresholdDesc}</p>
        <div class="tol">
          <label class="tol-item">
            <span>Score minimal</span>
            <Field size="sm" class="w-22"
              type="number" min="0"
              step={quality === "ssim" ? 0.01 : 0.5}
              inputmode="decimal"
              aria-label="Score minimal accepté"
              disabled={quality === "none" || thresholdMode === "off"}
              placeholder={thresholdDefault === null ? "" : String(thresholdDefault)}
              value={threshold === 0 ? "" : threshold}
              onchange={commitThreshold}
            />
          </label>
          <span class="or">
            {thresholdDefault === null ? "choisissez d'abord une métrique" : `vide = ${quality === "vmaf" ? "VMAF ≥ 93" : "SSIM ≥ 0,98"}`}
          </span>
        </div>
        {#if !enabled && quality !== "none" && thresholdMode !== "off"}{@render needsCheck("le seuil n'est pas appliqué.")}{/if}
      {/snippet}
    </SettingRow>

    <SettingRow
      title="Contrôler le volume audio"
      description="Détecte une piste muette ou écrêtée (avertissement, jamais un échec). Décode chaque piste de sortie : de quelques secondes à quelques dizaines de secondes par fichier."
    >
      <Switch checked={audioCheck} label="Contrôler le volume audio de chaque piste" onchange={(v) => encoder.setAudioCheckEnabled(v)} />
    </SettingRow>
  </SettingGroup>

  <!-- 4 · Taille -->
  <SettingGroup title="Taille" description="Garde-fou appliqué au réencodage vidéo seulement : une copie (remux) donne une taille voisine de la source, sans que ce soit un échec.">
    <SettingRow title="Si la sortie est plus lourde que la source">
      <Segmented options={SIZE_GUARD_OPTIONS} value={sizeGuard} onchange={(id) => encoder.setSizeGuardMode(id)} label="Taille de la sortie" />
      {#snippet below()}
        <p class="current">{sizeGuardDesc}</p>
        <Note>Seule la sortie peut être supprimée, jamais la source ; un fichier supprimé est marqué « ignoré » et peut être relancé avec « Réessayer ».</Note>
      {/snippet}
    </SettingRow>
  </SettingGroup>

  <!-- 5 · Source -->
  <SettingGroup title="Source" description="Que faire du fichier source quand la vérification est OK. En avertissement ou en échec, il est toujours conservé.">
    {#if !enabled}{@render needsCheck("la source n'est jamais touchée.")}{/if}
    <SettingRow title="Fichier source (vérification OK)" disabled={!enabled}>
      <fieldset class="bare" disabled={!enabled}>
        <Segmented options={SOURCE_ACTION_OPTIONS} value={sourceAction} onchange={(id) => encoder.setSourceAction(id)} label="Fichier source" />
      </fieldset>
      {#snippet below()}
        <p class="current">{sourceActionDesc}</p>

        {#if sourceAction === "move"}
          <div class="path">
            <Field size="sm" mono class="flex-1 min-w-0"
              value={sourceMoveDir}
              placeholder={DEFAULT_SOURCE_MOVE_DIR}
              aria-label="Dossier de déplacement des fichiers source"
              spellcheck="false"
              disabled={!enabled}
              oninput={(e) => encoder.setSourceMoveDir((e.target as HTMLInputElement).value)}
            />
            <Button variant="secondary" size="sm" aria-label="Parcourir" title="Parcourir" disabled={!enabled} onclick={browseMoveDir}>
              <FolderOpen class="ico" />
            </Button>
          </div>
          <Note>
            Chemin relatif (ex. <code>{DEFAULT_SOURCE_MOVE_DIR}</code>) : dossier créé à côté de chaque source.
            Chemin absolu : un seul dossier pour tous les fichiers. Un fichier du même nom n'est jamais écrasé
            (un numéro est ajouté). Les sous-titres externes restent en place.
          </Note>
        {:else if sourceAction === "trash"}
          <Note tone="warn">
            Limite de Windows : un fichier plus gros que la capacité de la corbeille du disque, ou sur un disque
            sans corbeille (réseau, amovible), peut être supprimé définitivement.
          </Note>
        {/if}
      {/snippet}
    </SettingRow>
  </SettingGroup>
</SettingPage>
</div>

<style>
  /* Racine transparente : sert seulement à retrouver les sections de cette page. */
  .vt { display: contents; }

  .bare { margin: 0; padding: 0; border: 0; min-width: 0; }
  /* Seuls les contrôles sont atténués : le texte du bloc reste lisible. */
  .bare:disabled { opacity: 0.5; }
  .current { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }

  .needs { display: flex; align-items: center; gap: var(--sp-4); }
  .needs :global(.note) { flex: 1; min-width: 0; margin: 0; }

  /* Résumé des étapes (section Contrôle) */
  .sum-v { font-size: var(--fs-sm); color: var(--color-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sum-v--idle { color: var(--color-subtext2); }

  .tol { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-4) var(--sp-4); }
  .tol-item { display: inline-flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--color-subtext); }
  .or { font-size: var(--fs-xs); color: var(--color-subtext2); }

  .path { display: flex; align-items: center; gap: var(--sp-3); }

  /* Critères : thèmes en colonnes quand la largeur le permet. */
  .count { font-size: var(--fs-xs); color: var(--color-subtext); }
  .groups {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(calc(var(--ctl-h-md) * 12), 1fr));
    gap: var(--sp-6) var(--sp-7); align-items: start; padding: var(--sp-4) 0;
  }
  .group-title { margin: 0 0 var(--sp-2); }
  .rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .row { display: flex; align-items: center; gap: var(--sp-5); padding: var(--sp-4) 0; border-top: 1px solid var(--color-border); font-size: var(--fs-xs); color: var(--color-subtext); }
  .row:first-child { border-top: 0; }
  .row--off .row-main { opacity: 0.5; }
  .row-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; line-height: 1.4; }
  .row-desc { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .row-main strong { font-weight: 600; color: var(--color-text); }
</style>

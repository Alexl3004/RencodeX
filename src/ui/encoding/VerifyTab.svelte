<script lang="ts">
  import { Badge, Button, Field, Note, Segmented, SettingGroup, SettingPage, SettingRow, Switch, TabView } from "$components/base";
  import { tick } from "svelte";
  import { WINDOW_TABS } from "$lib/ui/windowTabs";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { parseTolerance, VERIFY_OVERRIDE_VALUES, VERIFY_OVERRIDE_LABEL } from "$lib/stores/encoding/verify";
  import type { VerifyCheckId, VerifyCheckOverride } from "$lib/stores/types";
  import { SIZE_GUARD_OPTIONS } from "$lib/stores/encoding/sizeGuard";
  import {
    SOURCE_ACTION_OPTIONS, DEFAULT_SOURCE_MOVE_DIR, isSourceActionEffective,
  } from "$lib/stores/encoding/sourceAction";
  import {
    QUALITY_OPTIONS, QUALITY_COST_WARNING, QUALITY_THRESHOLD_OPTIONS,
    defaultQualityThreshold, parseQualityThreshold,
  } from "$lib/stores/encoding/qualityMetric";
  import { FolderOpen } from "@lucide/svelte";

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

  /** Pastilles de synthèse en tête de page : l'état de chaque étape en un coup d'œil. */
  type Tone = "on" | "off" | "warn";
  let recap = $derived<{ id: string; label: string; value: string; tone: Tone }[]>([
    { id: "step-check", label: "Contrôle", value: enabled ? "Activé" : "Désactivé", tone: enabled ? "on" : "off" },
    { id: "step-measure", label: "Qualité", value: quality === "none" ? "Aucune" : quality.toUpperCase(), tone: quality === "none" ? "off" : "on" },
    { id: "step-guard", label: "Taille", value: SIZE_GUARD_OPTIONS.find((o) => o.id === sizeGuard)?.label ?? "—", tone: sizeGuard === "off" ? "off" : sizeGuard === "discard" ? "warn" : "on" },
    { id: "step-source", label: "Source", value: SOURCE_ACTION_OPTIONS.find((o) => o.id === sourceAction)?.label ?? "—", tone: sourceAction === "keep" ? "off" : "warn" },
  ]);
  /** Onglet qui porte chaque étape (contrôle + mesures d'un côté, garde-fou + source de l'autre). */
  const STEP_TAB: Record<string, string> = { "step-check": "check", "step-measure": "check", "step-guard": "size", "step-source": "size" };
  let tab = $state("check");
  /** Une pastille de synthèse mène à son étape : on affiche d'abord son onglet, puis on défile. */
  async function jump(id: string) {
    tab = STEP_TAB[id] ?? tab;
    await tick();
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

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
      { label: "Durée", desc: "proche de celle de la source (tolérance ci-dessus)", severity: "failed", ids: ["duration"] },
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
      { label: "Volume audio", desc: "piste entièrement muette ou écrêtée (si activé plus bas)", severity: "warning", ids: ["audio_levels"] },
    ] },
    { title: "Titres et chapitres", rows: [
      { label: "Titres des pistes audio", desc: "garder, effacer ou normaliser, selon le mode choisi", severity: "warning", ids: ["track_titles"] },
      { label: "Titre du fichier", desc: "conforme au mode choisi", severity: "warning", ids: ["title"] },
      { label: "Chapitres", desc: "supprimés si demandé", severity: "warning", ids: ["chapters"] },
    ] },
  ];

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
</script>


{#snippet tabCheck()}
  <!-- 1 · Contrôle -->
  <div id="step-check">
    <SettingGroup title="Contrôle du fichier produit" description="Le badge OK / avertissement / échec.">
      <SettingRow
        title="Vérifier chaque fichier après l'encodage"
        description="Désactivé par défaut. N'affecte jamais l'encodage lui-même."
      >
        <Switch checked={enabled} label="Vérifier chaque fichier après l'encodage" onchange={(v) => encoder.setVerifyEnabled(v)} />
      </SettingRow>

      <SettingRow title="Tolérance sur la durée" description="Le plus large des deux s'applique (le % porte sur la durée de la source). Une valeur à 0 la neutralise." disabled={!enabled}>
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

      <SettingRow
        title="Ce qui est contrôlé"
        description="{CHECK_GROUPS.reduce((n, g) => n + g.rows.length, 0)} critères{customCount > 0 ? ` · ${customCount} personnalisé${customCount > 1 ? 's' : ''}` : ''}"
      >
        <Button variant="secondary" disabled={customCount === 0} onclick={() => encoder.resetVerifyCheckOverrides()}>
          Tout remettre par défaut
        </Button>
        {#snippet below()}
          <details class="checks">
            <summary class="checks-sum">Afficher les critères</summary>
            <div class="legend">
              <Badge tone="danger">Échec</Badge><span>contenu différent de ce qui était demandé</span>
              <Badge tone="warn">Avert.</Badge><span>anomalie à vérifier, sans perte de contenu</span>
              <Badge tone="muted">Ignoré</Badge><span>critère retiré du rapport et de la décision sur la source</span>
            </div>
            <p class="tune-txt">
              Réglez chaque critère : <strong>Ignorer</strong>, <strong>Avertissement</strong> (une anomalie ne bloque plus l'action sur la source)
              ou <strong>Échec</strong> (une anomalie mineure bloque l'action sur la source). S'applique aux prochains encodages.
              {#if !enabled}<em>Activez d'abord le contrôle.</em>{/if}
            </p>
            <div class="groups">
              {#each CHECK_GROUPS as g (g.title)}
                <div class="group">
                  <h4 class="group-title">{g.title}</h4>
                  <ul class="rows">
                    {#each g.rows as r (r.label)}
                      <li class="row" class:row--off={effective(r) === "off"}>
                        {#if r.ids.length > 0}
                          <select
                            class="ctl-input ctl-input--sm sev"
                            value={rowMode(r)}
                            disabled={!enabled}
                            aria-label="Sévérité du critère {r.label}"
                            onchange={(e) => setRowMode(r, e.currentTarget.value)}
                          >
                            <option value="default">Par défaut ({r.severity === "failed" ? "Échec" : "Avert."})</option>
                            {#each VERIFY_OVERRIDE_VALUES as v (v)}
                              <option value={v}>{VERIFY_OVERRIDE_LABEL[v]}</option>
                            {/each}
                          </select>
                        {:else}
                          <Badge tone={SEV_TONE[r.severity]} title="Suit le réglage de « Piste par défaut »">{SEV_LABEL[r.severity]}</Badge>
                        {/if}
                        <span class="row-main"><strong>{r.label}</strong> — {r.desc}</span>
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
          </details>
        {/snippet}
      </SettingRow>
    </SettingGroup>
  </div>

  <!-- 2 · Mesures optionnelles -->
  <div id="step-measure">
    <SettingGroup title="Mesures complémentaires" description="Plus lentes, désactivées par défaut.">
      <SettingRow title="Score de qualité" description="Sortie comparée à la source.">
        <Segmented options={QUALITY_OPTIONS} value={quality} onchange={(id) => encoder.setQualityMetric(id)} label="Score de qualité" />
        {#snippet below()}
          <p class="current">{qualityDesc}</p>
          <Note tone={quality !== "none" ? "warn" : "info"}>{QUALITY_COST_WARNING}</Note>
          <Note>
            Indépendant du contrôle ci-dessus. Le score s'affiche à côté du badge de chaque fichier et en moyenne
            dans le résumé de fin d'encodage. S'il ne peut pas être calculé (FFmpeg sans libvmaf, par exemple),
            l'encodage n'est jamais affecté : un avertissement est affiché.
          </Note>
        {/snippet}
      </SettingRow>

      <SettingRow title="Seuil de qualité" description="Que faire d'un score trop bas." disabled={quality === "none"}>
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
          <Note>
            Le résultat devient un critère du rapport : le contrôle doit donc être activé (sinon seul un avertissement
            est émis). Avec une source à « déplacer » ou « mettre à la corbeille », un score sous le seuil empêche
            l'action : la source est conservée. Le détail propose un CRF plus bas, sauf si la taille estimée
            dépasserait celle de la source.
          </Note>
        {/snippet}
      </SettingRow>

      <SettingRow title="Contrôler le volume audio" description="Détecte une piste entièrement muette ou écrêtée.">
        <Switch checked={audioCheck} label="Contrôler le volume audio de chaque piste" onchange={(v) => encoder.setAudioCheckEnabled(v)} />
        {#snippet below()}
          <Note>
            Décode l'audio de chaque piste de sortie (quelques secondes à quelques dizaines de secondes par piste).
            Un défaut donne un avertissement, jamais un échec : une piste de commentaire muette dans la source
            n'est pas une erreur d'encodage.
          </Note>
        {/snippet}
      </SettingRow>
    </SettingGroup>
  </div>
{/snippet}

{#snippet tabSize()}
  <!-- 3 · Garde-fou taille -->
  <div id="step-guard">
    <SettingGroup title="Garde-fou de taille" description="Que faire si la sortie est plus lourde que la source.">
      <SettingRow title="Taille de la sortie" description="Garde-fou « sortie ≥ source ».">
        <Segmented options={SIZE_GUARD_OPTIONS} value={sizeGuard} onchange={(id) => encoder.setSizeGuardMode(id)} label="Taille de la sortie" />
        {#snippet below()}
          <p class="current">{sizeGuardDesc}</p>
          <Note>
            Ne s'applique qu'au réencodage vidéo : une copie (remux) donne une taille voisine de la source, sans que
            ce soit un échec. Seule la sortie peut être supprimée, jamais la source ; un fichier supprimé est marqué
            « ignoré » et peut être relancé avec « Réessayer ».
          </Note>
        {/snippet}
      </SettingRow>
    </SettingGroup>
  </div>

  <!-- 4 · Source -->
  <div id="step-source">
    <SettingGroup title="Après la vérification" description="Ranger la source automatiquement.">
      <SettingRow title="Fichier source" description="Action une fois la vérification OK." disabled={!enabled}>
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
                <FolderOpen size={14} />
              </Button>
            </div>
            <Note>
              Chemin relatif (ex. <code>{DEFAULT_SOURCE_MOVE_DIR}</code>) : dossier créé à côté de chaque source.
              Chemin absolu : un seul dossier pour tous les fichiers. Un fichier du même nom n'est jamais écrasé
              (un numéro est ajouté).
            </Note>
          {:else if sourceAction === "trash"}
            <Note tone="warn">
              Limite de Windows : un fichier plus gros que la capacité de la corbeille du disque, ou sur un disque
              sans corbeille (réseau, amovible), peut être supprimé définitivement.
            </Note>
          {/if}

          <Note>
            {#if !enabled}
              Nécessite le contrôle : activez-le en haut de la page, sinon la source n'est jamais touchée.
            {:else if sourceActionLive}
              N'agit que si la vérification est OK. En avertissement ou en échec, la source est conservée.
              Seule la source est concernée, jamais la sortie ; les sous-titres externes restent en place.
            {:else}
              Par défaut la source est conservée. Choisissez une action pour la ranger automatiquement après une
              vérification OK.
            {/if}
          </Note>
        {/snippet}
      </SettingRow>
    </SettingGroup>
  </div>
{/snippet}

<SettingPage
  title="Vérification"
  description="Après chaque encodage, le fichier produit est relu avec ffprobe et comparé à vos réglages. Le résultat s'affiche en badge dans la liste ; cliquez dessus pour ouvrir le rapport détaillé."
>
  <!-- État des quatre étapes, cliquable -->
  <nav class="recap" aria-label="Résumé des réglages de vérification">
    {#each recap as r (r.id)}
      <button type="button" class="recap-item recap-item--{r.tone}" onclick={() => jump(r.id)}>
        <span class="recap-k">{r.label}</span>
        <span class="recap-v">{r.value}</span>
      </button>
    {/each}
  </nav>

  <TabView
    label="Sections de la vérification"
    tabs={[
      { ...WINDOW_TABS["encoding-verify"][0], content: tabCheck },
      { ...WINDOW_TABS["encoding-verify"][1], content: tabSize },
    ]}
    bind:active={tab}
  />
</SettingPage>

<style>
  .bare { margin: 0; padding: 0; border: 0; min-width: 0; }
  .current { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }

  /* Récap cliquable */
  .recap { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  @media (max-width: 560px) { .recap { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .recap-item { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; text-align: left; font-family: inherit; border: 1px solid var(--color-border); border-radius: var(--r-ctl); background: var(--color-panel); transition: border-color calc(0.12s * var(--motion-scale, 1)) var(--ease); }
  .recap-item:hover { border-color: var(--color-subtext2); }
  .recap-k { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .recap-v { font-size: var(--fs-sm); font-weight: 600; color: var(--color-subtext); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .recap-item--on .recap-v { color: var(--color-text); }
  .recap-item--warn .recap-v { color: var(--color-warning); }

  .tol { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 10px; }
  .tol-item { display: inline-flex; align-items: center; gap: 6px; font-size: var(--fs-sm); color: var(--color-subtext); }
  .or { font-size: var(--fs-xs); color: var(--color-subtext2); }

  .path { display: flex; align-items: center; gap: 6px; }

  /* Liste des critères */
  .checks { border-top: 1px solid var(--color-border); padding-top: var(--sp-4); }
  .checks-sum {font-size: var(--fs-sm); color: var(--color-subtext); }
  .checks-sum:hover { color: var(--color-text); }
  .legend { display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 6px 10px; margin: var(--sp-4) 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .tune-txt { margin: 0 0 var(--sp-4); font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .groups { display: flex; flex-direction: column; gap: var(--sp-5); margin-bottom: var(--sp-4); }
  .group-title { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .row { display: flex; align-items: center; gap: 10px; padding: 6px 0; border-top: 1px solid var(--color-border); font-size: var(--fs-xs); color: var(--color-subtext); }
  .row:first-child { border-top: 0; }
  .row--off .row-main { opacity: 0.5; }
  .row-main { flex: 1; min-width: 0; line-height: 1.45; }
  .row-main strong { font-weight: 600; color: var(--color-text); }
  .sev { flex: 0 0 150px; color-scheme: dark; }
</style>

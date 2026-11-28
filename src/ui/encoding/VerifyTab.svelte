<!--
  VerifyTab — Encodage › Vérification des encodages (maquette L4-08) :
    · à gauche, les réglages en cartes (Contrôle du fichier, Score de qualité, Volume audio, Taille et source), tous
      les contrôles et mises en garde affichés directement (plus de volets) ;
    · à droite, les 17 critères en matrice dans une carte : une ligne par critère, trois choix Échec / Avert. / Ignoré. Un anneau marque
      la sévérité par défaut ; une ligne qui s'en écarte est surlignée.
  Logique inchangée : mêmes appels à l'encodeur. Choisir la sévérité par défaut d'un critère efface son réglage
  (`setVerifyCheckOverride(ids, null)`), ce qui donne la même vérification qu'un réglage forcé identique.
-->
<script lang="ts">
  import { Button, Field, Note, SettingGrid, SettingGroup, SettingRow, SettingStats, Switch, Select } from "#components/base";
  import type { StatItem } from "#components/base/SettingStats.svelte";
  import { fromSegments } from "#lib/ui/selectModel";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { parseTolerance } from "#lib/stores/encoding/verify";
  import type { VerifyCheckId, VerifyCheckOverride } from "#lib/stores/types";
  import { SIZE_GUARD_OPTIONS } from "#lib/stores/encoding/sizeGuard";
  import { SOURCE_ACTION_OPTIONS, DEFAULT_SOURCE_MOVE_DIR } from "#lib/stores/encoding/sourceAction";
  import {
    QUALITY_OPTIONS, QUALITY_COST_WARNING, QUALITY_THRESHOLD_OPTIONS,
    defaultQualityThreshold, parseQualityThreshold,
  } from "#lib/stores/encoding/qualityMetric";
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

  async function browseMoveDir() {
    try {
      const dialog = await import("@tauri-apps/plugin-dialog");
      const selected = await dialog.open({ directory: true });
      if (selected && typeof selected === "string") encoder.setSourceMoveDir(selected);
    } catch (e) {
      console.error("Plugin dialog non disponible", e);
    }
  }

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

  /* ── Critères ──────────────────────────────────────────────────────────────────────────────────────────────── */
  type Severity = "failed" | "warning";
  type Level = Severity | "off";
  const LEVELS: readonly Level[] = ["failed", "warning", "off"];
  const LEVEL_LABEL: Record<Level, string> = { failed: "Échec", warning: "Avertissement", off: "Ignoré" };
  /** `ids` : critères Rust pilotés par cette ligne (vide = non réglable séparément). */
  interface CheckRow { label: string; desc: string; severity: Severity; ids: VerifyCheckId[] }
  interface CheckGroup { title: string; rows: CheckRow[] }

  /** Ce que la vérification contrôle, par thème (miroir de `services::verify`), en deux colonnes. */
  const CHECK_COLUMNS: CheckGroup[][] = [
    [
      { title: "Fichier", rows: [
        { label: "Lecture", desc: "ffprobe lit le fichier sans erreur", severity: "failed", ids: ["probe"] },
        { label: "Durée", desc: "proche de celle de la source (tolérance réglée dans Contrôle du fichier)", severity: "failed", ids: ["duration"] },
      ] },
      { title: "Vidéo", rows: [
        { label: "Codec et profil", desc: "HEVC Main 10 ou H.264 High selon le codec choisi en encodage ; codec de la source en copie", severity: "failed", ids: ["video_codec"] },
        { label: "Espace pixel", desc: "4:2:0 10 bits en HEVC, 8 bits en H.264 (encodage seulement)", severity: "failed", ids: ["video_pixfmt"] },
        { label: "Résolution et images/s", desc: "identiques à la source", severity: "failed", ids: ["video_resolution", "video_fps"] },
        { label: "HDR", desc: "primaires, transfert et espace colorimétrique conservés (source HDR)", severity: "failed", ids: ["hdr"] },
        { label: "Dolby Vision", desc: "données RPU présentes si « préserver DV » est activé", severity: "warning", ids: ["dolby_vision"] },
        { label: "Débit", desc: "ni très bas ni très haut pour le CQ choisi (encodage seulement)", severity: "warning", ids: ["video_bitrate"] },
      ] },
    ],
    [
      { title: "Pistes audio et sous-titres", rows: [
        { label: "Nombre de pistes", desc: "aucune piste manquante (une piste en trop = avertissement)", severity: "failed", ids: ["video_tracks", "audio_tracks", "subtitle_tracks"] },
        { label: "Langues", desc: "celles demandées (un ordre différent = avertissement)", severity: "failed", ids: ["audio_languages", "sub_languages"] },
        { label: "Piste par défaut", desc: "audio et sous-titres, comme demandé (MP4 : avertissement)", severity: "failed", ids: ["audio_default", "sub_default"] },
        { label: "Piste forcée", desc: "uniquement si vous l'avez imposée à la main ; suit le réglage de « Piste par défaut »", severity: "warning", ids: [] },
        { label: "Synchro audio / vidéo", desc: "départ (start_time) et durée de chaque piste audio proches de la vidéo (départ > 100 ms ou durée très différente : avertissement ; > 500 ms ou > 2 % : échec)", severity: "failed", ids: ["av_sync"] },
        { label: "Volume audio", desc: "piste entièrement muette ou écrêtée (si le volume audio est mesuré)", severity: "warning", ids: ["audio_levels"] },
      ] },
      { title: "Titres et chapitres", rows: [
        { label: "Titres des pistes audio", desc: "garder, effacer ou normaliser, selon le mode choisi", severity: "warning", ids: ["track_titles"] },
        { label: "Titre du fichier", desc: "conforme au mode choisi", severity: "warning", ids: ["title"] },
        { label: "Chapitres", desc: "supprimés si demandé", severity: "warning", ids: ["chapters"] },
      ] },
    ],
  ];
  const ALL_ROWS = CHECK_COLUMNS.flat().flatMap((g) => g.rows);

  let overrides = $derived(encoder.verifyCheckOverrides);
  /** Sévérité effective : le réglage s'il existe (le premier critère fait foi), sinon la sévérité d'origine. */
  function effective(r: CheckRow): Level {
    return (r.ids[0] && overrides[r.ids[0]]) || r.severity;
  }
  /** La sévérité par défaut efface le réglage ; une autre l'enregistre. */
  function choose(r: CheckRow, level: Level) {
    if (r.ids.length === 0 || !enabled) return;
    encoder.setVerifyCheckOverride(r.ids, level === r.severity ? null : (level as VerifyCheckOverride));
  }
  /** Flèches dans un groupe radio : choix précédent / suivant (en boucle), comme un groupe radio Windows. */
  function onRadioKey(e: KeyboardEvent, r: CheckRow) {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (step === 0 || !enabled) return;
    e.preventDefault();
    const i = (LEVELS.indexOf(effective(r)) + step + LEVELS.length) % LEVELS.length;
    choose(r, LEVELS[i]);
    (e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="radio"]')[i]?.focus();
  }

  let changedCount = $derived(ALL_ROWS.filter((r) => effective(r) !== r.severity).length);
  let anyOverride = $derived(Object.keys(overrides).length > 0);
  let counts = $derived(LEVELS.map((l) => ALL_ROWS.filter((r) => effective(r) === l).length));

  // Direction B : chiffres clés en tête de page.
  const stats = $derived.by((): StatItem[] => {
    const q = QUALITY_OPTIONS.find((o) => o.id === quality);
    const src = SOURCE_ACTION_OPTIONS.find((o) => o.id === sourceAction);
    return [
      { label: "Contrôle du fichier", value: enabled ? "Activé" : "Désactivé", detail: enabled ? `Durée : ± ${tolSecs} s ou ${tolPct} %` : "Aucun critère évalué", tone: enabled ? "ok" : "off" },
      { label: "Score de qualité", value: q && quality !== "none" ? q.label : "Aucun", detail: quality !== "none" ? `Seuil ${threshold} · ${QUALITY_THRESHOLD_OPTIONS.find((o) => o.id === thresholdMode)?.label ?? ""}` : "Pas de calcul", tone: quality !== "none" ? "ok" : "off" },
      { label: "Critères", value: `${counts[0]} échec · ${counts[1]} avert.`, detail: changedCount ? `${changedCount} réglage${changedCount > 1 ? "s" : ""} changé${changedCount > 1 ? "s" : ""}` : "Sévérités par défaut", tone: enabled ? (changedCount ? "warn" : "ok") : "off" },
      { label: "Source après vérification", value: src?.label ?? sourceAction, detail: sourceAction === "move" ? sourceMoveDir || DEFAULT_SOURCE_MOVE_DIR : sourceAction === "trash" ? "Corbeille Windows" : "Jamais touchée", tone: sourceAction === "keep" ? "off" : "warn" },
    ];
  });
</script>

<div class="vm">
  <header class="vm-page">
    <h1>Vérification des encodages</h1>
    <p>Comparer chaque encodage à sa source, noter sa qualité et décider du sort de la source.</p>
  </header>
  <SettingStats items={stats} label="Vérification des encodages" />
  <!-- Direction B : Contrôle | Qualité, Volume | Taille et source, puis la matrice des critères sur toute la largeur. -->
  <SettingGrid>
    <SettingGroup boxed title="Contrôle du fichier">
      <SettingRow title="Vérifier chaque fichier après l'encodage" description="Relu avec ffprobe et comparé à vos réglages. Sans effet sur l'encodage.">
        <Switch checked={enabled} label="Vérifier chaque fichier après l'encodage" onchange={(v) => encoder.setVerifyEnabled(v)} />
      </SettingRow>
      <SettingRow title="Tolérance sur la durée" description="Le plus large des deux s'applique (% de la durée source) ; 0 = neutralisé.">
        <div class="tol">
          <label class="unit">
            <Field size="md" class="w-22" type="number" min="0" step="0.5" inputmode="decimal"
              aria-label="Tolérance de durée en secondes" value={tolSecs} disabled={!enabled}
              onchange={(e) => commit(e, (v) => encoder.setVerifyDurationTolSecs(v), tolSecs)} />
            <span>s</span>
          </label>
          <label class="unit">
            <Field size="md" class="w-22" type="number" min="0" step="0.1" inputmode="decimal"
              aria-label="Tolérance de durée en pourcentage de la source" value={tolPct} disabled={!enabled}
              onchange={(e) => commit(e, (v) => encoder.setVerifyDurationTolPct(v), tolPct)} />
            <span>%</span>
          </label>
        </div>
      </SettingRow>
    </SettingGroup>

    <SettingGroup boxed title="Score de qualité">
      <SettingRow title="Score de qualité" description={qualityDesc}>
        <Select size="md" class="w-40" options={fromSegments(QUALITY_OPTIONS)} value={quality} onchange={(id) => encoder.setQualityMetric(id)} aria-label="Score de qualité" />
      </SettingRow>
      {#if quality !== "none"}
        <Note tone="warn">{QUALITY_COST_WARNING} Sans libvmaf dans FFmpeg, le score n'est pas calculé : simple avertissement.</Note>
      {/if}
      <SettingRow title="Score minimal" description={thresholdDefault === null ? "Choisissez d'abord une métrique." : `En dessous : la vérification signale le fichier. Vide = ${quality === "vmaf" ? "VMAF ≥ 93" : "SSIM ≥ 0,98"}.`}>
        <Field size="md" class="w-24" type="number" min="0" step={quality === "ssim" ? 0.01 : 0.5} inputmode="decimal"
          aria-label="Score minimal accepté"
          disabled={quality === "none" || thresholdMode === "off"}
          placeholder={thresholdDefault === null ? "" : String(thresholdDefault)}
          value={threshold === 0 ? "" : threshold}
          onchange={commitThreshold} />
      </SettingRow>
      <SettingRow title="Sous le seuil" description={quality === "none" ? "Choisissez VMAF ou SSIM d'abord." : thresholdDesc}>
        <Select size="md" class="w-40" disabled={quality === "none"} options={fromSegments(QUALITY_THRESHOLD_OPTIONS)} value={thresholdMode} onchange={(id) => encoder.setQualityThresholdMode(id)} aria-label="Seuil de qualité" />
      </SettingRow>
      {#if !enabled && quality !== "none" && thresholdMode !== "off"}<Note tone="warn">Le contrôle est désactivé : le seuil n'est pas appliqué.</Note>{/if}
    </SettingGroup>

    <SettingGroup boxed title="Volume audio">
      <SettingRow title="Contrôler le volume audio" description="Piste muette ou écrêtée (avertissement, jamais un échec). Décode chaque piste de sortie : de quelques secondes à quelques dizaines de secondes par fichier.">
        <Switch checked={audioCheck} label="Contrôler le volume audio de chaque piste" onchange={(v) => encoder.setAudioCheckEnabled(v)} />
      </SettingRow>
    </SettingGroup>

    <SettingGroup boxed title="Taille et source">
      <SettingRow title="Si la sortie est plus lourde que la source" description={`Réencodage vidéo seulement. ${sizeGuardDesc}`}>
        <Select size="md" class="w-40" options={fromSegments(SIZE_GUARD_OPTIONS)} value={sizeGuard} onchange={(id) => encoder.setSizeGuardMode(id)} aria-label="Taille de la sortie" />
      </SettingRow>
      <Note>Seule la sortie peut être supprimée, jamais la source ; un fichier supprimé est marqué « ignoré » et peut être relancé avec « Réessayer ». Une copie (remux) n'est pas concernée.</Note>
      <SettingRow title="Fichier source (vérification OK)" description={`${enabled ? sourceActionDesc : "Le contrôle est désactivé : la source n'est jamais touchée."} En avertissement ou en échec, la source est toujours conservée.`}>
        <Select size="md" class="w-40" disabled={!enabled} options={fromSegments(SOURCE_ACTION_OPTIONS)} value={sourceAction} onchange={(id) => encoder.setSourceAction(id)} aria-label="Fichier source" />
      </SettingRow>
      {#if sourceAction === "move"}
        <div class="path">
          <Field size="md" mono class="flex-1 min-w-0" value={sourceMoveDir} placeholder={DEFAULT_SOURCE_MOVE_DIR}
            aria-label="Dossier de déplacement des fichiers source" spellcheck="false" disabled={!enabled}
            oninput={(e) => encoder.setSourceMoveDir((e.target as HTMLInputElement).value)} />
          <Button variant="secondary" size="md" disabled={!enabled} onclick={browseMoveDir}><FolderOpen class="ico" aria-hidden="true" />Parcourir</Button>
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
    </SettingGroup>

  <section class="vm-crit sg--wide" aria-labelledby="vm-crit-title">
    <header class="vm-head">
      <div class="vm-title">
        <h2 id="vm-crit-title">Critères comparés à la source</h2>
        <p>{counts[0]} en échec · {counts[1]} en avertissement · {counts[2]} ignoré{counts[2] > 1 ? "s" : ""}{changedCount > 0 ? ` · ${changedCount} réglage${changedCount > 1 ? "s" : ""} changé${changedCount > 1 ? "s" : ""}` : ""}</p>
      </div>
      <Button variant="ghost" size="sm" disabled={!anyOverride} onclick={() => encoder.resetVerifyCheckOverrides()}>Tout remettre par défaut</Button>
    </header>

    {#if !enabled}
      <Note tone="warn">Le contrôle est désactivé : les critères ne sont pas évalués et la source n'est jamais touchée. Activez-le dans « Contrôle du fichier ».</Note>
    {/if}

    <div class="vm-cols" class:vm-cols--off={!enabled}>
      {#each CHECK_COLUMNS as col, ci (ci)}
        <div class="vm-col">
          <div class="vm-colhead" aria-hidden="true">
            <span>Critère</span>
            <span class="lv lv--failed">Échec</span>
            <span class="lv lv--warning">Avert.</span>
            <span class="lv lv--off">Ignoré</span>
          </div>
          {#each col as g (g.title)}
            <h3 class="vm-group section-title">{g.title}</h3>
            {#each g.rows as r (r.label)}
              {@const eff = effective(r)}
              <div class="vm-row" class:vm-row--changed={eff !== r.severity} class:vm-row--off={eff === "off"}>
                <span class="vm-name" title={r.desc}>{r.label}</span>
                {#if r.ids.length > 0}
                  <div class="vm-radios" role="radiogroup" aria-label="Sévérité du critère {r.label}" tabindex="-1" onkeydown={(e) => onRadioKey(e, r)}>
                    {#each LEVELS as l (l)}
                      <Button
                        variant="ghost"
                        role="radio"
                        class="vm-radio vm-radio--{l} {eff === l ? 'vm-radio--on' : ''} {r.severity === l && eff !== l ? 'vm-radio--def' : ''}"
                        aria-checked={eff === l}
                        aria-label="{LEVEL_LABEL[l]}{r.severity === l ? ' (par défaut)' : ''}"
                        title="{LEVEL_LABEL[l]}{r.severity === l ? ' · par défaut' : ''}"
                        tabindex={eff === l ? 0 : -1}
                        disabled={!enabled}
                        onclick={() => choose(r, l)}
                      ><span class="vm-dot" aria-hidden="true"></span></Button>
                    {/each}
                  </div>
                {:else}
                  <div class="vm-radios vm-radios--fixed" role="img" aria-label="{LEVEL_LABEL[eff]}, suit le réglage de « Piste par défaut »" title="Suit le réglage de « Piste par défaut »">
                    {#each LEVELS as l (l)}
                      <span class="vm-radio vm-radio--{l} {eff === l ? 'vm-radio--on' : ''}"><span class="vm-dot" aria-hidden="true"></span></span>
                    {/each}
                  </div>
                {/if}
              </div>
            {/each}
          {/each}
        </div>
      {/each}
    </div>

    <p class="vm-foot">
      L'anneau marque la sévérité par défaut ; une ligne surlignée s'en écarte. Survolez un critère pour voir ce qui est vérifié.
      Seuls les réglages que vous avez demandés sont contrôlés. En MP4, les titres de piste ne sont contrôlés que s'ils doivent
      être effacés, et un drapeau « par défaut » faux n'est qu'un avertissement.
    </p>
  </section>
  </SettingGrid>
</div>

<style>
  /* Maquette L4-08 : réglages en cartes à gauche, matrice des critères en carte à droite. */
  /* Direction B : titre de page, chiffres clés, puis la grille de cartes (même grammaire que les pages Paramètres). */
  .vm {
    height: 100%; min-height: 0; overflow-y: auto; box-sizing: border-box;
    display: flex; flex-direction: column; gap: var(--sp-7);
    padding: var(--win-pad-page, 28px 32px 40px);
  }
  .vm-page h1 { margin: 0; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; color: var(--color-text); }
  .vm-page p { margin: var(--sp-2) 0 0; max-width: 780px; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .unit { display: inline-flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--color-subtext); }
  .path :global(.btn) { gap: var(--sp-3); }

  /* ── Volets ── */
  .fo-row { display: flex; align-items: flex-start; gap: var(--sp-5); }
  .fo-text, .fo-block { display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0; }
  .fo-text { flex: 1; }
  .fo-title { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .fo-desc { font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .fo-block + .fo-block, .fo-row + .fo-block { padding-top: var(--sp-4); border-top: 1px solid var(--color-border); }
  .bare { margin: 0; padding: 0; border: 0; min-width: 0; }
  .bare:disabled { opacity: 0.5; }
  .tol { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-4); }
  .tol-item { display: inline-flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--color-subtext); }
  .or { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .path { display: flex; align-items: center; gap: var(--sp-3); }

  /* ── Critères ── */
  /* Matrice : une carte pleine largeur ; en-tête séparé par un filet, colonnes de critères côte à côte. */
  .vm-crit {
    min-width: 0; display: flex; flex-direction: column; gap: 0; overflow: hidden;
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .vm-head { flex: none; display: flex; align-items: center; gap: var(--sp-5); padding: var(--sp-5) var(--sp-5) var(--sp-4); border-bottom: 1px solid var(--color-border); }
  .vm-title { flex: 1; min-width: 0; }
  .vm-title h2 { margin: 0; font-family: var(--font-display); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .vm-title p { margin: 2px 0 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .vm-crit > :global(.note) { margin: var(--sp-4) var(--sp-5) 0; }

  .vm-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); }
  .vm-col + .vm-col { border-left: 1px solid var(--color-border); }
  .vm-cols--off .vm-name { color: var(--color-subtext); }
  .vm-col { min-width: 0; display: flex; flex-direction: column; }

  .vm-colhead, .vm-row { display: grid; grid-template-columns: minmax(0, 1fr) repeat(3, calc(var(--ctl-h-md) * 1.75)); align-items: center; }
  .vm-colhead, .vm-row { padding-right: var(--sp-3); }
  .vm-colhead {
    height: var(--ctl-h-lg); padding-left: var(--sp-5); border-bottom: 1px solid var(--color-border);
    font-size: var(--fs-xs); color: var(--color-subtext2);
  }
  .lv { text-align: center; }
  .lv--failed { color: var(--color-danger); }
  .lv--warning { color: var(--color-warning); }
  .vm-group { margin: 0; padding: var(--sp-4) var(--sp-5) var(--sp-2); }

  .vm-row { min-height: var(--ctl-h-lg); border-top: 1px solid var(--row-line); }
  .vm-row:hover { background: var(--row-hover); }
  .vm-row--changed, .vm-row--changed:hover { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .vm-name {
    min-width: 0; padding-left: var(--sp-5); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--fs-body-lg); color: var(--color-text);
  }
  .vm-row--off .vm-name { color: var(--color-subtext2); }

  .vm-radios { grid-column: 2 / -1; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); outline: none; }
  .vm-radios :global(.btn.vm-radio), .vm-radios--fixed .vm-radio {
    width: 100%; height: var(--ctl-h-md); min-width: 0; padding: 0; border: 0;
    display: flex; align-items: center; justify-content: center; background-color: transparent;
  }
  .vm-dot {
    width: 14px; height: 14px; box-sizing: border-box; border-radius: 50%;
    border: 1px solid var(--color-control-stroke); background: var(--color-layer-0);
  }
  .vm-radios :global(.vm-radio--failed) { --lv: var(--color-danger); }
  .vm-radios :global(.vm-radio--warning) { --lv: var(--color-warning); }
  .vm-radios :global(.vm-radio--off) { --lv: var(--color-subtext); }
  .vm-radios :global(.vm-radio--on .vm-dot), .vm-radios--fixed .vm-radio--on .vm-dot { border: 4px solid var(--lv); }
  /* Sévérité par défaut, quand elle n'est pas choisie : un anneau d'accent autour du rond. */
  .vm-radios :global(.vm-radio--def .vm-dot) { outline: 1px solid var(--color-accent); outline-offset: 2px; }
  .vm-radios--fixed { opacity: 0.6; }

  .vm-foot { flex: none; margin: 0; padding: var(--sp-4) var(--sp-5); border-top: 1px solid var(--color-border); font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext2); }
</style>

<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import { parseTolerance } from "$lib/stores/encoding/verify";
  import { SIZE_GUARD_OPTIONS } from "$lib/stores/encoding/sizeGuard";
  import {
    SOURCE_ACTION_OPTIONS, DEFAULT_SOURCE_MOVE_DIR, isSourceActionEffective,
  } from "$lib/stores/encoding/sourceAction";
  import {
    QUALITY_OPTIONS, QUALITY_COST_WARNING, QUALITY_THRESHOLD_OPTIONS,
    defaultQualityThreshold, parseQualityThreshold,
  } from "$lib/stores/encoding/qualityMetric";
  import { Info, FolderOpen, TriangleAlert } from "@lucide/svelte";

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
  interface CheckRow { label: string; desc: string; severity: Severity }
  interface CheckGroup { title: string; rows: CheckRow[] }

  /** Ce que la vérification contrôle, par thème (miroir de `services::verify`). */
  const CHECK_GROUPS: CheckGroup[] = [
    { title: "Fichier", rows: [
      { label: "Lecture", desc: "ffprobe lit le fichier sans erreur", severity: "failed" },
      { label: "Durée", desc: "proche de celle de la source (tolérance ci-dessus)", severity: "failed" },
    ] },
    { title: "Vidéo", rows: [
      { label: "Codec et profil", desc: "HEVC Main 10 en encodage ; codec de la source en copie", severity: "failed" },
      { label: "Espace pixel", desc: "4:2:0 10 bits (encodage seulement)", severity: "failed" },
      { label: "Résolution et images/s", desc: "identiques à la source", severity: "failed" },
      { label: "HDR", desc: "primaires, transfert et espace colorimétrique conservés (source HDR)", severity: "failed" },
      { label: "Dolby Vision", desc: "données RPU présentes si « préserver DV » est activé", severity: "warning" },
      { label: "Débit", desc: "ni très bas ni très haut pour le CRF choisi (encodage seulement)", severity: "warning" },
    ] },
    { title: "Pistes audio et sous-titres", rows: [
      { label: "Nombre de pistes", desc: "aucune piste manquante (une piste en trop = avertissement)", severity: "failed" },
      { label: "Langues", desc: "celles demandées (un ordre différent = avertissement)", severity: "failed" },
      { label: "Piste par défaut", desc: "audio et sous-titres, comme demandé (MP4 : avertissement)", severity: "failed" },
      { label: "Piste forcée", desc: "uniquement si vous l'avez imposée à la main", severity: "warning" },
      { label: "Synchro audio / vidéo", desc: "départ (start_time) et durée de chaque piste audio proches de la vidéo (départ > 100 ms ou durée très différente : avertissement ; > 500 ms ou > 2 % : échec)", severity: "failed" },
      { label: "Volume audio", desc: "piste entièrement muette ou écrêtée (si activé plus bas)", severity: "warning" },
    ] },
    { title: "Titres et chapitres", rows: [
      { label: "Titres des pistes audio", desc: "garder, effacer ou normaliser, selon le mode choisi", severity: "warning" },
      { label: "Titre du fichier", desc: "conforme au mode choisi", severity: "warning" },
      { label: "Chapitres", desc: "supprimés si demandé", severity: "warning" },
    ] },
  ];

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

<section class="tab">
  <header class="head">
    <h2 class="title">Vérification</h2>
    <p class="desc">
      Après chaque encodage, le fichier produit est relu avec ffprobe et comparé à ce que vous aviez
      demandé. Un badge indique le résultat : OK, avertissement ou échec.
      Contrôle chaque fichier produit : lecture par ffprobe, durée, nombre de pistes, codec et profil
      vidéo (HEVC Main 10), résolution, images par seconde, métadonnées HDR, langues et drapeaux
      « par défaut » des pistes, titres, chapitres et débit vidéo.
    </p>
  </header>

  <h3 class="section">Contrôle du fichier produit</h3>
  <div class="card">
    <div class="field">
      <label class="sw-row">
        <span class="field-title">Vérifier chaque fichier après l'encodage</span>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Vérifier chaque fichier après l'encodage"
          class="toggle"
          class:on={enabled}
          onclick={() => encoder.setVerifyEnabled(!enabled)}
        ></button>
      </label>
      <span class="field-hint">Désactivé par défaut. N'affecte jamais l'encodage lui-même.</span>
    </div>

    <fieldset class="field" disabled={!enabled}>
      <legend class="field-title">Tolérance sur la durée</legend>
      <div class="tol">
        <label class="tol-item">
          <span>±</span>
          <input
            class="field-input num"
            type="number" min="0" step="0.5" inputmode="decimal"
            aria-label="Tolérance de durée en secondes"
            value={tolSecs}
            onchange={(e) => commit(e, (v) => encoder.setVerifyDurationTolSecs(v), tolSecs)}
          />
          <span>s</span>
        </label>
        <span class="or">ou</span>
        <label class="tol-item">
          <span>±</span>
          <input
            class="field-input num"
            type="number" min="0" step="0.1" inputmode="decimal"
            aria-label="Tolérance de durée en pourcentage de la source"
            value={tolPct}
            onchange={(e) => commit(e, (v) => encoder.setVerifyDurationTolPct(v), tolPct)}
          />
          <span>%</span>
        </label>
      </div>
      <p class="note">
        <Info class="w-3 h-3" />
        <span>Le plus large des deux s'applique (le % porte sur la durée de la source). Une valeur à 0 la neutralise.</span>
      </p>
    </fieldset>
  </div>

  <details class="card checks">
    <summary class="checks-sum">
      <span class="field-title">Ce qui est contrôlé</span>
      <span class="field-hint">Afficher le détail</span>
    </summary>
    <div class="legend">
      <span class="pill pill--failed">Échec</span><span>contenu différent de ce qui était demandé</span>
      <span class="pill pill--warning">Avertissement</span><span>anomalie à vérifier, sans perte de contenu</span>
    </div>
    {#each CHECK_GROUPS as g (g.title)}
      <div class="group">
        <h4 class="group-title">{g.title}</h4>
        <ul class="rows">
          {#each g.rows as r (r.label)}
            <li class="row">
              <span class="pill pill--{r.severity}">{r.severity === "failed" ? "Échec" : "Avert."}</span>
              <span class="row-main"><strong>{r.label}</strong> — {r.desc}</span>
            </li>
          {/each}
        </ul>
      </div>
    {/each}
    <p class="note note--pad">
      <Info class="w-3 h-3" />
      <span>
        Seuls les réglages que vous avez demandés sont contrôlés : ce que le fichier source portait et
        que vous n'avez pas modifié n'est pas comparé. En MP4, les titres de piste ne sont contrôlés que
        lorsqu'ils doivent être effacés.
      </span>
    </p>
  </details>

  <h3 class="section">Autres garde-fous</h3>

  <div class="card">
    <div class="field">
      <div class="field-head">
        <span class="field-title" id="size-guard-title">Taille de la sortie</span>
        <span class="field-hint">Garde-fou « sortie ≥ source »</span>
      </div>
      <div class="seg" role="radiogroup" aria-labelledby="size-guard-title">
        {#each SIZE_GUARD_OPTIONS as o (o.id)}
          <button
            type="button"
            role="radio"
            aria-checked={sizeGuard === o.id}
            class="seg-btn"
            class:seg-btn--on={sizeGuard === o.id}
            class:seg-btn--danger={sizeGuard === o.id && o.id === "discard"}
            onclick={() => encoder.setSizeGuardMode(o.id)}>{o.label}</button
          >
        {/each}
      </div>
      <p class="current">{sizeGuardDesc}</p>
      <p class="note">
        <Info class="w-3 h-3" />
        <span>
          Ne s'applique qu'au réencodage vidéo : une copie (remux) donne une taille voisine de la source,
          sans que ce soit un échec. Seule la sortie peut être supprimée, jamais la source ; un fichier
          supprimé est marqué « ignoré » et peut être relancé avec « Réessayer ».
        </span>
      </p>
    </div>
  </div>

  <div class="card">
    <div class="field">
      <div class="field-head">
        <span class="field-title" id="quality-title">Score de qualité</span>
        <span class="field-hint">Sortie comparée à la source</span>
      </div>
      <div class="seg" role="radiogroup" aria-labelledby="quality-title" aria-describedby="quality-warning">
        {#each QUALITY_OPTIONS as o (o.id)}
          <button
            type="button"
            role="radio"
            aria-checked={quality === o.id}
            class="seg-btn"
            class:seg-btn--on={quality === o.id}
            title={o.id === "none" ? o.desc : `${o.desc} ${QUALITY_COST_WARNING}`}
            onclick={() => encoder.setQualityMetric(o.id)}>{o.label}</button
          >
        {/each}
      </div>
      <p class="current">{qualityDesc}</p>
      <p id="quality-warning" class="note" class:note--warn={quality !== "none"}>
        <TriangleAlert class="w-3 h-3" />
        <span>{QUALITY_COST_WARNING}</span>
      </p>
      <p class="note">
        <Info class="w-3 h-3" />
        <span>
          Indépendant de la vérification ci-dessus. Le score s'affiche à côté du badge de chaque fichier et
          en moyenne dans le résumé de fin d'encodage. S'il ne peut pas être calculé (FFmpeg sans libvmaf, par
          exemple), l'encodage n'est jamais affecté : un avertissement est affiché.
        </span>
      </p>
    </div>

    <fieldset class="field" disabled={quality === "none"}>
      <div class="field-head">
        <span class="field-title" id="quality-threshold-title">Seuil de qualité</span>
        <span class="field-hint">Que faire d'un score trop bas</span>
      </div>
      <div class="seg" role="radiogroup" aria-labelledby="quality-threshold-title">
        {#each QUALITY_THRESHOLD_OPTIONS as o (o.id)}
          <button
            type="button"
            role="radio"
            aria-checked={thresholdMode === o.id}
            class="seg-btn"
            class:seg-btn--on={thresholdMode === o.id}
            title={o.desc}
            onclick={() => encoder.setQualityThresholdMode(o.id)}>{o.label}</button
          >
        {/each}
      </div>
      <p class="current">{thresholdDesc}</p>
      <div class="tol">
        <label class="tol-item">
          <span>Score minimal</span>
          <input
            class="field-input num"
            type="number" min="0" step={quality === "ssim" ? 0.01 : 0.5} inputmode="decimal"
            aria-label="Score minimal accepté"
            disabled={thresholdMode === "off"}
            placeholder={thresholdDefault === null ? "" : String(thresholdDefault)}
            value={threshold === 0 ? "" : threshold}
            onchange={commitThreshold}
          />
        </label>
        <span class="or">
          {thresholdDefault === null ? "choisissez d'abord une métrique" : `vide = ${quality === "vmaf" ? "VMAF ≥ 93" : "SSIM ≥ 0,98"}`}
        </span>
      </div>
      <p class="note">
        <Info class="w-3 h-3" />
        <span>
          Le résultat devient un critère du rapport de vérification : il doit donc être activé en haut de cette
          page pour afficher un badge (sinon seul un avertissement est émis). Avec une source à « déplacer » ou
          à « mettre à la corbeille », un score sous le seuil empêche l'action : la source est conservée.
          Le détail propose un CRF plus bas, sauf si la taille estimée dépasserait celle de la source.
        </span>
      </p>
    </fieldset>
  </div>

  <div class="card">
    <div class="field">
      <label class="sw-row">
        <span class="field-title">Contrôler le volume audio</span>
        <button
          type="button"
          role="switch"
          aria-checked={audioCheck}
          aria-label="Contrôler le volume audio de chaque piste"
          class="toggle"
          class:on={audioCheck}
          onclick={() => encoder.setAudioCheckEnabled(!audioCheck)}
        ></button>
      </label>
      <span class="field-hint">Désactivé par défaut. Détecte une piste entièrement muette ou écrêtée.</span>
      <p class="note">
        <Info class="w-3 h-3" />
        <span>
          Décode l'audio de chaque piste de sortie après l'encodage (quelques secondes à quelques dizaines de
          secondes par piste). Un défaut donne un avertissement, jamais un échec : une piste de commentaire muette
          dans la source n'est pas une erreur d'encodage. N'affecte jamais l'encodage lui-même.
        </span>
      </p>
    </div>
  </div>

  <h3 class="section">Après la vérification</h3>
  <div class="card">
    <fieldset class="field" disabled={!enabled}>
      <div class="field-head">
        <span class="field-title" id="source-action-title">Fichier source</span>
        <span class="field-hint">Action une fois la vérification OK</span>
      </div>
      <div class="seg" role="radiogroup" aria-labelledby="source-action-title">
        {#each SOURCE_ACTION_OPTIONS as o (o.id)}
          <button
            type="button"
            role="radio"
            aria-checked={sourceAction === o.id}
            class="seg-btn"
            class:seg-btn--on={sourceAction === o.id}
            onclick={() => encoder.setSourceAction(o.id)}>{o.label}</button
          >
        {/each}
      </div>
      <p class="current">{sourceActionDesc}</p>

      {#if sourceAction === "move"}
        <div class="path">
          <input
            type="text"
            class="path-input"
            value={sourceMoveDir}
            placeholder={DEFAULT_SOURCE_MOVE_DIR}
            aria-label="Dossier de déplacement des fichiers source"
            spellcheck="false"
            oninput={(e) => encoder.setSourceMoveDir((e.target as HTMLInputElement).value)}
          />
          <button type="button" class="browse" aria-label="Parcourir" title="Parcourir" onclick={browseMoveDir}>
            <FolderOpen size={14} />
          </button>
        </div>
        <p class="note">
          <Info class="w-3 h-3" />
          <span>
            Chemin relatif (ex. <code>{DEFAULT_SOURCE_MOVE_DIR}</code>) : dossier créé à côté de chaque
            source. Chemin absolu : un seul dossier pour tous les fichiers. Un fichier du même nom n'est
            jamais écrasé (un numéro est ajouté).
          </span>
        </p>
      {:else if sourceAction === "trash"}
        <p class="note note--warn">
          <TriangleAlert class="w-3 h-3" />
          <span>
            Limite de Windows : un fichier plus gros que la capacité de la corbeille du disque, ou sur un
            disque sans corbeille (réseau, amovible), peut être supprimé définitivement.
          </span>
        </p>
      {/if}
    </fieldset>
    <div class="field field--note">
      <p class="note">
        <Info class="w-3 h-3" />
        <span>
          {#if !enabled}
            Nécessite la vérification : activez-la ci-dessus, sinon la source n'est jamais touchée.
          {:else if sourceActionLive}
            N'agit que si la vérification est OK. En avertissement ou en échec, la source est conservée.
            Seule la source est concernée, jamais la sortie ; les sous-titres externes restent en place.
          {:else}
            Par défaut la source est conservée. Choisissez une action pour la ranger automatiquement
            après une vérification OK.
          {/if}
        </span>
      </p>
    </div>
  </div>

  <p class="note">
    <Info class="w-3 h-3" />
    <span>
      Échec : fichier illisible, durée hors tolérance, piste manquante, vidéo qui n'est pas en HEVC
      Main 10 (ou pas du codec de la source en copie), résolution ou images par seconde modifiées,
      métadonnées HDR perdues, langue de piste ou piste « par défaut » différente de la demande.
      Avertissement : piste en trop, ordre des pistes différent, titres ou chapitres non appliqués,
      débit vidéo très bas ou très haut pour le CRF visé, durée source inconnue ou ffprobe qui signale
      un souci mineur. Seuls les réglages que vous avez demandés sont contrôlés. En MP4, les titres de
      piste ne sont contrôlés que lorsqu'ils doivent être effacés, et un drapeau « par défaut » faux
      n'est qu'un avertissement. La vérification n'affecte jamais l'encodage lui-même.
    </span>
  </p>
</section>

<style>
  .tab { padding: 24px 28px; max-width: 660px; display: flex; flex-direction: column; gap: 22px; }
  .head { padding-bottom: 2px; }
  .title { margin: 0 0 4px; font-size: var(--fs-lg); font-weight: 600; letter-spacing: -0.02em; color: var(--color-text); }
  .desc { margin: 0; font-size: var(--fs-sm); color: var(--color-subtext); }

  .section { margin: 6px 0 -10px; font-size: var(--fs-xs); font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--color-subtext2); }
  .card { display: flex; flex-direction: column; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); overflow: hidden; }
  .field { display: flex; flex-direction: column; gap: 7px; padding: 11px 14px; margin: 0; border: 0; min-width: 0; }
  .field + .field { border-top: 1px solid var(--color-border); }
  fieldset.field:disabled { opacity: 0.5; }
  .field-title { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); padding: 0; }
  .field-hint { font-size: var(--fs-xs); color: var(--color-subtext2); }

  .sw-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; cursor: pointer; }
  .tol { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .tol-item { display: inline-flex; align-items: center; gap: 6px; font-size: var(--fs-sm); color: var(--color-subtext); }
  .num { width: 5.5rem; padding: 4px 8px; }
  .or { font-size: var(--fs-xs); color: var(--color-subtext2); }

  .note { display: flex; align-items: flex-start; gap: 6px; margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext2); }
  .note :global(svg) { flex-shrink: 0; margin-top: 3px; }

  .field-head { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 2px 12px; }
  .seg { display: flex; width: 100%; border: 1px solid var(--color-border); border-radius: var(--radius-sm); overflow: hidden; background: var(--color-panel); }
  .seg-btn {
    flex: 1 1 0; min-width: 0; padding: 5px 10px; border: none; background: transparent; cursor: pointer;
    color: var(--color-subtext); font-size: var(--fs-xs); font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    transition: background calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1));
  }
  .seg-btn + .seg-btn { border-left: 1px solid var(--color-border); }
  .seg-btn:hover:not(.seg-btn--on) { color: var(--color-text); background: color-mix(in srgb, var(--color-text) 5%, transparent); }
  .seg-btn--on { color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 12%, var(--color-panel)); }
  .seg-btn--on.seg-btn--danger { color: var(--color-danger); background: color-mix(in srgb, var(--color-danger) 12%, var(--color-panel)); }
  .current { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .seg-btn:focus-visible { outline: 2px solid var(--color-accent); outline-offset: -2px; }
  @media (max-width: 560px) { .seg { flex-wrap: wrap; } .seg-btn { flex: 1 1 40%; } }

  .note--warn { color: var(--color-warning, var(--color-subtext)); }
  .field--note { padding-top: 9px; padding-bottom: 9px; }
  .note code { font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); }

  .path { display: flex; gap: 6px; }
  .path-input { flex: 1; min-width: 0; padding: 5px 9px; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text); background: var(--color-panel); border: 1px solid var(--color-border); border-radius: var(--radius-sm); outline: none; }
  .path-input:focus { border-color: var(--color-accent); }
  .browse { display: inline-flex; align-items: center; justify-content: center; width: 30px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-panel); color: var(--color-subtext); cursor: pointer; }
  .browse:hover { color: var(--color-accent); border-color: var(--color-accent); }
  .browse:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }

  .checks > summary { list-style: none; cursor: pointer; display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 11px 14px; }
  .checks > summary::-webkit-details-marker { display: none; }
  .checks[open] > summary { border-bottom: 1px solid var(--color-border); }
  .checks[open] .field-hint { display: none; }
  .checks > summary:focus-visible { outline: 2px solid var(--color-accent); outline-offset: -2px; }
  .legend { display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 6px 10px; padding: 10px 14px; font-size: var(--fs-xs); color: var(--color-subtext); border-bottom: 1px solid var(--color-border); }
  .group { padding: 10px 14px; }
  .group + .group { border-top: 1px solid var(--color-border); }
  .group-title { margin: 0 0 6px; font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; }
  .row { display: flex; align-items: baseline; gap: 8px; font-size: var(--fs-xs); line-height: 1.45; color: var(--color-subtext); }
  .row-main strong { color: var(--color-text); font-weight: 600; }
  .pill { flex-shrink: 0; min-width: 4.6rem; text-align: center; padding: 2px 7px; border-radius: var(--radius-full, 999px); border: 1px solid transparent; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); font-weight: 600; line-height: 1.3; }
  .pill--failed  { color: var(--color-danger);  background: color-mix(in srgb, var(--color-danger) 11%, transparent);  border-color: color-mix(in srgb, var(--color-danger) 25%, transparent); }
  .pill--warning { color: var(--color-warning); background: color-mix(in srgb, var(--color-warning) 12%, transparent); border-color: color-mix(in srgb, var(--color-warning) 28%, transparent); }
  .note--pad { padding: 10px 14px; border-top: 1px solid var(--color-border); }

  :is(.toggle, .num):focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
</style>

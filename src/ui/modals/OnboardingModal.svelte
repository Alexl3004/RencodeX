<script lang="ts">
  import { Button, Modal } from "#components/base";
  import { onboarding as o } from "#lib/stores/app/onboarding.svelte";
  import { ONBOARDING_LANGS, ONBOARDING_STEP_DEFS, OTHER_SETTINGS, otherSettingsCount, presetTagline, isRecommendedPreset } from "#lib/stores/app/onboardingModel";
  import { ffmpegSetup as ff } from "#lib/stores/app/ffmpegSetup.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
  import { DARK_COMBOS } from "#lib/stores/appearance/theme.svelte";
  import { langName } from "#lib/stores/naming";
  import {
    Clapperboard, Download, FolderInput, CircleCheck, TriangleAlert, X, Check,
    Zap, Tag, ListVideo, ChevronUp, ChevronDown, Plus, RotateCcw,
  } from "@lucide/svelte";

  const d = $derived(ff.detection);
  const ready = $derived(!!d?.ready);
  const running = $derived(["prepare", "download", "verify", "extract", "applying", "checking"].includes(ff.phase));
  const presets = $derived(prefs.allEncodePresets());
  const ONBOARDING_STEPS = ONBOARDING_STEP_DEFS.map((d) => d.label);
  const id = $derived(o.stepId);
  const combos = DARK_COMBOS;
  const rows = $derived(id === "done" ? o.summary() : []);
  const TIPS: { keys: string; text: string }[] = [
    { keys: "Glisser-déposer", text: "Déposez des fichiers ou des dossiers entiers dans la file d'attente." },
    { keys: "Ctrl+O",          text: "Ajouter des fichiers ; Ctrl+2 / 3 / 4 ouvrent Encodage, Nommage, Statistiques." },
    { keys: "Clic droit",      text: "Sur un fichier : préréglage propre, renommage (F2), infos, aperçu FFmpeg." },
    { keys: "Ctrl+P",          text: "Passer au préréglage suivant. Tous les raccourcis se modifient dans Paramètres." },
  ];

  const phaseLabel = $derived(
    ff.phase === "prepare"  ? "Préparation…" :
    ff.phase === "download" ? "Téléchargement de FFmpeg…" :
    ff.phase === "verify"   ? "Vérification du fichier téléchargé…" :
    ff.phase === "extract"  ? "Installation…" :
    ff.phase === "applying" ? "Enregistrement…" : "Recherche de FFmpeg…",
  );

  function mb(n: number): string {
    return (n / (1024 * 1024)).toFixed(n >= 100 * 1024 * 1024 ? 0 : 1);
  }
</script>

{#if o.visible}
  <Modal
    title="Pour bien commencer"
    icon={Clapperboard}
    width={640}
    flush
    dim
    busy={running}
    closeOnBackdrop={false}
    onclose={() => o.skip()}
  >
    <div class="progress" role="progressbar" aria-label="Progression de l'assistant"
         aria-valuemin="0" aria-valuemax="100" aria-valuenow={o.percent}>
      <div class="progress-fill" style={`width:${o.percent}%`}></div>
    </div>
    <ol class="steps" aria-label="Étapes">
      {#each ONBOARDING_STEPS as label, i}
        <li class:active={i === o.step} class:done={i < o.step}>
          <Button variant="ghost" size="sm" class="dot" disabled={i > o.step || running}
                  aria-label={`Étape ${i + 1} : ${label}`} aria-current={i === o.step ? "step" : undefined}
                  onclick={() => o.goTo(i)}>
          </Button>
        </li>
      {/each}
    </ol>
    <div class="step-label"><strong>Étape {o.step + 1} sur {o.stepCount} · {ONBOARDING_STEPS[o.step]}</strong><span>{ONBOARDING_STEP_DEFS[o.step].hint}</span></div>

    <div class="body" aria-live="polite">
      {#if id === "welcome"}
        <!-- ── Bienvenue ── -->
        <p class="lead">Bienvenue ! Voyons ensemble comment démarrer.</p>
        <p class="sub">Quelques questions simples, une minute au plus. Aucun choix n'est définitif : tout se modifie plus tard dans les Paramètres, et vous pouvez passer l'assistant à tout moment.</p>
        <div class="features">
          <div class="feature"><Zap class="ico" aria-hidden="true" />
            <span><strong>Alléger vos vidéos</strong><small>Réduit la taille des fichiers en gardant une belle qualité (format H.265 ou H.264 au choix, avec votre carte NVIDIA).</small></span></div>
          <div class="feature"><Tag class="ico" aria-hidden="true" />
            <span><strong>Renommer proprement</strong><small>Les fichiers terminés reçoivent un nom clair : titre, résolution, langues…</small></span></div>
          <div class="feature"><ListVideo class="ico" aria-hidden="true" />
            <span><strong>Traiter plusieurs fichiers d'un coup</strong><small>Ajoutez vos vidéos, lancez, et suivez l'avancement. Pause possible à tout moment.</small></span></div>
        </div>
        <p class="note">Pour fonctionner, RenCodeX a besoin de Windows et d'une carte graphique NVIDIA récente.</p>

      {:else if id === "ffmpeg"}
        <!-- ── FFmpeg ── -->
        {#if running}
          <p class="lead">{phaseLabel}</p>
          {#if ff.phase === "download"}
            <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"
                 aria-valuenow={ff.percent === null ? undefined : Math.round(ff.percent)}>
              <div class="bar-fill" class:bar-fill--indet={ff.percent === null}
                   style={ff.percent === null ? "" : `width:${ff.percent}%`}></div>
            </div>
            <div class="meta">
              <span>{mb(ff.downloaded)}{ff.total ? ` / ${mb(ff.total)}` : ""} Mo</span>
              {#if ff.percent !== null}<span>{Math.round(ff.percent)} %</span>{/if}
            </div>
          {:else}
            <div class="bar"><div class="bar-fill bar-fill--indet"></div></div>
          {/if}
          {#if ff.phase === "prepare" || ff.phase === "download"}
            <div class="actions"><Button variant="secondary" onclick={() => ff.cancelDownload()}>Annuler</Button></div>
          {/if}
        {:else if ready}
          <div class="state state--ok">
            <CircleCheck class="ico" aria-hidden="true" />
            <div>
              <strong>FFmpeg est prêt{d?.version ? ` (v${d.version})` : ""}.</strong>
              <span class="path">{d?.configuredPath}</span>
            </div>
          </div>
        {:else}
          {#if ff.phase === "error" && ff.error}
            <div class="state state--err">
              <TriangleAlert class="ico" aria-hidden="true" />
              <div><strong>Ça n'a pas fonctionné.</strong><span>{ff.error}</span><span>Vous pouvez réessayer ou choisir l'autre option.</span></div>
            </div>
          {:else}
            <p class="lead">RenCodeX s'appuie sur FFmpeg, un outil gratuit qui fait le travail sur vos vidéos.</p>
            <p class="sub">Si vous ne savez pas quoi choisir, prenez la première option : tout est automatique.</p>
          {/if}

          {#if d && d.candidates.length > 0}
            <div class="group">
              <div class="group-title section-title">Déjà présent sur ce PC</div>
              {#each d.candidates as c (c.path)}
                <div class="cand">
                  <div class="cand-info">
                    <span class="path" title={c.path}>{c.path}</span>
                    <span class="ver">{c.version ? `v${c.version.replace(/^n(?=\d)/, "")}` : "version inconnue"}{c.source === "rencodex" ? " · installé par RenCodeX" : ""}</span>
                  </div>
                  <Button variant="primary" onclick={() => ff.apply(c.path)}><Check class="ico" /> Utiliser</Button>
                </div>
              {/each}
            </div>
          {/if}

          <div class="choices">
            <Button variant="ghost" class="choice choice--main" onclick={() => ff.download()}>
              <Download class="ico" aria-hidden="true" />
              <span>
                <strong>Installer automatiquement <em class="reco">Recommandé</em></strong>
                <small>Téléchargement d'environ 200 Mo, vérifié automatiquement. Prévoyez quelques minutes.</small>
              </span>
            </Button>
            <Button variant="ghost" class="choice" onclick={() => ff.browse()}>
              <FolderInput class="ico" aria-hidden="true" />
              <span>
                <strong>Je l'ai déjà sur mon PC</strong>
                <small>Indiquez où se trouve le fichier ffmpeg.exe.</small>
              </span>
            </Button>
          </div>
        {/if}

      {:else if id === "output"}
        <!-- ── Dossier de sortie ── -->
        <p class="lead">Où ranger vos vidéos terminées ?</p>
        <p class="sub">Dans le doute, gardez Téléchargements : vous pourrez changer de dossier à tout moment, même pendant l'utilisation.</p>
        <div class="cand">
          <div class="cand-info">
            <span class="path" title={encoder.outputDir}>{encoder.outputDir || "…"}</span>
            <span class="ver">{encoder.defaultOutputDir ? "Dossier par défaut choisi" : "Dossier Téléchargements (par défaut)"}</span>
          </div>
        </div>
        <div class="choices">
          <Button variant="ghost" class="choice choice--main" onclick={() => o.chooseOutputDir()}>
            <FolderInput class="ico" aria-hidden="true" />
            <span><strong>Choisir un autre dossier…</strong><small>Par exemple un disque réservé à vos vidéos.</small></span>
          </Button>
          {#if encoder.defaultOutputDir}
            <Button variant="ghost" class="choice" onclick={() => o.keepDownloads()}>
              <Check class="ico" aria-hidden="true" />
              <span><strong>Revenir à Téléchargements</strong><small>Le dossier proposé par défaut.</small></span>
            </Button>
          {/if}
        </div>
        {#if o.dirError}
          <div class="state state--err"><TriangleAlert class="ico" aria-hidden="true" /><div><span>{o.dirError}</span></div></div>
        {/if}

      {:else if id === "preset"}
        <!-- ── Préréglage ── -->
        <p class="lead">Quel équilibre entre vitesse et qualité ?</p>
        <p class="sub">Vous pourrez en changer à tout moment, pour tous vos fichiers ou un seul.</p>
        <div class="choices" role="radiogroup" aria-label="Préréglage par défaut">
          {#each presets as p (p.id)}
            <label class="choice" class:choice--sel={o.presetId === p.id}>
              <input type="radio" name="onb-preset" value={p.id}
                     checked={o.presetId === p.id} onchange={() => (o.presetId = p.id)} />
              <span>
                <strong>{p.label}{#if isRecommendedPreset(p.id)} <em class="reco">Recommandé</em>{/if}</strong>
                <small>{presetTagline(p.id, p.description ?? (p.videoMode === "copy" ? "Vidéo copiée sans réencodage" : "Réglage personnalisé"))}</small>
              </span>
            </label>
          {/each}
        </div>

      {:else if id === "languages"}
        <!-- ── Langues ── -->
        <p class="lead">Dans quelles langues regarder vos vidéos ?</p>
        <p class="sub">Quand une vidéo contient plusieurs langues, RenCodeX démarre avec la première de votre liste qu'il trouve. Les flèches changent l'ordre. Les réglages proposés conviennent à la plupart des cas.</p>
        <div class="cols">
          {#each [
            { title: "Voix (audio)", list: o.audioLangs, toggle: o.toggleAudio, move: o.moveAudio },
            { title: "Sous-titres", list: o.subLangs, toggle: o.toggleSub, move: o.moveSub },
          ] as col (col.title)}
            <div class="col">
              <div class="group-title section-title">{col.title}</div>
              {#if col.list.length === 0}<span class="ver">Aucune langue sélectionnée.</span>{/if}
              <ol class="langs">
                {#each col.list as code, i (code)}
                  <li class="lang">
                    <span class="rank">{i + 1}</span>
                    <span class="lang-name">{langName(code)}</span>
                    <Button variant="ghost" size="sm" class="mini" disabled={i === 0} aria-label={`Monter ${langName(code)}`} onclick={() => col.move(code, -1)}><ChevronUp class="ico-sm" aria-hidden="true" /></Button>
                    <Button variant="ghost" size="sm" class="mini" disabled={i === col.list.length - 1} aria-label={`Descendre ${langName(code)}`} onclick={() => col.move(code, 1)}><ChevronDown class="ico-sm" aria-hidden="true" /></Button>
                    <Button variant="ghost" size="sm" class="mini" aria-label={`Retirer ${langName(code)}`} onclick={() => col.toggle(code)}><X class="ico-sm" aria-hidden="true" /></Button>
                  </li>
                {/each}
              </ol>
              <div class="chips">
                {#each ONBOARDING_LANGS.filter((c) => !col.list.includes(c)) as code (code)}
                  <Button variant="ghost" size="sm" class="chip" onclick={() => col.toggle(code)}><Plus class="ico-sm" aria-hidden="true" />{langName(code)}</Button>
                {/each}
              </div>
            </div>
          {/each}
        </div>
        <div class="actions">
          <Button variant="secondary" onclick={() => o.resetLangs()}><RotateCcw class="ico" /> Remettre les valeurs proposées</Button>
        </div>

      {:else if id === "appearance"}
        <!-- ── Apparence ── -->
        <p class="lead">Choisissez l'apparence de l'application.</p>
        <p class="sub">Cliquez pour voir le résultat tout de suite. Rien d'important ici : c'est une question de goût, et ça se change dans Paramètres › Apparence.</p>
        <div class="swatches" role="radiogroup" aria-label="Palette">
          {#each combos as c (c.id)}
            <Button variant="ghost" role="radio" aria-checked={o.comboId === c.id} class={o.comboId === c.id ? "swatch on" : "swatch"}
                    onclick={() => o.pickCombo(c)}>
              <span class="sw-chip" style={`background:${c.bg};`}><span class="sw-dot" style={`background:${c.accent};`}></span></span>
              <span class="sw-label">{c.label}</span>
            </Button>
          {/each}
        </div>

      {:else}
        <!-- ── Terminé ── -->
        <p class="lead">C'est prêt !</p>
        <p class="sub">Voici un résumé de vos choix. Cliquez sur « Terminer » pour les enregistrer et commencer.</p>
        <ul class="recap">
          {#each rows as r (r.key)}
            <li class="recap-row recap-row--{r.status}">
              {#if r.status === "warn"}<TriangleAlert class="ico" aria-hidden="true" />{:else}<CircleCheck class="ico" aria-hidden="true" />{/if}
              <span class="recap-label">{r.label}</span>
              <span class="recap-value" title={r.value}>{r.value}</span>
            </li>
          {/each}
        </ul>
        {#if rows.some((r) => r.key === "ffmpeg" && r.status === "warn")}
          <div class="state state--err">
            <TriangleAlert class="ico" aria-hidden="true" />
            <div><strong>FFmpeg n'est pas configuré.</strong><span>Sans lui, l'analyse et l'encodage sont impossibles. Revenez à l'étape FFmpeg, ou configurez-le plus tard dans Paramètres › FFmpeg.</span></div>
          </div>
        {/if}
        <div class="group">
          <div class="group-title section-title">Pour bien commencer</div>
          <ul class="tips">
            {#each TIPS as t}<li><kbd>{t.keys}</kbd><span>{t.text}</span></li>{/each}
          </ul>
        </div>
        <details class="more">
          <summary>Pour aller plus loin : {otherSettingsCount()} autres réglages (facultatif)</summary>
          {#each OTHER_SETTINGS as g (g.title)}
            <div class="group-title section-title more-title">{g.title}</div>
            <ul class="more-list">
              {#each g.items as it (it.key)}
                <li><strong>{it.label}</strong><span class="where">{it.where}</span><small>{it.desc}</small></li>
              {/each}
            </ul>
          {/each}
        </details>
        <p class="note">Cet assistant se rouvre depuis Aide › Assistant de configuration.</p>
      {/if}
    </div>

    {#snippet footer()}
      {#if !o.isLast}
        <Button variant="ghost" disabled={running} onclick={() => o.skip()} title="Fermer sans rien changer. Vous pourrez le rouvrir depuis Aide › Assistant de configuration.">Passer l'assistant</Button>
      {/if}
      <div class="spacer"></div>
      {#if o.step > 0}
        <Button variant="secondary" disabled={running} onclick={() => o.back()}>Retour</Button>
      {/if}
      <Button variant="primary" disabled={running} onclick={() => o.next()}>
        {o.isLast ? "Terminer" : id === "welcome" ? "Commencer" : id === "ffmpeg" && !ready ? "Continuer sans FFmpeg" : "Suivant"}
      </Button>
    {/snippet}
  </Modal>
{/if}

<style>
  /* Maquettes L5-18/19 : la progression se lit aux 7 segments ; la barre reste pour les lecteurs d'écran. */
  .progress { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .progress-fill { height: 100%; background: var(--color-accent-fill); transition: width calc(0.2s * var(--motion-scale, 1)) var(--ease); }

  /* Étapes : c'est une vraie séquence, d'où les numéros. Étape courante : contour d'accent ; étapes faites : coche. */
  /* Étapes : 7 segments (cliquables pour revenir à une étape faite) ; faits et courant en accent de surface. */
  .steps { display: flex; gap: var(--sp-3); margin: 0; padding: var(--sp-6) var(--sp-7) 0; list-style: none; }
  .steps li { display: flex; flex: 1; }
  .steps :global(.btn.dot) {
    flex: 1; width: 100%; min-height: 0; height: var(--sp-4); padding: var(--sp-1) 0; border: 0; border-radius: var(--radius-full);
    background-color: var(--color-track); background-clip: content-box;
  }
  .steps :global(.btn.dot:disabled), .steps :global(.btn.dot.btn-ghost:disabled) { opacity: 1; background-color: var(--color-border2); }
  .steps li.active :global(.btn.dot), .steps li.done :global(.btn.dot) { background-color: var(--color-accent-fill); }
  .step-label { flex-shrink: 0; padding: var(--sp-3) var(--sp-7) 0; font-size: var(--fs-xs); color: var(--color-subtext); display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-3); }
  .step-label strong { color: var(--color-subtext); font-weight: 400; }
  .step-label span { color: var(--color-subtext2); }

  /* « Recommandé » : mention en texte, pas une pastille teintée. */
  .reco { margin-left: var(--sp-3); font-style: normal; font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); }

  /* --bleed = marge latérale du corps : les listes s'étendent bord à bord. */
  .body { --bleed: var(--sp-7); flex: 1; padding: var(--sp-6) var(--bleed) var(--sp-7); display: flex; flex-direction: column; gap: var(--sp-6); overflow-y: auto; min-height: 220px; }
  .lead { margin: 0; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.3; color: var(--color-text); }
  .sub  { margin: calc(-1 * var(--sp-3)) 0 0; font-size: var(--fs-body-lg); color: var(--color-subtext); line-height: 1.5; }

  /* États : icône de couleur sémantique, texte. */
  .state { display: flex; gap: var(--sp-4); align-items: flex-start; font-size: var(--fs-sm); line-height: 1.5; }
  .state div { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
  .state strong { color: var(--color-text); }
  .state--ok  { color: var(--color-success); }
  .state--err { color: var(--color-danger); }
  .state span { color: var(--color-subtext); word-break: break-word; }

  .group { display: flex; flex-direction: column; gap: var(--sp-3); }

  /* Candidat FFmpeg / dossier choisi : ligne bord à bord entre filets, sans fond. */
  .cand { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-5); margin: 0 calc(-1 * var(--bleed)); padding: var(--sp-4) var(--bleed); border-block: 1px solid var(--color-border); }
  .cand + .cand { border-top-color: var(--row-line); margin-top: -1px; }
  .cand-info { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
  .path { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ver  { font-size: var(--fs-xs); color: var(--color-subtext); }

  /* Choix : lignes bord à bord séparées par des filets (icône, titre, explication) ; ni carte ni contour. */
  /* Maquette L5-19 : chaque choix est une carte ; le choix retenu prend un filet plus marqué. */
  .choices { display: flex; flex-direction: column; gap: var(--sp-4); }
  /* Le choix recommandé n'a pas de couleur à part : la mention suffit. */
  .choices :global(.btn.choice), .choices label.choice {
    display: flex; gap: var(--sp-5); align-items: flex-start; justify-content: flex-start; min-height: 0;
    padding: var(--sp-5); text-align: left; font-weight: 400;
    border: 1px solid var(--color-border); border-radius: var(--r-card); background-color: var(--color-layer-1); color: var(--color-text);
  }
  .choices :global(.btn.choice > svg) { margin-top: var(--sp-1); color: var(--color-subtext); }
  .choices label.choice:hover { background-image: linear-gradient(var(--hover-veil), var(--hover-veil)); }
  /* Préréglage choisi : couche de sélection des listes (le bouton radio porte l'accent). */
  .choices label.choice--sel { border-color: var(--color-text); }
  .choice input[type="radio"] { margin-top: 3px; accent-color: var(--color-accent); }
  .choices :global(.choice span) { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
  .choices :global(.choice strong) { font-size: var(--fs-body-lg); font-weight: 600; }
  .choices :global(.choice small) { font-size: var(--fs-xs); color: var(--color-subtext); line-height: 1.5; white-space: normal; }

  /* Téléchargement : barre fine ; l'indéterminé glisse (indicateur d'activité, comme un spinner). */
  /* Piste en voile (la fenêtre est déjà sur la couche de --color-track) : même fond que l'interrupteur éteint. */
  .bar { height: 4px; border-radius: var(--radius-full); background: var(--pressed-veil); overflow: hidden; }
  .bar-fill { height: 100%; border-radius: inherit; background: var(--color-accent-fill); transition: width calc(0.12s * var(--motion-scale, 1)) linear; box-shadow: var(--sh-fill-edge); }
  .bar-fill--indet { width: 35%; animation: onb-slide 1.1s ease-in-out infinite; }
  /* translateX (composité) : % relatifs à la barre (35 % de la piste) → 100 / 35 ≈ 286 % pour sortir à droite. */
  @keyframes onb-slide { from { transform: translateX(-100%); } to { transform: translateX(286%); } }
  .meta { display: flex; justify-content: space-between; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }

  .actions { display: flex; justify-content: flex-end; gap: var(--sp-4); }
  .spacer { flex: 1; }
  .note { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); line-height: 1.5; }

  /* Maquette L5-18 : fonctionnalités en cartes, icône dans un carré. */
  .features { display: flex; flex-direction: column; gap: var(--sp-4); }
  .feature {
    display: flex; gap: var(--sp-5); align-items: center; padding: var(--sp-5);
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card); color: var(--color-text);
  }
  .feature > :global(svg) { flex: none; box-sizing: content-box; padding: var(--sp-3); border-radius: var(--r-ctl); background: var(--color-layer-3); }
  .feature span { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
  .feature strong { font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .feature small { font-size: var(--fs-xs); color: var(--color-subtext); line-height: 1.5; }

  /* Langues : liste ordonnée (rang, nom, boutons-icônes) puis langues à ajouter. */
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-6); }
  .col { display: flex; flex-direction: column; gap: var(--sp-3); min-width: 0; }
  /* Deux colonnes côte à côte : pas de débord, des filets seulement. */
  .langs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; border-block: 1px solid var(--color-border); }
  .langs:empty { display: none; }
  .lang { display: flex; align-items: center; gap: var(--sp-3); padding: var(--sp-1) 0; font-size: var(--fs-sm); }
  .lang + .lang { border-top: 1px solid var(--row-line); }
  .rank { width: 16px; flex-shrink: 0; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; text-align: center; color: var(--color-subtext); }
  .lang-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }
  .lang :global(.btn.mini) { width: var(--ctl-h-sm); padding: 0; color: var(--color-subtext); }
  .lang :global(.btn.mini:hover:not(:disabled)) { color: var(--color-text); }
  .chips { display: flex; flex-wrap: wrap; gap: var(--sp-1); }
  .chips :global(.btn.chip) { gap: var(--sp-2); font-weight: 400; color: var(--color-subtext); }
  .chips :global(.btn.chip:hover) { color: var(--color-text); }

  /* Palettes : la palette choisie porte un contour d'accent. */
  .swatches { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: var(--sp-4); }
  .swatches :global(.btn.swatch) { flex-direction: column; align-items: stretch; gap: var(--sp-3); min-height: 0; padding: var(--sp-3); font-weight: 400; border: 1px solid var(--color-border); border-radius: var(--r-card); background-color: var(--color-layer-2); }
  .swatches :global(.btn.swatch.on) { border-color: var(--color-accent); }
  .sw-chip { height: 36px; border-radius: var(--r-ctl); border: 1px solid var(--color-border2); display: flex; align-items: center; justify-content: center; }
  .sw-dot { width: 16px; height: 16px; border-radius: 50%; }
  .sw-label { font-size: var(--fs-xs); color: var(--color-text); text-align: center; }

  /* Résumé final : liste groupée ; l'icône seule porte l'état. */
  .recap { list-style: none; margin: 0 calc(-1 * var(--bleed)); padding: 0; display: flex; flex-direction: column; border-block: 1px solid var(--color-border); }
  .recap-row { display: flex; align-items: center; gap: var(--sp-5); padding: var(--sp-4) var(--bleed); font-size: var(--fs-sm); color: var(--color-subtext); }
  .recap-row + .recap-row { border-top: 1px solid var(--row-line); }
  .recap-row--ok > :global(svg) { color: var(--color-success); }
  .recap-row--warn > :global(svg) { color: var(--color-danger); }
  .recap-label { width: 110px; flex-shrink: 0; color: var(--color-text); }
  .recap-value { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-subtext); }

  .tips { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-3); }
  .tips li { display: flex; gap: var(--sp-5); align-items: baseline; font-size: var(--fs-xs); color: var(--color-subtext); line-height: 1.5; }

  /* « Pour aller plus loin » : section dépliable séparée par un filet, sans boîte. */
  .more { padding-top: var(--sp-5); border-top: 1px solid var(--row-line); }
  .more summary { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .more-title { margin-top: var(--sp-5); }
  .more-list { list-style: none; margin: var(--sp-3) 0 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-3); }
  .more-list li { display: grid; grid-template-columns: 120px 1fr; column-gap: var(--sp-5); font-size: var(--fs-xs); line-height: 1.5; }
  .more-list strong { color: var(--color-text); font-weight: 600; }
  .more-list .where { color: var(--color-subtext); }
  .more-list small { grid-column: 2; color: var(--color-subtext); }

  kbd {
    flex-shrink: 0; min-width: 92px; text-align: center; padding: 0 var(--sp-3); border: 1px solid var(--color-border);
    border-radius: var(--r-ctl); background: var(--color-layer-1); color: var(--color-text);
    font-size: var(--fs-xs); font-weight: 500;
  }
</style>

<script lang="ts">
  import { onboarding as o } from "$lib/stores/app/onboarding.svelte";
  import { ONBOARDING_LANGS, ONBOARDING_STEP_DEFS, OTHER_SETTINGS, otherSettingsCount, presetTagline, isRecommendedPreset } from "$lib/stores/app/onboardingModel";
  import { ffmpegSetup as ff } from "$lib/stores/app/ffmpegSetup.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { prefs } from "$lib/stores/prefs/prefs.store.svelte";
  import { theme, DARK_COMBOS, LIGHT_COMBOS } from "$lib/stores/appearance/theme.svelte";
  import { langName } from "$lib/stores/naming";
  import {
    Clapperboard, Download, FolderInput, CircleCheck, TriangleAlert, X, Check,
    Zap, Tag, ListVideo, ChevronUp, ChevronDown, Plus, Sun, Moon, RotateCcw,
  } from "@lucide/svelte";

  const d = $derived(ff.detection);
  const ready = $derived(!!d?.ready);
  const running = $derived(["prepare", "download", "verify", "extract", "applying", "checking"].includes(ff.phase));
  const presets = $derived(prefs.allEncodePresets());
  const ONBOARDING_STEPS = ONBOARDING_STEP_DEFS.map((d) => d.label);
  const id = $derived(o.stepId);
  const combos = $derived(theme.dark ? DARK_COMBOS : LIGHT_COMBOS);
  const rows = $derived(id === "done" ? o.summary() : []);
  const TIPS: { keys: string; text: string }[] = [
    { keys: "Glisser-déposer", text: "Déposez des fichiers ou des dossiers entiers sur l'onglet Accueil." },
    { keys: "Ctrl+O",          text: "Ajouter des fichiers ; Ctrl+1 … Ctrl+6 pour changer d'onglet." },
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
  function onKeydown(e: KeyboardEvent) {
    if (e.key === "Escape" && o.visible && !running) o.skip();
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if o.visible}
  <div class="backdrop" role="presentation"></div>
  <div class="win" role="dialog" aria-modal="true" aria-labelledby="onb-title" data-surface="modal">
    <div class="titlebar">
      <div class="titlebar-left">
        <div class="win-icon"><Clapperboard class="w-3.5 h-3.5" style="color:var(--color-accent);" /></div>
        <span id="onb-title" class="win-title">Bienvenue dans RenCodeX</span>
      </div>
      {#if !running}
        <button class="win-btn" onclick={() => o.skip()} aria-label="Passer l'assistant"><X class="w-3.5 h-3.5" /></button>
      {/if}
    </div>

    <div class="progress" role="progressbar" aria-label="Progression de l'assistant"
         aria-valuemin="0" aria-valuemax="100" aria-valuenow={o.percent}>
      <div class="progress-fill" style={`width:${o.percent}%`}></div>
    </div>
    <ol class="steps" aria-label="Étapes">
      {#each ONBOARDING_STEPS as label, i}
        <li class:active={i === o.step} class:done={i < o.step}>
          <button type="button" class="dot" disabled={i > o.step || running}
                  aria-label={`Étape ${i + 1} : ${label}`} aria-current={i === o.step ? "step" : undefined}
                  onclick={() => o.goTo(i)}>
            {#if i < o.step}<Check class="w-3 h-3" />{:else}{i + 1}{/if}
          </button>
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
          <div class="feature"><Zap class="w-4 h-4 shrink-0" />
            <span><strong>Alléger vos vidéos</strong><small>Réduit la taille des fichiers en gardant une belle qualité (format H.265, avec votre carte NVIDIA).</small></span></div>
          <div class="feature"><Tag class="w-4 h-4 shrink-0" />
            <span><strong>Renommer proprement</strong><small>Les fichiers terminés reçoivent un nom clair : titre, résolution, langues…</small></span></div>
          <div class="feature"><ListVideo class="w-4 h-4 shrink-0" />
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
            <div class="actions"><button type="button" class="btn btn-secondary" onclick={() => ff.cancelDownload()}>Annuler</button></div>
          {/if}
        {:else if ready}
          <div class="state state--ok">
            <CircleCheck class="w-5 h-5 shrink-0" />
            <div>
              <strong>FFmpeg est prêt{d?.version ? ` (v${d.version})` : ""}.</strong>
              <span class="path">{d?.configuredPath}</span>
            </div>
          </div>
        {:else}
          {#if ff.phase === "error" && ff.error}
            <div class="state state--err">
              <TriangleAlert class="w-5 h-5 shrink-0" />
              <div><strong>Ça n'a pas fonctionné.</strong><span>{ff.error}</span><span>Vous pouvez réessayer ou choisir l'autre option.</span></div>
            </div>
          {:else}
            <p class="lead">RenCodeX s'appuie sur FFmpeg, un outil gratuit qui fait le travail sur vos vidéos.</p>
            <p class="sub">Si vous ne savez pas quoi choisir, prenez la première option : tout est automatique.</p>
          {/if}

          {#if d && d.candidates.length > 0}
            <div class="group">
              <div class="group-title">Déjà présent sur ce PC</div>
              {#each d.candidates as c (c.path)}
                <div class="cand">
                  <div class="cand-info">
                    <span class="path" title={c.path}>{c.path}</span>
                    <span class="ver">{c.version ? `v${c.version}` : "version inconnue"}{c.source === "rencodex" ? " · installé par RenCodeX" : ""}</span>
                  </div>
                  <button type="button" class="btn btn-primary" onclick={() => ff.apply(c.path)}><Check class="w-3.5 h-3.5" /> Utiliser</button>
                </div>
              {/each}
            </div>
          {/if}

          <div class="choices">
            <button type="button" class="choice choice--main" onclick={() => ff.download()}>
              <Download class="w-4 h-4 shrink-0" />
              <span>
                <strong>Installer automatiquement <em class="reco">Recommandé</em></strong>
                <small>Téléchargement d'environ 200 Mo, vérifié automatiquement. Prévoyez quelques minutes.</small>
              </span>
            </button>
            <button type="button" class="choice" onclick={() => ff.browse()}>
              <FolderInput class="w-4 h-4 shrink-0" />
              <span>
                <strong>Je l'ai déjà sur mon PC</strong>
                <small>Indiquez où se trouve le fichier ffmpeg.exe.</small>
              </span>
            </button>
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
          <button type="button" class="choice choice--main" onclick={() => o.chooseOutputDir()}>
            <FolderInput class="w-4 h-4 shrink-0" />
            <span><strong>Choisir un autre dossier…</strong><small>Par exemple un disque réservé à vos vidéos.</small></span>
          </button>
          {#if encoder.defaultOutputDir}
            <button type="button" class="choice" onclick={() => o.keepDownloads()}>
              <Check class="w-4 h-4 shrink-0" />
              <span><strong>Revenir à Téléchargements</strong><small>Le dossier proposé par défaut.</small></span>
            </button>
          {/if}
        </div>
        {#if o.dirError}
          <div class="state state--err"><TriangleAlert class="w-5 h-5 shrink-0" /><div><span>{o.dirError}</span></div></div>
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
              <div class="group-title">{col.title}</div>
              {#if col.list.length === 0}<span class="ver">Aucune langue sélectionnée.</span>{/if}
              <ol class="langs">
                {#each col.list as code, i (code)}
                  <li class="lang">
                    <span class="rank">{i + 1}</span>
                    <span class="lang-name">{langName(code)}</span>
                    <button type="button" class="mini" disabled={i === 0} aria-label={`Monter ${langName(code)}`} onclick={() => col.move(code, -1)}><ChevronUp class="w-3.5 h-3.5" /></button>
                    <button type="button" class="mini" disabled={i === col.list.length - 1} aria-label={`Descendre ${langName(code)}`} onclick={() => col.move(code, 1)}><ChevronDown class="w-3.5 h-3.5" /></button>
                    <button type="button" class="mini" aria-label={`Retirer ${langName(code)}`} onclick={() => col.toggle(code)}><X class="w-3.5 h-3.5" /></button>
                  </li>
                {/each}
              </ol>
              <div class="chips">
                {#each ONBOARDING_LANGS.filter((c) => !col.list.includes(c)) as code (code)}
                  <button type="button" class="chip" onclick={() => col.toggle(code)}><Plus class="w-3 h-3" />{langName(code)}</button>
                {/each}
              </div>
            </div>
          {/each}
        </div>
        <div class="actions">
          <button type="button" class="btn btn-secondary" onclick={() => o.resetLangs()}><RotateCcw class="w-3.5 h-3.5" /> Remettre les valeurs proposées</button>
        </div>

      {:else if id === "appearance"}
        <!-- ── Apparence ── -->
        <p class="lead">Choisissez l'apparence de l'application.</p>
        <p class="sub">Cliquez pour voir le résultat tout de suite. Rien d'important ici : c'est une question de goût, et ça se change dans Paramètres › Interface.</p>
        <div class="seg" role="radiogroup" aria-label="Mode">
          <button type="button" role="radio" aria-checked={theme.dark} class:on={theme.dark} onclick={() => o.setDark(true)}><Moon class="w-3.5 h-3.5" /> Sombre</button>
          <button type="button" role="radio" aria-checked={!theme.dark} class:on={!theme.dark} onclick={() => o.setDark(false)}><Sun class="w-3.5 h-3.5" /> Clair</button>
        </div>
        <div class="swatches" role="radiogroup" aria-label="Palette">
          {#each combos as c (c.id)}
            <button type="button" role="radio" aria-checked={o.comboId === c.id} class="swatch" class:on={o.comboId === c.id}
                    onclick={() => o.pickCombo(c)}>
              <span class="sw-chip" style={`background:${c.bg};`}><span class="sw-dot" style={`background:${c.accent};`}></span></span>
              <span class="sw-label">{c.label}</span>
            </button>
          {/each}
        </div>

      {:else}
        <!-- ── Terminé ── -->
        <p class="lead">C'est prêt !</p>
        <p class="sub">Voici un résumé de vos choix. Cliquez sur « Terminer » pour les enregistrer et commencer.</p>
        <ul class="recap">
          {#each rows as r (r.key)}
            <li class="recap-row recap-row--{r.status}">
              {#if r.status === "warn"}<TriangleAlert class="w-4 h-4 shrink-0" />{:else}<CircleCheck class="w-4 h-4 shrink-0" />{/if}
              <span class="recap-label">{r.label}</span>
              <span class="recap-value" title={r.value}>{r.value}</span>
            </li>
          {/each}
        </ul>
        {#if rows.some((r) => r.key === "ffmpeg" && r.status === "warn")}
          <div class="state state--err">
            <TriangleAlert class="w-5 h-5 shrink-0" />
            <div><strong>FFmpeg n'est pas configuré.</strong><span>Sans lui, l'analyse et l'encodage sont impossibles. Revenez à l'étape FFmpeg, ou configurez-le plus tard dans Paramètres › FFmpeg.</span></div>
          </div>
        {/if}
        <div class="group">
          <div class="group-title">Pour bien commencer</div>
          <ul class="tips">
            {#each TIPS as t}<li><kbd>{t.keys}</kbd><span>{t.text}</span></li>{/each}
          </ul>
        </div>
        <details class="more">
          <summary>Pour aller plus loin : {otherSettingsCount()} autres réglages (facultatif)</summary>
          {#each OTHER_SETTINGS as g (g.title)}
            <div class="group-title more-title">{g.title}</div>
            <ul class="more-list">
              {#each g.items as it (it.key)}
                <li><strong>{it.label}</strong><span class="where">{it.where}</span><small>{it.desc}</small></li>
              {/each}
            </ul>
          {/each}
        </details>
        <p class="note">Cet assistant se rouvre depuis Paramètres › FFmpeg.</p>
      {/if}
    </div>

    <div class="footer">
      <button type="button" class="btn btn-secondary" disabled={running} onclick={() => o.skip()} title="Fermer sans rien changer. Vous pourrez rouvrir l'assistant depuis Paramètres › FFmpeg.">Passer l'assistant</button>
      <div class="spacer"></div>
      {#if o.step > 0}
        <button type="button" class="btn btn-secondary" disabled={running} onclick={() => o.back()}>Retour</button>
      {/if}
      <button type="button" class="btn btn-primary" disabled={running} onclick={() => o.next()}>
        {o.isLast ? "Terminer" : id === "welcome" ? "Commencer" : id === "ffmpeg" && !ready ? "Continuer sans FFmpeg" : "Suivant"}
      </button>
    </div>
  </div>
{/if}

<style>
  .backdrop { position: fixed; inset: 0; z-index: 9980; background: rgba(0, 0, 0, 0.55); }
  .win {
    position: fixed; z-index: 9981; top: 50%; left: 50%; transform: translate(-50%, -50%);
    width: 600px; max-width: 94vw; max-height: 88vh;
    background: var(--color-panel); border: 1px solid var(--color-border); border-radius: var(--radius-md);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6), 0 0 0 0.5px rgba(255, 255, 255, 0.04);
    display: flex; flex-direction: column; overflow: hidden;
  }
  .titlebar {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    height: 40px; padding: 0 6px 0 12px; background: var(--color-surface);
    border-bottom: 1px solid var(--color-border); flex-shrink: 0; user-select: none;
  }
  .titlebar-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .win-icon {
    width: 24px; height: 24px; border-radius: var(--radius-xs);
    background: color-mix(in srgb, var(--color-accent) 14%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 28%, transparent);
    display: flex; align-items: center; justify-content: center; flex-shrink: 0;
  }
  .win-title { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .win-btn {
    width: 28px; height: 28px; display: flex; align-items: center; justify-content: center;
    background: transparent; border: none; border-radius: var(--radius-xs); color: var(--color-subtext); cursor: pointer;
  }
  .win-btn:hover { background: var(--color-surface-hover, rgba(255,255,255,0.06)); color: var(--color-text); }

  .progress { height: 2px; background: var(--color-border); flex-shrink: 0; }
  .progress-fill { height: 100%; background: var(--color-accent); transition: width 0.2s ease; }
  .steps {
    display: flex; gap: 6px; margin: 0; padding: 12px 20px 0; list-style: none;
    font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .steps li { display: inline-flex; align-items: center; flex: 1; justify-content: center; }
  .dot {
    width: 22px; height: 22px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;
    border: 1px solid var(--color-border); background: transparent; color: var(--color-subtext);
    font-size: 10px; flex-shrink: 0; cursor: pointer; padding: 0;
  }
  .dot:disabled { cursor: default; }
  .steps li.active .dot { border-color: var(--color-accent); color: var(--color-accent); font-weight: 700; }
  .steps li.done .dot { background: var(--color-accent); border-color: var(--color-accent); color: var(--color-on-accent, #000); }
  .step-label { padding: 8px 20px 0; font-size: var(--fs-xs); color: var(--color-subtext); text-align: center; display: flex; flex-direction: column; gap: 2px; }
  .step-label strong { color: var(--color-text); font-weight: 600; }
  .reco {
    font-style: normal; font-size: 10px; font-weight: 600; margin-left: 6px; padding: 1px 6px; border-radius: 999px;
    color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 14%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 30%, transparent); vertical-align: middle;
  }

  .body { padding: 16px 20px 20px; display: flex; flex-direction: column; gap: 14px; overflow-y: auto; min-height: 220px; }
  .lead { margin: 0; font-size: var(--fs-md, 14px); font-weight: 600; color: var(--color-text); }
  .sub  { margin: 0; font-size: var(--fs-sm); color: var(--color-subtext); line-height: 1.5; }

  .state { display: flex; gap: 10px; align-items: flex-start; font-size: var(--fs-sm); line-height: 1.5; }
  .state div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .state--ok  { color: var(--color-success, #4ade80); }
  .state--err { color: var(--color-danger); }
  .state span { color: var(--color-subtext); word-break: break-word; }

  .group { display: flex; flex-direction: column; gap: 6px; }
  .group-title { font-size: var(--fs-xs); text-transform: uppercase; letter-spacing: 0.06em; color: var(--color-subtext); }
  .cand {
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    padding: 8px 10px; border: 1px solid var(--color-border); border-radius: var(--radius-sm, 6px); background: var(--color-surface);
  }
  .cand-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .path { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text);
          overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ver  { font-size: var(--fs-xs); color: var(--color-subtext); }

  .choices { display: flex; flex-direction: column; gap: 8px; }
  .choice {
    display: flex; gap: 12px; align-items: flex-start; text-align: left;
    padding: 12px 14px; border: 1px solid var(--color-border); border-radius: var(--radius-sm, 6px);
    background: var(--color-surface); color: var(--color-text); cursor: pointer;
  }
  .choice:hover { border-color: var(--color-accent); }
  .choice--main, .choice--sel { border-color: color-mix(in srgb, var(--color-accent) 55%, var(--color-border)); }
  .choice--sel { background: color-mix(in srgb, var(--color-accent) 8%, var(--color-surface)); }
  .choice input[type="radio"] { margin-top: 3px; accent-color: var(--color-accent); }
  .choice span { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .choice strong { font-size: var(--fs-sm); font-weight: 600; }
  .choice small  { font-size: var(--fs-xs); color: var(--color-subtext); line-height: 1.5; }

  .bar { height: 8px; border-radius: 4px; background: var(--color-surface); border: 1px solid var(--color-border); overflow: hidden; }
  .bar-fill { height: 100%; background: var(--color-accent); transition: width 0.12s linear; }
  .bar-fill--indet { width: 35%; animation: onb-slide 1.1s ease-in-out infinite; }
  @keyframes onb-slide { from { margin-left: -35%; } to { margin-left: 100%; } }
  .meta { display: flex; justify-content: space-between; font-size: var(--fs-xs); color: var(--color-subtext); }

  .actions { display: flex; justify-content: flex-end; gap: 8px; }
  .footer {
    display: flex; align-items: center; gap: 8px; padding: 12px 20px;
    border-top: 1px solid var(--color-border); background: var(--color-surface); flex-shrink: 0;
  }
  .spacer { flex: 1; }

  .note { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); line-height: 1.5; }

  .features { display: flex; flex-direction: column; gap: 8px; }
  .feature {
    display: flex; gap: 12px; align-items: flex-start; padding: 10px 14px;
    border: 1px solid var(--color-border); border-radius: var(--radius-sm, 6px); background: var(--color-surface);
    color: var(--color-accent);
  }
  .feature span { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .feature strong { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .feature small { font-size: var(--fs-xs); color: var(--color-subtext); line-height: 1.5; }

  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  .col { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
  .langs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .lang {
    display: flex; align-items: center; gap: 6px; padding: 4px 6px 4px 8px;
    border: 1px solid var(--color-border); border-radius: var(--radius-sm, 6px); background: var(--color-surface);
    font-size: var(--fs-sm);
  }
  .rank {
    width: 18px; height: 18px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;
    background: color-mix(in srgb, var(--color-accent) 16%, transparent); color: var(--color-accent);
    font-size: 10px; font-weight: 700; flex-shrink: 0;
  }
  .lang-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }
  .mini {
    width: 22px; height: 22px; display: inline-flex; align-items: center; justify-content: center;
    background: transparent; border: none; border-radius: var(--radius-xs); color: var(--color-subtext); cursor: pointer;
  }
  .mini:hover:not(:disabled) { background: var(--color-surface-hover, rgba(255,255,255,0.06)); color: var(--color-text); }
  .mini:disabled { opacity: 0.3; cursor: default; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip {
    display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px;
    border: 1px dashed var(--color-border); border-radius: 999px; background: transparent;
    font-size: var(--fs-xs); color: var(--color-subtext); cursor: pointer;
  }
  .chip:hover { border-color: var(--color-accent); color: var(--color-text); }

  .seg { display: inline-flex; align-self: flex-start; border: 1px solid var(--color-border); border-radius: var(--radius-sm, 6px); overflow: hidden; }
  .seg button {
    display: inline-flex; align-items: center; gap: 6px; padding: 6px 14px; border: none; background: transparent;
    color: var(--color-subtext); font-size: var(--fs-sm); cursor: pointer;
  }
  .seg button.on { background: color-mix(in srgb, var(--color-accent) 16%, var(--color-surface)); color: var(--color-text); font-weight: 600; }
  .swatches { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 8px; }
  .swatch {
    display: flex; flex-direction: column; gap: 6px; align-items: stretch; padding: 6px;
    border: 1px solid var(--color-border); border-radius: var(--radius-sm, 6px); background: var(--color-surface); cursor: pointer;
  }
  .swatch:hover { border-color: var(--color-accent); }
  .swatch.on { border-color: var(--color-accent); box-shadow: 0 0 0 1px var(--color-accent); }
  .sw-chip { height: 36px; border-radius: var(--radius-xs); border: 1px solid rgba(128,128,128,0.35); display: flex; align-items: center; justify-content: center; }
  .sw-dot { width: 16px; height: 16px; border-radius: 50%; }
  .sw-label { font-size: var(--fs-xs); color: var(--color-text); text-align: center; }

  .recap { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; border: 1px solid var(--color-border); border-radius: var(--radius-sm, 6px); overflow: hidden; }
  .recap-row { display: flex; align-items: center; gap: 10px; padding: 8px 12px; background: var(--color-surface); font-size: var(--fs-sm); }
  .recap-row + .recap-row { border-top: 1px solid var(--color-border); }
  .recap-row--ok { color: var(--color-success, #4ade80); }
  .recap-row--default { color: var(--color-subtext); }
  .recap-row--warn { color: var(--color-danger); }
  .recap-label { width: 110px; flex-shrink: 0; color: var(--color-text); font-weight: 600; }
  .recap-value { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-subtext); }

  .tips { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .tips li { display: flex; gap: 10px; align-items: baseline; font-size: var(--fs-xs); color: var(--color-subtext); line-height: 1.5; }
  .more { border: 1px solid var(--color-border); border-radius: var(--radius-sm, 6px); background: var(--color-surface); padding: 8px 12px; }
  .more summary { cursor: pointer; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .more-title { margin-top: 12px; }
  .more-list { list-style: none; margin: 6px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .more-list li { display: grid; grid-template-columns: 120px 1fr; column-gap: 10px; font-size: var(--fs-xs); line-height: 1.5; }
  .more-list strong { color: var(--color-text); font-weight: 600; }
  .more-list .where { color: var(--color-accent); font-family: var(--font-mono), monospace; }
  .more-list small { grid-column: 2; color: var(--color-subtext); }
  kbd {
    flex-shrink: 0; min-width: 92px; text-align: center; padding: 1px 6px; border: 1px solid var(--color-border);
    border-radius: var(--radius-xs); background: var(--color-surface); color: var(--color-text);
    font-family: var(--font-mono), monospace; font-size: 11px;
  }
</style>

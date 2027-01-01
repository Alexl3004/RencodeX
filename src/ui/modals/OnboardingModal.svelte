<script lang="ts">
  import { Button, ChoiceCards, Modal, Segmented, Select, type ChoiceCard } from "#components/base";
  import { onboarding as o, MODE_OPTIONS } from "#lib/stores/app/onboarding.svelte";
  import {
    MAIN_PRESET_IDS, ONBOARDING_LANGS, OTHER_SETTINGS, isRecommendedPreset, langsNote, presetTagline,
    type LangMode, type VideoKind,
  } from "#lib/stores/app/onboardingModel";
  import { ffmpegSetup as ff } from "#lib/stores/app/ffmpegSetup.svelte";
  import { TEMPLATE_PRESETS } from "#lib/stores/app/namingMenuModel";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
  import { DARK_COMBOS, theme } from "#lib/stores/appearance/theme.svelte";
  import { nameExample } from "#lib/renaming/nameExample.svelte";
  import { langName } from "#lib/stores/naming";
  import type { EncodePreset } from "#lib/stores/types";
  import { Check, ChevronRight, CircleCheck, Download, Folder, Gpu, Info, LoaderCircle, Plus, RotateCcw, ShieldCheck, TriangleAlert, X } from "@lucide/svelte";

  const d = $derived(ff.detection);
  const ready = $derived(!!d?.ready);
  const running = $derived(["prepare", "download", "verify", "extract", "applying", "checking"].includes(ff.phase));
  const cancellable = $derived(ff.phase === "prepare" || ff.phase === "download");
  const id = $derived(o.step);
  const at = $derived(o.steps.findIndex((s) => s.id === id));
  const gpu = $derived(o.gpu);

  // La carte est testée dès que FFmpeg est prêt, et de nouveau si l'on en change.
  $effect(() => {
    if (o.visible && ready && !running) { void ff.appliedSeq; o.ensureGpuTest(); }
  });

  // Chaque étape s'ouvre en haut, et le focus rejoint sa question : le bouton cliqué a pu disparaître.
  let body = $state<HTMLElement | null>(null);
  let shown: string | null = null;
  $effect(() => {
    const el = body;
    if (!el) { shown = null; return; }
    if (shown !== null && shown !== id) {
      el.scrollTop = 0;
      focusTitle();
    }
    shown = id;
  });
  function focusTitle() { body?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true }); }
  // Pendant l'installation, « Installer » puis « Annuler » disparaissent : le focus ne doit pas quitter la fenêtre.
  $effect(() => {
    void ff.phase; void ready;
    if (body && document.activeElement === document.body) focusTitle();
  });

  const TIPS: { keys: string; text: string }[] = [
    { keys: "Glisser-déposer", text: "Déposez des fichiers ou des dossiers entiers dans la file d'attente." },
    { keys: "Ctrl+O",          text: "Ajouter des fichiers ; Ctrl+2 / 3 / 4 ouvrent Encodage, Nommage, Statistiques." },
    { keys: "Clic droit",      text: "Sur un fichier : préréglage propre, renommage (F2), infos, aperçu FFmpeg." },
    { keys: "Ctrl+P",          text: "Passer au préréglage suivant. Tous les raccourcis se modifient dans Paramètres." },
  ];

  const version = (v: string | null | undefined) => (v ? ` ${v.replace(/^n(?=\d)/, "")}` : "");
  const mb = (n: number) => (n / (1024 * 1024)).toFixed(n >= 100 * 1024 * 1024 ? 0 : 1).replace(".", ",");
  const phaseTitle = $derived(
    ff.phase === "applying" ? "Enregistrement…" : ff.phase === "checking" ? "Recherche de FFmpeg…" : "Installation de l'outil d'encodage…",
  );
  const phaseDetail = $derived(
    ff.phase === "verify" ? "Vérification du fichier téléchargé." : ff.phase === "extract" ? "Copie des fichiers." : "Téléchargement, puis vérification du fichier.",
  );
  const pcTitle = $derived(!ready || gpu.status === "testing" ? "Bienvenue dans RenCodeX" : gpu.status === "warn" ? "Une chose à vérifier" : "Votre PC est prêt");
  const pcLead = $derived(
    !ready || gpu.status === "testing" ? "Allégez vos vidéos en gardant une belle image. Préparons d'abord votre PC, une fois pour toutes."
    : gpu.status === "warn" ? "Vous pouvez continuer et y revenir plus tard."
    : "RenCodeX a trouvé tout ce qu'il lui faut.",
  );

  // ── Vos vidéos ──
  interface KindCard extends ChoiceCard { id: VideoKind; from: string; to: string }
  const templatesOf = (t: string) => TEMPLATE_PRESETS.find((p) => p.id === t)!.templates;
  const kindCards = $derived.by<KindCard[]>(() => {
    const film = nameExample.fiction("anime", templatesOf("full"));
    const cards: KindCard[] = [
      { id: "library", label: "Films, séries, animés", description: "Nom complété par la langue, la résolution et les codecs. Format MKV.",
        checked: o.kind === "library", from: film.source, to: `${film.name}.mkv` },
      { id: "personal", label: "Vidéos personnelles", description: "Garde le nom et toutes les pistes. Format MP4, lu par la plupart des appareils récents.",
        checked: o.kind === "personal", from: "IMG_4821.mov", to: "IMG_4821.mp4" },
    ];
    if (o.offersCurrent) {
      const now = nameExample.fiction("anime", prefs.namingTemplates);
      cards.unshift({
        id: "current", label: "Garder mes réglages actuels", description: `Par exemple : ${now.name}.${prefs.container}`,
        checked: o.kind === "current", wide: true, from: "", to: "",
      });
    }
    return cards;
  });

  // ── Qualité ──
  const presets = $derived(prefs.allEncodePresets());
  const presetCard = (p: EncodePreset): ChoiceCard => ({
    id: p.id, label: p.label, checked: o.presetId === p.id, note: isRecommendedPreset(p.id) ? "Recommandé" : undefined,
    description: presetTagline(p.id, p.description ?? (p.videoMode === "copy" ? "Vidéo copiée sans réencodage" : "Réglage personnalisé")),
  });
  const mainPresets = $derived(MAIN_PRESET_IDS.flatMap((x) => presets.filter((p) => p.id === x)).map(presetCard));
  const otherPresets = $derived(presets.filter((p) => !MAIN_PRESET_IDS.includes(p.id)).map(presetCard));

  // ── Langues ──
  const langCards = $derived<(ChoiceCard & { id: LangMode })[]>([
    { id: "mine", label: "Seulement les miennes", description: "Les autres langues sont retirées du nouveau fichier.", checked: o.langMode === "mine" },
    { id: "all", label: "Tout garder", description: "Aucune piste n'est retirée. Fichiers un peu plus gros.", checked: o.langMode === "all" },
  ]);
  const toAdd = (list: readonly string[]) => ONBOARDING_LANGS.filter((c) => !list.includes(c)).map((c) => ({ value: c as string, label: langName(c) }));
</script>

{#snippet head(title: string, lead: string)}
  <div class="q">
    <h2 tabindex="-1">{title}</h2>
    <p>{lead}</p>
  </div>
{/snippet}

{#snippet langList(title: string, list: readonly string[], toggle: (c: string) => void)}
  <div class="box langs">
    <h3>{title}</h3>
    {#if list.length > 0}
      <ul>
        {#each list as code (code)}
          <li>{langName(code)}
            <Button variant="ghost" size="sm" class="mini" aria-label={`Retirer ${langName(code)}`} title="Retirer" onclick={() => toggle(code)}><X class="ico-sm" aria-hidden="true" /></Button></li>
        {/each}
      </ul>
    {/if}
    <div class="add"><Plus class="ico-sm" aria-hidden="true" /><Select size="sm" class="lang-add" options={toAdd(list)} value={""} placeholder="Ajouter une langue" aria-label={`Ajouter une langue : ${title}`} onchange={(c) => toggle(c)} /></div>
  </div>
{/snippet}

{#if o.visible}
  <Modal title="Pour bien commencer" subtitle={`Étape ${at + 1} sur ${o.steps.length}, modifiable à tout moment`} width={1000} height={620} lead flush dim busy={running} closeOnBackdrop={false} initialFocus="h2" onclose={() => o.skip()}>
    <div class="panes">
    <ol class="steps" aria-label="Étapes">
      {#each o.steps as s, i (s.id)}
        {@const done = s.reached && i < at}
        <li>
          <Button variant="bare" class={["step", i === at && "step--on", done && "step--done"].filter(Boolean).join(" ")} disabled={!s.reached || running}
                  aria-current={i === at ? "step" : undefined} onclick={() => o.goTo(s.id)}>
            <span class="dot" aria-hidden="true">{#if done}<Check class="ico-sm" />{:else}{i + 1}{/if}</span>{s.label}{#if done}<span class="sr-only"> (fait)</span>{/if}
          </Button>
        </li>
      {/each}
    </ol>

    <div class="body" bind:this={body}>
      {#if id === "pc"}
        {@render head(pcTitle, pcLead)}
        <div class="box" aria-live="polite">
          <div class="line">
            {#if running}
              <Download class="ico" aria-hidden="true" />
              <div><strong>{phaseTitle}</strong><small>{phaseDetail}</small></div>
              {#if cancellable}<Button variant="secondary" onclick={() => ff.cancelDownload()}>Annuler</Button>{/if}
            {:else if ready}
              <CircleCheck class="ico ok" aria-hidden="true" />
              <div><strong>Outil d'encodage prêt</strong><small class="cut" title={d?.configuredPath}>FFmpeg{version(d?.version)} · {d?.configuredPath}</small></div>
              <Button variant="ghost" size="sm" title="Choisir un autre ffmpeg.exe" onclick={() => ff.browse()}>Changer…</Button>
            {:else if ff.phase === "error" && ff.error}
              <TriangleAlert class="ico bad" aria-hidden="true" />
              <div><strong>L'installation n'a pas fonctionné</strong><small>{ff.error}</small></div>
              <Button variant="primary" onclick={() => ff.download()}>Réessayer</Button>
            {:else}
              <Download class="ico" aria-hidden="true" />
              <div><strong>Outil d'encodage</strong><small>FFmpeg, gratuit. Environ 200 Mo, vérifié automatiquement.</small></div>
              <Button variant={d?.candidates.length ? "secondary" : "primary"} onclick={() => ff.download()}>Installer</Button>
            {/if}
          </div>
          {#if ff.phase === "download"}
            <div class="load">
              <div class="bar" role="progressbar" aria-label="Téléchargement de FFmpeg" aria-valuemin="0" aria-valuemax="100"
                   aria-valuenow={ff.percent === null ? undefined : Math.round(ff.percent)}>
                <div class="fill" class:fill--indet={ff.percent === null} style:width={ff.percent === null ? null : `${ff.percent}%`}></div>
              </div>
              <small>{mb(ff.downloaded)}{ff.total ? ` / ${mb(ff.total)}` : ""} Mo{ff.percent !== null ? ` · ${Math.round(ff.percent)} %` : ""}</small>
            </div>
          {/if}
          {#if !ready && !running}
            {#each d?.candidates ?? [] as c (c.path)}
              <div class="line">
                <Folder class="ico" aria-hidden="true" />
                <div><strong>Déjà présent sur ce PC</strong><small class="cut" title={c.path}>FFmpeg{version(c.version)} · {c.path}</small></div>
                <Button variant="primary" onclick={() => ff.apply(c.path)}>Utiliser</Button>
              </div>
            {/each}
          {/if}
          <div class="line">
            {#if gpu.status === "testing"}<LoaderCircle class="ico animate-spin" aria-hidden="true" />
            {:else if gpu.status === "ok"}<CircleCheck class="ico ok" aria-hidden="true" />
            {:else if gpu.status === "warn"}<TriangleAlert class="ico warn" aria-hidden="true" />
            {:else}<Gpu class="ico" aria-hidden="true" />{/if}
            <div><strong>{gpu.title}</strong><small>{gpu.detail}</small></div>
            {#if gpu.status === "warn"}<Button variant="secondary" size="sm" disabled={encoder.encoding} onclick={() => o.testGpu()}>Retester</Button>{/if}
          </div>
          {#if gpu.blocked}
            <div class="help">
              <p><strong>Si vous avez une carte NVIDIA :</strong> mettez son pilote à jour, puis cliquez sur « Retester ».</p>
              <p><strong>Sinon :</strong> RenCodeX ne pourra pas alléger vos vidéos. Il peut encore les renommer, changer leur format et retirer des pistes, sans réencoder.</p>
            </div>
          {/if}
        </div>
        {#if !ready && !running}
          <details>
            <summary><ChevronRight class="ico-sm chev" aria-hidden="true" />{d?.candidates.length ? "Utiliser un autre FFmpeg" : "FFmpeg est déjà sur ce PC"}<small>indiquer où se trouve ffmpeg.exe</small></summary>
            <Button variant="secondary" onclick={() => ff.browse()}>Choisir ffmpeg.exe…</Button>
          </details>
        {/if}
        <p class="tip tip--end"><ShieldCheck class="ico-sm" aria-hidden="true" />Vos fichiers d'origine ne sont jamais modifiés ni supprimés, sauf si vous le demandez plus tard.</p>

      {:else if id === "videos"}
        {@render head("Que voulez-vous alléger ?", "Ce choix règle le nom et le format de vos fichiers.")}
        <ChoiceCards label="Que voulez-vous alléger ?" columns={2} cards={kindCards} onpick={(k) => (o.kind = k)}>
          {#snippet extra(c)}<span class="from" title={c.from}>{c.from}</span><strong class="to">{c.to}</strong>{/snippet}
        </ChoiceCards>
        <div class="part">
          <h3>Où ranger les vidéos terminées ?</h3>
          <div class="box"><div class="line">
            <Folder class="ico" aria-hidden="true" />
            <div><strong class="cut">{o.outputTitle}</strong><small class="cut" title={o.outputDir}>{o.outputDir}</small></div>
            {#if !o.inDownloads}<Button variant="ghost" size="sm" onclick={() => o.keepDownloads()}>Revenir à Téléchargements</Button>{/if}
            <Button variant="secondary" size="sm" onclick={() => o.chooseOutputDir()}>{o.inDownloads ? "Choisir un dossier…" : "Changer…"}</Button>
          </div></div>
          {#if o.dirError}<p class="tip bad" role="alert"><TriangleAlert class="ico-sm" aria-hidden="true" />{o.dirError}</p>{/if}
        </div>

      {:else if id === "preset"}
        {@render head("Quel équilibre entre vitesse et qualité ?", "Vous pourrez en changer à tout moment, pour tous vos fichiers ou un seul.")}
        <ChoiceCards label="Préréglage par défaut" columns={1} cards={mainPresets} onpick={(p) => (o.presetId = p)} />
        {#if otherPresets.length > 0}
          <details open={otherPresets.some((p) => p.checked)}>
            <summary><ChevronRight class="ico-sm chev" aria-hidden="true" />Autres préréglages<small>copie sans réencodage, préréglages créés</small></summary>
            <ChoiceCards label="Autres préréglages" columns={1} cards={otherPresets} onpick={(p) => (o.presetId = p)} />
          </details>
        {/if}

      {:else if id === "languages"}
        {@render head("Quelles langues garder ?", "Pour les voix et les sous-titres du nouveau fichier. L'original garde tout.")}
        <ChoiceCards label="Quelles langues garder ?" columns={2} cards={langCards} onpick={(m) => (o.langMode = m)} />
        {#if o.langMode === "mine"}
          <div class="cols">
            {@render langList("Voix", o.audioLangs, o.toggleAudio)}
            {@render langList("Sous-titres", o.subLangs, o.toggleSub)}
          </div>
          <div class="foot">
            <p class="tip"><Info class="ico-sm" aria-hidden="true" />{langsNote(o.audioLangs, o.subLangs, prefs.keepUnmatchedSubs)}</p>
            <Button variant="ghost" size="sm" onclick={() => o.resetLangs()}><RotateCcw class="ico-sm" aria-hidden="true" />Valeurs proposées</Button>
          </div>
        {/if}
        {#if encoder.autoTracksEnabled && encoder.autoTrackRules.some((r) => r.enabled)}
          <p class="tip"><Info class="ico-sm" aria-hidden="true" />Vos exceptions par type de contenu (éditeur de préréglages) passent avant ce choix.</p>
        {/if}

      {:else if id === "appearance"}
        {@render head("Quelle apparence préférez-vous ?", "C'est une question de goût. Cliquez pour voir le résultat.")}
        <div class="mode"><Segmented label="Mode d'affichage" options={MODE_OPTIONS} value={theme.mode} onchange={(m) => theme.setMode(m)} /></div>
        <div class="swatches" role="group" aria-label="Couleurs">
          {#each DARK_COMBOS as c (c.id)}
            <Button variant="ghost" aria-pressed={o.comboId === c.id} class={o.comboId === c.id ? "swatch on" : "swatch"} onclick={() => o.pickCombo(c)}>
              <span class="chip" style:background={c.bg}><span style:background={c.accent}></span></span>
              <span class="cut">{c.label}</span>
            </Button>
          {/each}
        </div>

      {:else}
        {@render head(
          ready ? "C'est prêt" : "Il manque l'outil d'encodage",
          ready ? "Ajoutez vos vidéos : vous verrez le résultat prévu avant de lancer quoi que ce soit." : "Vos choix seront gardés. Sans FFmpeg, RenCodeX ne peut ni lire ni alléger vos vidéos.",
        )}
        <dl class="box recap">
          {#each o.summary() as r (r.label)}
            <div><dt>{r.label}</dt><dd title={r.value}>{r.value}</dd>
              <dd class="act"><Button variant="ghost" size="sm" aria-label={`Modifier : ${r.label}`} onclick={() => o.goTo(r.step)}>Modifier</Button></dd></div>
          {/each}
        </dl>
        <details>
          <summary><ChevronRight class="ico-sm chev" aria-hidden="true" />Ce que vous pourrez régler ensuite<small>raccourcis, nommage, notifications…</small></summary>
          <ul class="keys">
            {#each TIPS as t (t.keys)}<li><kbd>{t.keys}</kbd><span>{t.text}</span></li>{/each}
          </ul>
          {#each OTHER_SETTINGS as g (g.title)}
            <h3>{g.title}</h3>
            <ul class="more">
              {#each g.items as it (it.key)}<li><strong>{it.label}</strong><span>{it.where}</span><small>{it.desc}</small></li>{/each}
            </ul>
          {/each}
          <p class="tip">Cet assistant se rouvre depuis Aide › Assistant de configuration.</p>
        </details>
      {/if}
    </div>
    </div>

    {#snippet footer()}
      {#if id === "done"}
        {#if ready}<Button variant="ghost" onclick={() => o.startTour()} title="Enregistre vos choix, puis présente l'application">Visite guidée</Button>{/if}
      {:else}
        <Button variant="ghost" disabled={running} onclick={() => o.skip()} title={o.keepsChoices ? "Garde les choix déjà faits. Vous pourrez rouvrir l'assistant depuis Aide › Assistant de configuration." : "Vous pourrez le rouvrir depuis Aide › Assistant de configuration."}>
          {o.reopened ? "Fermer sans rien changer" : o.keepsChoices ? "Terminer maintenant" : "Passer l'assistant"}
        </Button>
      {/if}
      <div class="gap"></div>
      {#if id !== "pc"}<Button variant="secondary" disabled={running} onclick={() => o.back()}>Retour</Button>{/if}
      {#if id !== "done"}
        <Button variant={id === "pc" && !ready ? "secondary" : "primary"} disabled={running} onclick={() => o.next()}>
          {id !== "pc" || running ? "Suivant" : !ready ? "Continuer sans FFmpeg" : gpu.blocked ? "Continuer quand même" : "Suivant"}
        </Button>
      {:else}
        {@const canAdd = ready && !encoder.encoding}
        <Button variant={ready && !canAdd ? "primary" : "secondary"} onclick={() => o.finish()}>Terminer</Button>
        {#if canAdd}<Button variant="primary" onclick={() => o.addVideos()}><Plus class="ico" aria-hidden="true" />Ajouter mes vidéos</Button>
        {:else if !ready}<Button variant="primary" onclick={() => o.installFfmpeg()}><Download class="ico" aria-hidden="true" />Installer FFmpeg</Button>{/if}
      {/if}
    {/snippet}
  </Modal>
{/if}

<style>
  h2, h3, p, ul, ol, dl, dd { margin: 0; padding: 0; }
  ul, ol { list-style: none; }
  h3 { font-size: var(--fs-body); font-weight: 600; color: var(--color-text); }
  strong { font-weight: 600; color: var(--color-text); }
  small { font-size: var(--fs-xs); color: var(--color-subtext); }
  .cut { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  .panes { flex: 1; min-height: 0; display: grid; grid-template-columns: 14rem minmax(0, 1fr); }
  /* Étapes : numéro, coche une fois passée ; une étape déjà vue se rouvre d'un clic. */
  .steps { display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-5) var(--sp-4); overflow-y: auto; background: var(--color-layer-2); border-right: 1px solid var(--color-border); }
  .steps :global(.btn-bare.step) { display: flex; align-items: center; gap: var(--sp-4); width: 100%; min-height: var(--ctl-h-lg); padding: 0 var(--sp-4); text-align: left; font-size: var(--fs-sm); border-radius: var(--r-ctl); color: var(--color-subtext); }
  .steps :global(.btn-bare.step:disabled) { opacity: 1; }
  .steps :global(.btn-bare.step:hover:not(:disabled)) { background: var(--hover-veil); }
  .steps :global(.btn-bare.step:focus-visible) { box-shadow: var(--sh-focus-ring); }
  .steps :global(.btn-bare.step--done) { color: var(--color-text); }
  .steps :global(.btn-bare.step--on), .steps :global(.btn-bare.step--on:hover:not(:disabled)) { background: var(--row-selected); font-weight: 600; color: var(--color-text); }
  .dot { flex: none; display: grid; place-items: center; width: 24px; height: 24px; border: 1px solid var(--color-control-stroke); border-radius: var(--radius-full); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
  :global(.step--done) .dot { border-color: var(--color-success); color: var(--color-success); }
  :global(.step--on) .dot { border-color: var(--color-accent-fill); background: var(--color-accent-fill); color: var(--color-on-accent); }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

  .body { min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: var(--sp-6); padding: var(--sp-7); overflow-y: auto; }
  .body > :global(*) { flex-shrink: 0; }
  .q h2 { font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.3; color: var(--color-text); outline: none; }
  .q p { margin-top: var(--sp-2); font-size: var(--fs-sm); line-height: 1.5; color: var(--color-subtext); }
  .part { display: flex; flex-direction: column; gap: var(--sp-4); }

  .box { border: 1px solid var(--color-border); border-radius: var(--r-card); background: var(--color-layer-2); }
  .line { display: flex; align-items: center; gap: var(--sp-5); min-height: 56px; padding: var(--sp-4) var(--sp-6); }
  .line:not(:first-child), .help { border-top: 1px solid var(--color-border); }
  .line > :global(svg) { flex: none; width: 20px; height: 20px; color: var(--color-subtext); }
  .line > :global(svg.ok) { color: var(--color-success); }
  .line > :global(svg.warn) { color: var(--color-warning); }
  .line > :global(svg.bad), .tip.bad { color: var(--color-danger); }
  .line > div { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .line small { line-height: 1.5; overflow-wrap: anywhere; }
  .line > :global(.btn) { flex: none; }
  .help { padding: var(--sp-4) var(--sp-6) var(--sp-5) calc(var(--sp-7) * 2); font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }

  .load { padding: 0 var(--sp-6) var(--sp-5) calc(var(--sp-7) * 2); }
  .bar { height: 4px; margin-bottom: var(--sp-2); border-radius: var(--radius-full); background: var(--pressed-veil); overflow: hidden; }
  .fill { height: 100%; border-radius: inherit; background: var(--color-accent-fill); box-shadow: var(--sh-fill-edge); transition: width calc(0.12s * var(--motion-scale, 1)) linear; }
  .fill--indet { width: 35%; animation: onb-slide 1.1s ease-in-out infinite; }
  /* translateX (composité) : % relatifs à la barre (35 % de la piste) → 100 / 35 ≈ 286 % pour sortir à droite. */
  @keyframes onb-slide { from { transform: translateX(-100%); } to { transform: translateX(286%); } }

  .tip { display: flex; align-items: flex-start; gap: var(--sp-4); font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .tip :global(svg) { flex: none; margin-top: var(--sp-1); }
  .tip--end { margin-top: auto; }

  .from { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .to { display: block; }

  summary { display: flex; align-items: center; gap: var(--sp-3); min-height: var(--ctl-h-md); list-style: none; color: var(--color-text); }
  summary:focus-visible { outline: none; border-radius: var(--r-ctl); box-shadow: var(--sh-focus-ring); }
  summary :global(.chev) { color: var(--color-subtext); transition: transform calc(0.12s * var(--motion-scale, 1)) var(--ease); }
  details[open] > summary :global(.chev) { transform: rotate(90deg); }
  details h3 { margin-top: var(--sp-6); }
  details .tip { margin-top: var(--sp-6); }

  .cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-5); }
  .langs { display: flex; flex-wrap: wrap; align-items: center; align-content: start; gap: var(--sp-3); padding: var(--sp-5); }
  .langs h3 { flex: 0 0 100%; margin-bottom: var(--sp-2); }
  .langs ul { display: contents; }
  .langs li { display: flex; align-items: center; gap: var(--sp-2); padding-left: var(--sp-4); border: 1px solid var(--color-border2); border-radius: var(--r-ctl); color: var(--color-text); }
  .langs :global(.btn.mini) { width: var(--ctl-h-sm); padding: 0; color: var(--color-subtext); }
  .add { position: relative; }
  .add > :global(svg) { position: absolute; left: var(--sp-4); top: 50%; translate: 0 -50%; pointer-events: none; color: var(--color-subtext); }
  .add :global(.select.lang-add) { padding-left: var(--sp-7); }
  .add :global(.select.lang-add:not(:hover, .select--open)) { background-color: transparent; }
  .add :global(.select.lang-add .select-value) { font-size: var(--fs-xs); line-height: 1.5; font-weight: 500; color: var(--color-text); }
  .foot { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--sp-6); }
  .foot > :global(.btn) { flex: none; }

  .mode { align-self: flex-start; border-radius: var(--radius-md); background: var(--color-layer-2); }
  .swatches { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: var(--sp-4); }
  .swatches :global(.btn.swatch) { flex-direction: column; align-items: stretch; gap: var(--sp-3); height: auto; min-height: 0; min-width: 0; padding: var(--sp-3); font-size: var(--fs-xs); font-weight: 400; border: 1px solid var(--color-border); background-color: var(--color-layer-2); }
  .swatches :global(.btn.swatch.on) { border-color: var(--color-accent); box-shadow: var(--sh-row-ring); }
  .swatches :global(.btn.swatch:focus-visible) { box-shadow: var(--sh-focus-ring); }
  .chip { display: block; height: 56px; padding: var(--sp-5); border: 1px solid var(--color-border2); border-radius: var(--r-ctl); }
  .chip span { display: block; width: 60%; height: 6px; border-radius: var(--radius-full); }

  .recap > div { display: grid; grid-template-columns: 104px minmax(0, 1fr) auto; align-items: center; gap: var(--sp-5); min-height: 40px; padding: var(--sp-2) var(--sp-4) var(--sp-2) var(--sp-6); }
  .recap > div + div { border-top: 1px solid var(--color-border); }
  .recap dt { color: var(--color-subtext); }
  .recap dd:not(.act) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }

  .keys, .more { display: flex; flex-direction: column; gap: var(--sp-3); margin-top: var(--sp-3); }
  .keys li { display: grid; grid-template-columns: 128px 1fr; align-items: baseline; gap: var(--sp-5); font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .more li { display: grid; grid-template-columns: 128px 1fr; column-gap: var(--sp-5); font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .more small { grid-column: 2; }
  kbd {
    text-align: center; padding: 0 var(--sp-3); border: 1px solid var(--color-border);
    border-radius: var(--r-ctl); background: var(--color-layer-2); color: var(--color-text); font-size: var(--fs-xs); font-weight: 500;
  }

  .gap { flex: 1; }
</style>

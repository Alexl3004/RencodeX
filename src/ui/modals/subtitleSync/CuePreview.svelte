<!--
  CuePreview — aperçu statique (image de la vidéo + sous-titre en surimpression) et contrôles de position.
  Aucune lecture vidéo : l'image vient de `generate_thumbnail` (à la seconde). La surimpression montre la piste CALÉE
  (celle qui sera enregistrée) selon les réglages d'affichage, qui ne touchent jamais au contenu du SRT.
-->
<script lang="ts">
  import { Button, Field } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import { ChevronLeft, ChevronRight } from "@lucide/svelte";
  import { activeCues } from "#lib/subtitles/subtitleModel";
  import { TIME_STEP_MS, type SyncStore } from "#lib/subtitles/syncStore.svelte";
  import { cueLines, formatTimestamp, parseTimeInput } from "#lib/subtitles/syncModel";

  let { sync }: { sync: SyncStore } = $props();

  let gotoText = $state("");
  let gotoInvalid = $state(false);
  let editing = $state(false);

  // Le champ suit la position tant qu'on ne le modifie pas.
  const shown = $derived(editing ? gotoText : formatTimestamp(sync.currentTimeMs).replace(",", "."));

  let lines = $derived(activeCues(sync.currentTrack, sync.currentTimeMs).flatMap((c) => cueLines(c.text)));

  function commitGoto() {
    editing = false;
    const ms = parseTimeInput(gotoText);
    gotoInvalid = ms === null;
    if (ms !== null) sync.setTimeMs(ms);
  }
</script>

<section class="prev" aria-label="Aperçu">
  <div class="frame" role="img" aria-label="Image de la vidéo à la position courante">
    {#if sync.thumb.state === "ready"}
      <img class="img" src={`data:image/jpeg;base64,${sync.thumb.src}`} alt="" />
    {:else if sync.thumb.state === "loading"}
      <p class="msg" role="status"><Loader size={14} stroke={2} color="var(--color-accent)" speed={0.8} /> Génération de l'aperçu…</p>
    {:else if sync.thumb.state === "error"}
      <div class="msg msg--warn" role="alert">
        <span>{sync.thumb.message}</span>
        <Button size="sm" variant="secondary" onclick={() => sync.retryThumbnail()}>Réessayer</Button>
      </div>
    {/if}

    {#if lines.length > 0}
      <div
        class="ovl"
        data-pos={sync.display.position}
        data-size={sync.display.size}
        data-color={sync.display.color}
        data-bg={sync.display.background}
        data-outline={sync.display.outline}
        aria-live="off"
      >
        {#each lines as line, i (i)}<span class="ovl-line">{line}</span>{/each}
      </div>
    {/if}
  </div>

  <div class="bar">
    <Button size="sm" variant="secondary" aria-label="Reculer d'une seconde" title="−1 s" onclick={() => sync.stepTime(-TIME_STEP_MS)}><ChevronLeft class="ico" /></Button>
    <Button size="sm" variant="secondary" aria-label="Avancer d'une seconde" title="+1 s" onclick={() => sync.stepTime(TIME_STEP_MS)}><ChevronRight class="ico" /></Button>
    <label class="goto">
      <span class="lbl">Aller à (HH:MM:SS.mmm)</span>
      <Field
        mono
        size="sm"
        class="w-32"
        invalid={gotoInvalid}
        value={shown}
        oninput={(e) => { editing = true; gotoText = e.currentTarget.value; }}
        onblur={commitGoto}
        onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); commitGoto(); } }}
      />
    </label>
    {#if gotoInvalid}<span class="err" role="alert">Instant illisible.</span>{/if}
    <span class="hint">L'image est prise à la seconde entière.</span>
  </div>
</section>

<style>
  .prev { display: flex; flex-direction: column; gap: var(--sp-2, 8px); }
  .frame { position: relative; height: 300px; display: flex; align-items: center; justify-content: center; overflow: hidden; border: 1px solid var(--color-border); border-radius: var(--r-ctl); background: var(--color-layer-2); }
  .img { max-width: 100%; max-height: 100%; object-fit: contain; }
  .msg { margin: 0; display: flex; align-items: center; gap: var(--sp-2, 8px); font-size: var(--fs-sm); color: var(--color-subtext); }
  .msg--warn { color: var(--color-warning); }
  .bar { display: flex; flex-wrap: wrap; align-items: end; gap: var(--sp-2, 8px); }
  .goto { display: flex; flex-direction: column; gap: 2px; }
  .lbl { font-size: var(--fs-xs); color: var(--color-subtext); }
  .err { font-size: var(--fs-xs); color: var(--color-danger); }
  .hint { margin-left: auto; font-size: var(--fs-xs); color: var(--color-subtext2); }

  /* Surimpression : réglages portés par des attributs `data-*` (aucun style en ligne). */
  .ovl { position: absolute; left: 0; right: 0; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 0 var(--sp-3, 12px); pointer-events: none; text-align: center; color: white; }
  .ovl[data-pos="bottom"] { bottom: var(--sp-3, 12px); }
  .ovl[data-pos="top"] { top: var(--sp-3, 12px); }
  .ovl[data-pos="middle"] { top: 50%; transform: translateY(-50%); }
  .ovl[data-size="sm"] { font-size: 14px; }
  .ovl[data-size="md"] { font-size: 18px; }
  .ovl[data-size="lg"] { font-size: 24px; }
  .ovl[data-size="xl"] { font-size: 32px; }
  .ovl[data-color="white"] { color: white; }
  .ovl[data-color="yellow"] { color: yellow; }
  .ovl[data-color="cyan"] { color: cyan; }
  .ovl[data-color="red"] { color: red; }
  .ovl-line { padding: 0 6px; border-radius: 2px; line-height: 1.25; }
  .ovl[data-bg="soft"] .ovl-line { background: rgb(0 0 0 / 0.6); }
  .ovl[data-bg="solid"] .ovl-line { background: black; }
  .ovl[data-outline="true"] .ovl-line { text-shadow: -1px -1px 0 black, 1px -1px 0 black, -1px 1px 0 black, 1px 1px 0 black; }
</style>

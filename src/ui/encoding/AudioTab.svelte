<script lang="ts">
  import { Button, Field, Note, Segmented, SettingGroup, SettingPage, SettingRow } from "$components/base";
  import { encoder } from "$lib/stores/encoder.svelte";
  import type {
    AudioCodec,
    AudioCodecRules,
    AudioPreset,
  } from "$lib/stores/types";
  import { Check, ChevronDown, Pencil, X } from "@lucide/svelte";

  let audioCodecRules = $derived(encoder.audioCodecRules);
  let audioBitrate = $derived(encoder.audioBitrate);
  let container = $derived(encoder.container);

  type Src = { id: string; label: string };

  const KNOWN_CODECS: Src[] = [
    { id: "aac", label: "AAC" },
    { id: "ac3", label: "AC3" },
    { id: "eac3", label: "E-AC3" },
    { id: "dts", label: "DTS" },
    { id: "truehd", label: "TrueHD" },
    { id: "flac", label: "FLAC" },
    { id: "mp3", label: "MP3" },
    { id: "opus", label: "OPUS" },
    { id: "vorbis", label: "Vorbis" },
    { id: "pcm_s16le", label: "PCM 16" },
    { id: "pcm_s24le", label: "PCM 24" },
  ];
  const DEFAULT_SRC: Src = { id: "__default__", label: "Autres codecs" };

  const TARGET_CODECS: { id: AudioCodec; label: string; mkvOnly: boolean }[] = [
    { id: "aac", label: "AAC", mkvOnly: false },
    { id: "ac3", label: "AC3", mkvOnly: false },
    { id: "opus", label: "OPUS", mkvOnly: true },
  ];

  const BITRATES: { id: number; label: string; hint: string }[] = [
    { id: 128, label: "128 kbps", hint: "Standard" },
    { id: 192, label: "192 kbps", hint: "Recommandé" },
    { id: 256, label: "256 kbps", hint: "Haute qualité" },
    { id: 320, label: "320 kbps", hint: "Maximum" },
  ];
  const ACTIONS = [
    { id: "copy", label: "Copier" },
    { id: "reencode", label: "Réencoder" },
  ] as const;

  /** Codecs cibles proposés : OPUS n'existe qu'en MKV. */
  let targetOptions = $derived(
    TARGET_CODECS.filter((t) => !(t.mkvOnly && container === "mp4")).map((t) => ({ id: t.id, label: t.label })),
  );

  /* ── Codecs réellement présents dans la liste de fichiers ───────────────── */

  let presentSrcCodecs = $derived(
    new Set(
      encoder.files
        .flatMap(
          (f: { streams: { codec_type: string; codec_name: string }[] }) =>
            f.streams,
        )
        .filter((s: { codec_type: string }) => s.codec_type === "audio")
        .map((s: { codec_name: string }) => s.codec_name.toLowerCase()),
    ),
  );
  let presentList = $derived(
    KNOWN_CODECS.filter((c) => presentSrcCodecs.has(c.id)),
  );
  let otherList = $derived([
    ...KNOWN_CODECS.filter((c) => !presentSrcCodecs.has(c.id)),
    DEFAULT_SRC,
  ]);

  // Les codecs absents des fichiers sont repliés, sauf si aucun fichier n'est chargé.
  let othersOpen = $state(false);
  let showOthers = $derived(othersOpen || presentList.length === 0);

  /* ── Règles ─────────────────────────────────────────────────────────────── */

  function getRule(srcId: string) {
    return (
      audioCodecRules[srcId] ??
      audioCodecRules["__default__"] ?? {
        action: "reencode" as const,
        targetCodec: "aac" as AudioCodec,
      }
    );
  }
  const setAction = (srcId: string, action: "copy" | "reencode") =>
    encoder.setAudioCodecRule(srcId, { ...getRule(srcId), action });
  const setTarget = (srcId: string, targetCodec: AudioCodec) =>
    encoder.setAudioCodecRule(srcId, {
      ...getRule(srcId),
      action: "reencode",
      targetCodec,
    });

  // Résumé : porte sur les codecs présents (ou sur tous si aucun fichier n'est chargé).
  let summarySrcs = $derived(
    presentList.length > 0 ? presentList : [...KNOWN_CODECS, DEFAULT_SRC],
  );
  let copyCount = $derived(
    summarySrcs.filter((s) => getRule(s.id).action === "copy").length,
  );
  let reencodeCount = $derived(summarySrcs.length - copyCount);
  let anyReencode = $derived(
    [...KNOWN_CODECS, DEFAULT_SRC].some(
      (s) => getRule(s.id).action === "reencode",
    ),
  );

  /* ── Préréglages audio ──────────────────────────────────────────────────── */

  let allAudioPresets = $derived(encoder.allAudioPresets());

  function rulesMatch(a: AudioCodecRules, b: AudioCodecRules): boolean {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    return keysA.every(
      (k) =>
        b[k] &&
        a[k].action === b[k].action &&
        a[k].targetCodec === b[k].targetCodec,
    );
  }
  let activeAudioPresetId = $derived(
    allAudioPresets.find((p: AudioPreset) =>
      rulesMatch(p.rules, audioCodecRules),
    )?.id ?? null,
  );

  let showSaveInput = $state(false);
  let newPresetLabel = $state("");
  let editingId = $state<string | null>(null);
  let editingLabel = $state("");

  function confirmSave() {
    const label = newPresetLabel.trim();
    if (label) encoder.saveAudioPreset(label);
    showSaveInput = false;
    newPresetLabel = "";
  }
  function confirmRename() {
    if (editingId && editingLabel.trim())
      encoder.renameAudioPreset(editingId, editingLabel.trim());
    editingId = null;
    editingLabel = "";
  }
</script>

{#snippet ruleRow(src: Src, present: boolean)}
  {@const rule = getRule(src.id)}
  {@const isCopy = rule.action === "copy"}
  <SettingRow title={src.label} description={present ? "Présent dans vos fichiers" : undefined}>
    <div class="ctl" role="group" aria-label="Règle pour {src.label}">
      <Segmented
        options={ACTIONS}
        value={rule.action}
        onchange={(a) => setAction(src.id, a)}
        label="Action pour {src.label}"
      />
      {#if isCopy}
        <span class="muted">Piste conservée telle quelle</span>
      {:else}
        <Segmented
          options={targetOptions}
          value={rule.targetCodec}
          onchange={(t) => setTarget(src.id, t)}
          label="Codec cible pour {src.label}"
        />
      {/if}
    </div>
  </SettingRow>
{/snippet}

<SettingPage
  title="Audio"
  description="Pour chaque codec source : conserver la piste telle quelle, ou la réencoder."
>
  <!-- ── Préréglages ──────────────────────────────────────────────────────── -->
  <SettingGroup title="Préréglages audio" description="Appliquent d'un clic un jeu de règles par codec." padded>
    <div class="chips">
      {#each allAudioPresets as p (p.id)}
        {#if editingId === p.id}
          <Field size="sm" class="min-w-36"
            bind:value={editingLabel}
            aria-label="Nouveau nom"
            onkeydown={(e) => {
              if (e.key === "Enter") confirmRename();
              if (e.key === "Escape") editingId = null;
            }}
            onblur={confirmRename}
          />
        {:else}
          <span class="chip-wrap">
            <button
              type="button"
              class="chip"
              class:chip--on={activeAudioPresetId === p.id}
              aria-pressed={activeAudioPresetId === p.id}
              title={p.builtin ? "Profil intégré" : "Profil personnalisé"}
              onclick={() => encoder.applyAudioPreset(p.id)}
            >
              {#if activeAudioPresetId === p.id}<Check size={12} />{/if}
              {p.label}
            </button>
            {#if !p.builtin}
              <button
                type="button"
                class="chip-act"
                aria-label="Renommer {p.label}"
                title="Renommer"
                onclick={() => {
                  editingId = p.id;
                  editingLabel = p.label;
                }}><Pencil size={11} /></button
              >
              <button
                type="button"
                class="chip-act chip-act--del"
                aria-label="Supprimer {p.label}"
                title="Supprimer"
                onclick={() => encoder.deleteAudioPreset(p.id)}
                ><X size={11} /></button
              >
            {/if}
          </span>
        {/if}
      {/each}
      {#if activeAudioPresetId === null}
        <span class="custom">Personnalisé</span>
      {/if}
    </div>

    <div class="save">
      {#if showSaveInput}
        <Field size="sm" class="min-w-36"
          placeholder="Nom du profil…"
          bind:value={newPresetLabel}
          aria-label="Nom du profil"
          onkeydown={(e) => {
            if (e.key === "Enter") confirmSave();
            if (e.key === "Escape") {
              showSaveInput = false;
              newPresetLabel = "";
            }
          }}
        />
        <Button variant="primary" size="sm" onclick={confirmSave}>Enregistrer</Button>
        <Button variant="secondary" size="sm"
          onclick={() => {
            showSaveInput = false;
            newPresetLabel = "";
          }}
        >Annuler</Button>
      {:else}
        <Button variant="secondary" size="sm"
          onclick={() => {
            newPresetLabel = "";
            showSaveInput = true;
          }}
        >Enregistrer les réglages actuels</Button>
      {/if}
    </div>
  </SettingGroup>

  <!-- ── Règles par codec ──────────────────────────────────────────────────── -->
  <SettingGroup
    title="Règles par codec source"
    description="{copyCount} conservé{copyCount > 1 ? 's' : ''} · {reencodeCount} réencodé{reencodeCount > 1 ? 's' : ''}"
  >
    {#each presentList as src (src.id)}{@render ruleRow(src, true)}{/each}

    {#if presentList.length > 0}
      <SettingRow title="Autres codecs ({otherList.length})" description="Codecs absents de vos fichiers.">
        <Button variant="secondary" size="sm" aria-expanded={showOthers} onclick={() => (othersOpen = !othersOpen)}>
          <ChevronDown size={13} class={showOthers ? "" : "chev--closed"} />
          {showOthers ? "Masquer" : "Afficher"}
        </Button>
      </SettingRow>
    {/if}

    {#if showOthers}
      {#each otherList as src (src.id)}{@render ruleRow(src, false)}{/each}
    {/if}

  </SettingGroup>
  {#if container === "mp4"}
    <Note>OPUS n'est pas disponible en MP4 : il n'est proposé qu'avec MKV.</Note>
  {/if}

  <!-- ── Débit ─────────────────────────────────────────────────────────────── -->
  <SettingGroup
    title="Débit de réencodage"
    description={anyReencode ? "Appliqué uniquement aux pistes réencodées." : "Aucune règle ne réencode : ce réglage n'a pas d'effet."}
  >
    <SettingRow title="Débit audio" description="{audioBitrate} kbps" disabled={!anyReencode}>
      <Segmented options={BITRATES} value={audioBitrate} onchange={(v) => encoder.setAudioBitrate(v)} label="Débit audio" />
    </SettingRow>
  </SettingGroup>
</SettingPage>

<style>
  .ctl { display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; gap: 8px 12px; }
  .muted { font-size: var(--fs-xs); color: var(--color-subtext2); }

  .chips { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .chip-wrap { display: inline-flex; align-items: center; gap: 2px; }
  .chip {
    display: inline-flex; align-items: center; gap: 5px; min-height: var(--ctl-h-sm); padding: 0 11px; cursor: pointer; font-family: inherit;
    font-size: var(--fs-xs); font-weight: 500; color: var(--color-subtext);
    border: 1px solid var(--color-border2); border-radius: var(--r-ctl); background: var(--color-field);
    transition: border-color calc(0.12s * var(--motion-scale, 1)) var(--ease), color calc(0.12s * var(--motion-scale, 1)) var(--ease), background calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .chip:hover { border-color: var(--color-subtext2); color: var(--color-text); }
  .chip--on { color: var(--color-text); border-color: var(--color-subtext2); background: var(--color-muted); }
  .chip-act { display: inline-flex; padding: 4px; border: none; border-radius: var(--r-ctl); background: transparent; color: var(--color-subtext2); cursor: pointer; }
  .chip-act:hover { color: var(--color-text); background: var(--color-muted); }
  .chip-act--del:hover { color: var(--color-danger); }
  .custom { padding: 2px 8px; font-size: var(--fs-2xs); border-radius: var(--r-ctl); color: var(--color-subtext); border: 1px dashed var(--color-border2); }
  .save { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-top: var(--sp-4); }

  :global(.chev--closed) { transform: rotate(-90deg); }

  :is(.chip, .chip-act):focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }
</style>

<script lang="ts">
  import { Button, Field, Note, Segmented, SettingGroup, SettingPage } from "#components/base";
  import AudioCodecTable from "./AudioCodecTable.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { AudioCodec, AudioCodecRules, AudioPreset } from "#lib/stores/types";
  import {
    DEFAULT_SRC,
    KNOWN_CODECS,
    applyAction,
    applyTarget,
    getRule,
    type CodecSrc,
    type RuleAction,
  } from "#lib/stores/encoding/audioCodecTable";
  import { Check, ChevronDown, Pencil, X } from "@lucide/svelte";

  let audioCodecRules = $derived(encoder.audioCodecRules);
  let audioBitrate = $derived(encoder.audioBitrate);
  let container = $derived(encoder.container);

  const BITRATES = [128, 192, 256, 320].map((id) => ({ id, label: `${id}` }));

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
  let presentList = $derived<CodecSrc[]>(
    KNOWN_CODECS.filter((c) => presentSrcCodecs.has(c.id)),
  );
  let otherList = $derived<CodecSrc[]>([
    ...KNOWN_CODECS.filter((c) => !presentSrcCodecs.has(c.id)),
    DEFAULT_SRC,
  ]);

  // Les codecs absents des fichiers sont repliés, sauf si aucun fichier n'est chargé.
  let othersOpen = $state(false);
  let showOthers = $derived(othersOpen || presentList.length === 0);
  let tableSources = $derived<CodecSrc[]>(
    showOthers ? [...presentList, ...otherList] : presentList,
  );
  let presentIds = $derived(new Set(presentList.map((c) => c.id)));

  /* ── Règles (logique inchangée : voir audioCodecTable.ts) ───────────────── */

  const rule = (srcId: string) => getRule(audioCodecRules, srcId);
  const setAction = (srcId: string, action: RuleAction) =>
    encoder.setAudioCodecRule(srcId, applyAction(rule(srcId), action));
  const setTarget = (srcId: string, targetCodec: AudioCodec) =>
    encoder.setAudioCodecRule(srcId, applyTarget(rule(srcId), targetCodec));

  // Résumé : porte sur les codecs présents (ou sur tous si aucun fichier n'est chargé).
  let summarySrcs = $derived<CodecSrc[]>(
    presentList.length > 0 ? presentList : [...KNOWN_CODECS, DEFAULT_SRC],
  );
  let copyCount = $derived(
    summarySrcs.filter((s) => rule(s.id).action === "copy").length,
  );
  let reencodeCount = $derived(summarySrcs.length - copyCount);
  let anyReencode = $derived(
    [...KNOWN_CODECS, DEFAULT_SRC].some((s) => rule(s.id).action === "reencode"),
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

<SettingPage
  title="Audio"
  description="Pour chaque codec source : conserver la piste telle quelle, ou la réencoder."
>
  <!-- ── Préréglages : une ligne par preset, sans carte par preset ────────── -->
  <SettingGroup title="Préréglages audio">
    <div class="presets" role="group" aria-label="Préréglages audio">
      {#each allAudioPresets as p (p.id)}
        {#if editingId === p.id}
          <Field size="sm" class="prow-edit"
            bind:value={editingLabel}
            aria-label="Nouveau nom"
            onkeydown={(e) => {
              if (e.key === "Enter") confirmRename();
              if (e.key === "Escape") editingId = null;
            }}
            onblur={confirmRename}
          />
        {:else}
          <span class="pitem" class:pitem--on={activeAudioPresetId === p.id}>
            <button
              type="button"
              class="pitem-main"
              aria-pressed={activeAudioPresetId === p.id}
              title={p.builtin ? "Profil intégré" : "Profil personnalisé"}
              onclick={() => encoder.applyAudioPreset(p.id)}
            >
              {#if activeAudioPresetId === p.id}<Check size={12} />{/if}{p.label}
            </button>
            {#if !p.builtin}
              <button type="button" class="pitem-act" aria-label="Renommer {p.label}" title="Renommer"
                onclick={() => { editingId = p.id; editingLabel = p.label; }}><Pencil size={11} /></button>
              <button type="button" class="pitem-act pitem-act--del" aria-label="Supprimer {p.label}" title="Supprimer"
                onclick={() => encoder.deleteAudioPreset(p.id)}><X size={11} /></button>
            {/if}
          </span>
        {/if}
      {/each}
      {#if activeAudioPresetId === null}<span class="pcustom">Personnalisé</span>{/if}

      <span class="psave">
        {#if showSaveInput}
          <Field size="sm" class="prow-edit"
            placeholder="Nom du profil…"
            bind:value={newPresetLabel}
            aria-label="Nom du profil"
            onkeydown={(e) => {
              if (e.key === "Enter") confirmSave();
              if (e.key === "Escape") { showSaveInput = false; newPresetLabel = ""; }
            }}
          />
          <Button variant="primary" size="sm" onclick={confirmSave}>Enregistrer</Button>
          <Button variant="secondary" size="sm" onclick={() => { showSaveInput = false; newPresetLabel = ""; }}>Annuler</Button>
        {:else}
          <Button variant="secondary" size="sm" onclick={() => { newPresetLabel = ""; showSaveInput = true; }}>Enregistrer les réglages actuels</Button>
        {/if}
      </span>
    </div>
  </SettingGroup>

  <!-- ── Règles par codec : tableau dense (Codec | Action | Cible | Débit) ── -->
  <SettingGroup
    title="Règles par codec source"
    description="{copyCount} conservé{copyCount > 1 ? 's' : ''} · {reencodeCount} réencodé{reencodeCount > 1 ? 's' : ''}"
  >
    <AudioCodecTable
      sources={tableSources}
      present={presentIds}
      rules={audioCodecRules}
      {container}
      bitrate={audioBitrate}
      onaction={setAction}
      ontarget={setTarget}
    >
      {#snippet foot()}
        {#if presentList.length > 0}
          <Button variant="secondary" size="sm" aria-expanded={showOthers} onclick={() => (othersOpen = !othersOpen)}>
            <ChevronDown size={13} class={showOthers ? "" : "chev--closed"} />
            {showOthers ? "Masquer" : "Afficher"} les autres codecs ({otherList.length})
          </Button>
        {/if}
      {/snippet}
    </AudioCodecTable>

    <!-- Débit de réencodage : un seul champ, en pied de carte ; la colonne « Débit » l'hérite. -->
    <div class="bitrate" class:bitrate--off={!anyReencode}>
      <span class="bitrate-label">Débit de réencodage <span class="bitrate-unit">kbps</span></span>
      <Segmented compact options={BITRATES} value={audioBitrate} onchange={(v) => encoder.setAudioBitrate(v)} label="Débit audio" disabled={!anyReencode} />
    </div>
  </SettingGroup>
  {#if container === "mp4"}
    <Note>OPUS n'est pas disponible en MP4 : il n'est proposé qu'avec MKV.</Note>
  {/if}
</SettingPage>

<style>
  /* Préréglages : UNE rangée compacte (Tout copier | Intelligent | Tout réencoder … [Enregistrer]) ; passe à la ligne si la fenêtre est étroite. */
  .presets { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) 0; padding: var(--sp-2) var(--sp-4); min-height: 36px; }
  .pitem { display: inline-flex; align-items: center; }
  .pitem:not(:first-child) { margin-left: var(--sp-2); padding-left: var(--sp-2); border-left: 1px solid var(--color-border2); }
  .pitem-main {
    display: inline-flex; align-items: center; gap: 5px; min-height: var(--ctl-h-sm); padding: 0 var(--sp-4);
    font-family: inherit; font-size: var(--fs-sm); color: var(--color-subtext); background: transparent; border: 0; border-radius: var(--r-ctl);
  }
  .pitem-main:hover { color: var(--color-text); background: var(--color-muted); }
  .pitem--on .pitem-main { color: var(--color-text); background: var(--color-border2); }
  .pitem-act { display: inline-flex; padding: 4px; border: none; border-radius: var(--r-ctl); background: transparent; color: var(--color-subtext2); }
  .pitem-act:hover { color: var(--color-text); background: var(--color-muted); }
  .pitem-act--del:hover { color: var(--color-danger); }
  .pcustom { margin-left: var(--sp-4); padding: 1px 8px; font-size: var(--fs-2xs); color: var(--color-subtext); border: 1px dashed var(--color-border2); border-radius: var(--r-ctl); }
  .psave { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; padding-left: var(--sp-5); }
  :global(.prow-edit) { min-width: 9rem; }

  .bitrate { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-5); min-height: 32px; padding: 0 var(--sp-5); border-top: 1px solid var(--color-border); }
  .bitrate-label { font-size: var(--fs-sm); color: var(--color-text); }
  .bitrate-unit { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .bitrate--off .bitrate-label { color: var(--color-subtext2); }

  :global(.chev--closed) { transform: rotate(-90deg); }
</style>

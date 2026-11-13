<script lang="ts">
  import { Button, Field, Note, Segmented, SettingColumn, SettingGroup, SettingPage } from "#components/base";
  import AudioCodecTable from "./AudioCodecTable.svelte";
  import { showUndo } from "#lib/stores/app/notice.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { AudioCodec } from "#lib/stores/types";
  import {
    DEFAULT_SRC,
    KNOWN_CODECS,
    activeAudioPresetId as findActiveAudioPresetId,
    anyReencode as hasReencodeRule,
    applyAction,
    applyTarget,
    getRule,
    type CodecSrc,
    type RuleAction,
  } from "#lib/stores/encoding/audioCodecTable";
  import { Check, Pencil, Plus, X } from "@lucide/svelte";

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

  // Tous les codecs, toujours : ceux présents dans les fichiers en tête (marqués d'un point).
  let tableSources = $derived<CodecSrc[]>([...presentList, ...otherList]);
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
  let anyReencode = $derived(hasReencodeRule(audioCodecRules));

  /* ── Préréglages audio ──────────────────────────────────────────────────── */

  let allAudioPresets = $derived(encoder.allAudioPresets());

  let activeAudioPresetId = $derived(findActiveAudioPresetId(allAudioPresets, audioCodecRules));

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
  /** Résumé d'un profil sur les mêmes codecs que le tableau (présents dans les fichiers, sinon tous). */
  function profileSummary(rules: typeof audioCodecRules): string {
    const copy = summarySrcs.filter((s) => getRule(rules, s.id).action === "copy").length;
    const re = summarySrcs.length - copy;
    return `${copy} conservé${copy > 1 ? "s" : ""} · ${re} réencodé${re > 1 ? "s" : ""}`;
  }
  function removeProfile(id: string, label: string) {
    const undo = encoder.deleteAudioPreset(id);
    if (undo) showUndo(`Profil « ${label} » supprimé`, undo);
  }
  function confirmRename() {
    if (editingId && editingLabel.trim())
      encoder.renameAudioPreset(editingId, editingLabel.trim());
    editingId = null;
    editingLabel = "";
  }
</script>

<!-- Sans défilement : les profils audio en liste à gauche (nom, résumé, actions), les règles par codec à droite sur
     toute la hauteur, avec le débit de réencodage dans leur barre. -->
<SettingPage
  title="Audio"
  description="Pour chaque codec source : conserver la piste telle quelle, ou la réencoder."
  fit
  cols={3}
>
  <SettingColumn>
    <SettingGroup fill title="Profils audio" description="Un clic applique le profil aux règles ci-contre.">
      {#snippet toolbar()}
        {#if showSaveInput}
          <div class="psave">
            <Field size="sm" class="prow-edit"
              placeholder="Nom du profil…"
              bind:value={newPresetLabel}
              aria-label="Nom du profil"
              onkeydown={(e) => {
                if (e.key === "Enter") confirmSave();
                if (e.key === "Escape") { showSaveInput = false; newPresetLabel = ""; }
              }}
            />
            <Button variant="primary" size="sm" disabled={!newPresetLabel.trim()} onclick={confirmSave}>Enregistrer</Button>
            <Button variant="ghost" size="sm" onclick={() => { showSaveInput = false; newPresetLabel = ""; }}>Annuler</Button>
          </div>
        {:else}
          <Button variant="secondary" size="sm" onclick={() => { newPresetLabel = ""; showSaveInput = true; }}><Plus class="ico" aria-hidden="true" />Enregistrer les réglages actuels</Button>
        {/if}
      {/snippet}
      <ul class="profiles" aria-label="Profils audio">
        {#if activeAudioPresetId === null}
          <li class="prof prof--on prof--custom">
            <span class="prof-main prof-main--static">
              <span class="prof-check" aria-hidden="true"><Check class="ico-sm" /></span>
              <span class="prof-text"><span class="prof-name">Personnalisé</span><span class="prof-sum">{copyCount} conservé{copyCount > 1 ? "s" : ""} · {reencodeCount} réencodé{reencodeCount > 1 ? "s" : ""} · non enregistré</span></span>
            </span>
          </li>
        {/if}
        {#each allAudioPresets as p (p.id)}
          {@const on = activeAudioPresetId === p.id}
          <li class="prof" class:prof--on={on}>
            {#if editingId === p.id}
              <Field size="sm" class="prow-edit prof-edit"
                bind:value={editingLabel}
                aria-label="Nouveau nom"
                onkeydown={(e) => {
                  if (e.key === "Enter") confirmRename();
                  if (e.key === "Escape") editingId = null;
                }}
                onblur={confirmRename}
              />
            {:else}
              <Button variant="ghost" class="prof-main" aria-pressed={on} title={p.builtin ? "Profil intégré" : "Profil personnalisé"} onclick={() => encoder.applyAudioPreset(p.id)}>
                <span class="prof-check" aria-hidden="true">{#if on}<Check class="ico-sm" />{/if}</span>
                <span class="prof-text">
                  <span class="prof-name">{p.label}{#if p.builtin}<span class="prof-tag">intégré</span>{/if}</span>
                  <span class="prof-sum">{profileSummary(p.rules)}</span>
                </span>
              </Button>
              {#if !p.builtin}
                <span class="prof-acts">
                  <Button variant="ghost" size="sm" aria-label="Renommer {p.label}" title="Renommer" onclick={() => { editingId = p.id; editingLabel = p.label; }}><Pencil class="ico-sm" /></Button>
                  <Button variant="ghost" size="sm" class="btn-del" aria-label="Supprimer {p.label}" title="Supprimer" onclick={() => removeProfile(p.id, p.label)}><X class="ico-sm" /></Button>
                </span>
              {/if}
            {/if}
          </li>
        {/each}
      </ul>
    </SettingGroup>
  </SettingColumn>

  <SettingColumn span={2}>
    <SettingGroup
      fill
      title="Règles par codec source"
      description="{copyCount} conservé{copyCount > 1 ? 's' : ''} · {reencodeCount} réencodé{reencodeCount > 1 ? 's' : ''}{presentList.length > 0 ? ' parmi les codecs de vos fichiers' : ''}"
    >
      {#snippet toolbar()}
        <div class="bitrate" class:bitrate--off={!anyReencode}>
          <span class="bitrate-label">Débit de réencodage <span class="bitrate-unit">kbps</span></span>
          <Segmented compact options={BITRATES} value={audioBitrate} onchange={(v) => encoder.setAudioBitrate(v)} label="Débit audio" disabled={!anyReencode} />
          {#if !anyReencode}<span class="bitrate-hint">Aucun codec réencodé</span>{/if}
        </div>
      {/snippet}
      <AudioCodecTable
        sources={tableSources}
        present={presentIds}
        rules={audioCodecRules}
        {container}
        bitrate={audioBitrate}
        onaction={setAction}
        ontarget={setTarget}
      />
    </SettingGroup>
    {#if container === "mp4"}
      <Note>OPUS n'est pas disponible en MP4 : il n'est proposé qu'avec MKV.</Note>
    {/if}
  </SettingColumn>
</SettingPage>

<style>
  /* Profils : liste verticale, une ligne par profil (coche, nom, résumé ; actions pour les profils perso). */
  .profiles { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .prof { display: flex; align-items: center; gap: var(--sp-2); border-bottom: 1px solid var(--row-line); }
  .prof :global(.btn.prof-main), .prof-main--static {
    flex: 1 1 auto; min-width: 0; height: auto; display: flex; align-items: flex-start; justify-content: flex-start; gap: var(--sp-3);
    padding: var(--sp-4) var(--sp-3); text-align: left; font-weight: 400; white-space: normal;
  }
  .prof--on { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .prof-check { flex: none; display: inline-flex; width: 16px; padding-top: 2px; color: var(--color-accent); }
  .prof-text { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .prof-name { display: inline-flex; align-items: baseline; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--color-text); }
  .prof-tag { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .prof-sum { font-size: var(--fs-xs); color: var(--color-subtext); }
  .prof--custom .prof-name { font-style: italic; }
  .prof-acts { flex: none; display: inline-flex; padding-right: var(--sp-2); }
  .prof :global(.prof-edit) { flex: 1 1 auto; margin: var(--sp-3); }
  .psave { display: flex; align-items: center; gap: var(--sp-3); width: 100%; }
  .psave :global(.prow-edit) { flex: 1 1 auto; }
  :global(.prow-edit) { min-width: 9rem; }

  .bitrate { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-3) var(--sp-5); min-height: 32px; }
  .bitrate-hint { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .bitrate-label { font-size: var(--fs-sm); color: var(--color-text); }
  .bitrate-unit { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .bitrate--off .bitrate-label { color: var(--color-subtext2); }

</style>

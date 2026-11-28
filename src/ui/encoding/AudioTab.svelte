<!--
  AudioTab — Encodage › Règles audio (direction « Règles + effet ») :
    · en-tête : le profil audio (liste) et ses actions (⋯ : enregistrer, renommer, supprimer) ;
    · à gauche, une ligne par codec source, UN choix (Copier / → AAC / → AC3 / → OPUS), codecs des fichiers en tête,
      débit de réencodage une seule fois ;
    · à droite, l'effet sur les fichiers prêts : pistes gardées et ce qui leur arrive ; cliquer un codec met ses pistes
      en évidence. Logique inchangée : mêmes appels à l'encodeur (règles, débit, profils).
-->
<script lang="ts">
  import { Button, Field, Menu, MenuItem, MenuSeparator, Select } from "#components/base";
  import AudioCodecTable from "./AudioCodecTable.svelte";
  import AudioEffect, { audioEffectRows } from "./AudioEffect.svelte";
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
  import { Ellipsis } from "@lucide/svelte";

  let audioCodecRules = $derived(encoder.audioCodecRules);
  let audioBitrate = $derived(encoder.audioBitrate);
  let container = $derived(encoder.container);

  const BITRATES = [128, 192, 256, 320].map((id) => ({ id, label: `${id}` }));

  /* ── Effet sur les fichiers, et nombre de pistes gardées par codec ──────── */
  let effect = $derived(audioEffectRows());
  let counts = $derived.by(() => {
    const m = new Map<string, number>();
    for (const f of effect) for (const t of f.tracks) m.set(t.srcId, (m.get(t.srcId) ?? 0) + 1);
    return m;
  });
  /** Tous les codecs, ceux de vos fichiers en tête (par nombre de pistes), « Autres codecs » en dernier sinon. */
  let tableSources = $derived.by<CodecSrc[]>(() => {
    const all = [...KNOWN_CODECS, DEFAULT_SRC];
    const present = all.filter((c) => counts.has(c.id)).sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0));
    return [...present, ...all.filter((c) => !counts.has(c.id))];
  });
  let selected = $state<string | null>(null);

  /* ── Règles (logique inchangée : voir audioCodecTable.ts) ───────────────── */
  const rule = (srcId: string) => getRule(audioCodecRules, srcId);
  const setAction = (srcId: string, action: RuleAction) =>
    encoder.setAudioCodecRule(srcId, applyAction(rule(srcId), action));
  const setTarget = (srcId: string, targetCodec: AudioCodec) =>
    encoder.setAudioCodecRule(srcId, applyTarget(rule(srcId), targetCodec));
  let anyReencode = $derived(hasReencodeRule(audioCodecRules));

  /* ── Profils audio ──────────────────────────────────────────────────────── */
  let allAudioPresets = $derived(encoder.allAudioPresets());
  let activeId = $derived(findActiveAudioPresetId(allAudioPresets, audioCodecRules));
  let active = $derived(allAudioPresets.find((p) => p.id === activeId) ?? null);
  const CUSTOM = "__custom__";
  let profileOptions = $derived([
    ...(activeId === null ? [{ value: CUSTOM, label: "Réglages modifiés", disabled: true }] : []),
    ...allAudioPresets.map((p) => ({ value: p.id, label: p.builtin ? p.label : `${p.label} (perso)` })),
  ]);

  let menu = $state<{ x: number; y: number } | null>(null);
  function openMenu(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu = menu ? null : { x: r.right, y: r.bottom + 4 };
  }
  /** Saisie d'un nom dans l'en-tête : nouveau profil, ou nouveau nom du profil actif. */
  let naming = $state<"save" | "rename" | null>(null);
  let nameInput = $state("");
  function startNaming(kind: "save" | "rename") {
    menu = null;
    naming = kind;
    nameInput = kind === "rename" && active ? active.label : "";
  }
  function confirmName() {
    const label = nameInput.trim();
    if (label && naming === "save") encoder.saveAudioPreset(label);
    if (label && naming === "rename" && active && !active.builtin) encoder.renameAudioPreset(active.id, label);
    naming = null;
    nameInput = "";
  }
  function removeActive() {
    menu = null;
    if (!active || active.builtin) return;
    const undo = encoder.deleteAudioPreset(active.id);
    if (undo) showUndo(`Profil « ${active.label} » supprimé`, undo);
  }
</script>

<!-- Maquette L4-04 : « Profil audio » + ⋯ à gauche, « Débit de réencodage » à droite ; tableau en carte ;
     « Enregistrer les règles comme profil… » dessous ; carte « Effet sur vos fichiers » à droite (détail par fichier gardé). -->
<div class="au">
  <header class="au-head">
    <span class="au-lbl">Profil audio</span>
    {#if naming}
      <div class="au-name">
        <Field size="md" class="w-60"
          placeholder={naming === "save" ? "Nom du profil…" : "Nouveau nom…"}
          bind:value={nameInput}
          aria-label={naming === "save" ? "Nom du nouveau profil" : "Nouveau nom du profil"}
          onkeydown={(e) => {
            if (e.key === "Enter") confirmName();
            if (e.key === "Escape") naming = null;
          }}
        />
        <Button variant="primary" size="md" disabled={!nameInput.trim()} onclick={confirmName}>{naming === "save" ? "Enregistrer" : "Renommer"}</Button>
        <Button variant="ghost" size="md" onclick={() => (naming = null)}>Annuler</Button>
      </div>
    {:else}
      <Select size="md" class="w-60" value={activeId ?? CUSTOM} options={profileOptions}
        onchange={(id) => { if (id !== CUSTOM) encoder.applyAudioPreset(id); }} aria-label="Profil audio" />
      <Button variant="ghost" size="md" aria-label="Actions du profil" title="Actions du profil" aria-haspopup="menu" aria-expanded={!!menu} onclick={openMenu}>
        <Ellipsis class="ico" />
      </Button>
    {/if}
    <span class="au-bitrate" class:au-bitrate--off={!anyReencode} title={anyReencode ? undefined : "Aucun codec réencodé"}>
      <span>Débit de réencodage</span>
      <Select size="md" class="w-36" options={BITRATES.map((b) => ({ value: b.id, label: `${b.id} kb/s` }))} value={audioBitrate} onchange={(v) => encoder.setAudioBitrate(v)} aria-label="Débit de réencodage (kbps)" disabled={!anyReencode} />
    </span>
  </header>

  <div class="au-body">
    <section class="au-rules" aria-label="Règles par codec source">
      <h2 class="au-h">Règles par codec source</h2>
      <p class="au-sub">
        {#if active}Profil <strong>{active.label}</strong>{active.builtin ? "" : " (perso)"} · pour chaque codec, copier la piste telle quelle ou la réencoder.
        {:else}Réglages modifiés : ces règles ne correspondent à aucun profil. Enregistrez-les pour les retrouver.{/if}
      </p>
      <div class="au-scroll">
        <AudioCodecTable
          sources={tableSources}
          {counts}
          rules={audioCodecRules}
          {container}
          {selected}
          onselect={(id) => (selected = id)}
          onaction={setAction}
          ontarget={setTarget}
        />
        <div class="au-save"><Button variant="secondary" size="md" onclick={() => startNaming("save")}>Enregistrer les règles comme profil…</Button></div>
        <p class="au-foot">
          Le point signale un codec présent dans vos fichiers. « Autres codecs » couvre tout codec absent de la liste.
          {#if container === "mp4"}OPUS n'est pas disponible en MP4 : il n'est proposé qu'avec MKV.{/if}
        </p>
      </div>
    </section>

    <aside class="au-fx">
      <AudioEffect files={effect} {selected} onclear={() => (selected = null)} />
    </aside>
  </div>
</div>

{#if menu}
  <Menu x={menu.x} y={menu.y} label="Actions du profil audio" onclose={() => (menu = null)}>
    <MenuItem onclick={() => startNaming("save")}>Enregistrer les règles comme profil…</MenuItem>
    {#if active && !active.builtin}
      <MenuSeparator />
      <MenuItem onclick={() => startNaming("rename")}>Renommer « {active.label} »…</MenuItem>
      <MenuItem danger onclick={removeActive}>Supprimer « {active.label} »</MenuItem>
    {/if}
  </Menu>
{/if}

<style>
  .au { height: 100%; min-height: 0; display: flex; flex-direction: column; }
  .au-head { flex: none; display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-4); padding: var(--sp-6) var(--sp-7) var(--sp-4); }
  .au-head :global(.btn) { gap: var(--sp-2); }
  .au-lbl, .au-bitrate { font-size: var(--fs-body-lg); color: var(--color-text); }
  .au-lbl { margin-right: var(--sp-4); }
  .au-name { display: flex; align-items: center; gap: var(--sp-3); }
  .au-bitrate { margin-left: auto; display: inline-flex; align-items: center; gap: var(--sp-6); }
  .au-bitrate--off { color: var(--color-subtext2); }

  .au-body { flex: 1 1 0; min-height: 0; display: grid; grid-template-columns: minmax(0, 7fr) minmax(calc(var(--ctl-h-md) * 11), 4fr); gap: var(--sp-6); padding: 0 var(--sp-7) var(--sp-5); }
  .au-rules { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .au-h { margin: var(--sp-4) 0 0; font-family: var(--font-display); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .au-sub { margin: var(--sp-1) 0 var(--sp-4); font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .au-sub strong { font-weight: 600; color: var(--color-text); }
  .au-scroll { flex: 1 1 0; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--sp-5); }
  .au-save { flex: none; }
  .au-foot { flex: none; margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext2); }

  .au-fx { min-width: 0; min-height: 0; margin-top: var(--sp-4); align-self: start; max-height: 100%; display: flex; flex-direction: column; padding: var(--sp-5); background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card); }
</style>

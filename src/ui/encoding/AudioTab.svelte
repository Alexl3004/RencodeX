<!--
  AudioTab — Encodage › Règles audio : le profil et ce que deviennent les pistes gardées à gauche, une règle par format
  d'origine à droite. Logique : appels à l'encodeur (règles, débit, profils).
-->
<script lang="ts">
  import { Button, Field, Menu, MenuItem, Select } from "#components/base";
  import AudioCodecTable from "./AudioCodecTable.svelte";
  import AudioEffect, { audioEffectRows } from "./AudioEffect.svelte";
  import { codecUse } from "#lib/encoding/audioEffectModel";
  import { showUndo } from "#lib/stores/app/notice.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { AudioCodec } from "#lib/stores/types";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import ServicePage from "#components/setting/service/ServicePage.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import {
    DEFAULT_SRC,
    KNOWN_CODECS,
    TARGET_CODECS,
    activeAudioPresetId as findActiveAudioPresetId,
    anyReencode as hasReencodeRule,
    applyAction,
    applyTarget,
    getRule,
    type CodecSrc,
    type RuleAction,
  } from "#lib/stores/encoding/audioCodecTable";
  import { Ellipsis, Music } from "@lucide/svelte";

  let audioCodecRules = $derived(encoder.audioCodecRules);
  let audioBitrate = $derived(encoder.audioBitrate);
  let container = $derived(encoder.container);

  const BITRATES = [128, 192, 256, 320].map((b) => ({ value: b, label: `${b} kb/s` }));
  const ALL: readonly CodecSrc[] = [...KNOWN_CODECS, DEFAULT_SRC];

  /* ── Effet sur les fichiers, et pistes gardées par format ───────────────── */
  let ready = $derived(audioEffectRows());
  let use = $derived(codecUse(ready));
  /** Formats de vos fichiers en tête (par nombre de pistes), les autres dans l'ordre habituel. */
  let sources = $derived([...ALL].sort((a, b) => (use.get(b.id)?.tracks ?? 0) - (use.get(a.id)?.tracks ?? 0)));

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

  /* ── En-tête et bilan ───────────────────────────────────────────────────── */
  const head = $derived.by(() => {
    const re = ALL.map((c) => rule(c.id)).filter((r) => r.action === "reencode");
    const profile = active ? `Profil ${active.label}` : "Règles modifiées, sans profil";
    if (!re.length) return { title: "Toutes les pistes audio sont copiées", detail: profile };
    const targets = [...new Set(re.map((r) => r.targetCodec))];
    const to = targets.length === 1 ? ` en ${TARGET_CODECS.find((t) => t.id === targets[0])?.label ?? targets[0]}` : "";
    return {
      title: `${re.length} format${re.length > 1 ? "s" : ""} audio sur ${ALL.length} ${re.length > 1 ? "sont convertis" : "est converti"}${to}`,
      detail: `${profile}, ${audioBitrate} kb/s.${re.length < ALL.length ? " Les autres sont copiés tels quels." : ""}`,
    };
  });
  const tracks = $derived(ready.flatMap((f) => f.tracks));
  const copied = $derived(tracks.filter((t) => t.copy).length);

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

<ServicePage label="Règles audio">
  {#snippet header()}
    <ServiceHeader title={head.title} detail={head.detail} color="var(--color-success)">
      {#snippet mark()}<Music class="ico" />{/snippet}
    </ServiceHeader>
  {/snippet}
  <ServiceGrid cols="aside">
    <ServiceGrid cols="stack">
      <ServicePanel title="Profil">
        <ServiceRow label="Profil audio">
          <Select size="md" class="w-48" value={activeId ?? CUSTOM} options={profileOptions}
            onchange={(id) => { if (id !== CUSTOM) encoder.applyAudioPreset(id); }} aria-label="Profil audio" />
        </ServiceRow>
        <ServiceRow label="Débit des pistes converties" detail={anyReencode ? undefined : "Aucun format n'est converti"}>
          <Select size="md" class="w-48" options={BITRATES} value={audioBitrate} onchange={(v) => encoder.setAudioBitrate(v)} aria-label="Débit des pistes converties" disabled={!anyReencode} />
        </ServiceRow>
        <div class="acts">
          {#if naming}
            <Field class="grow" placeholder={naming === "save" ? "Nom du profil" : "Nouveau nom"} bind:value={nameInput}
              aria-label={naming === "save" ? "Nom du nouveau profil" : "Nouveau nom du profil"}
              onkeydown={(e) => {
                if (e.key === "Enter") confirmName();
                if (e.key === "Escape") naming = null;
              }} />
            <Button variant="primary" disabled={!nameInput.trim()} onclick={confirmName}>{naming === "save" ? "Enregistrer" : "Renommer"}</Button>
            <Button variant="ghost" onclick={() => (naming = null)}>Annuler</Button>
          {:else}
            <Button variant="secondary" disabled={!!active} title={active ? "Ces règles sont déjà celles de ce profil" : undefined} onclick={() => startNaming("save")}>Enregistrer comme profil…</Button>
            <Button variant="ghost" aria-label="Renommer ou supprimer le profil" title={active?.builtin ? "Un profil intégré ne se modifie pas" : "Renommer ou supprimer le profil"} disabled={!active || active.builtin} aria-haspopup="menu" aria-expanded={!!menu} onclick={openMenu}>
              <Ellipsis class="ico" />
            </Button>
          {/if}
        </div>
      </ServicePanel>
      <ServicePanel title="Effet sur vos fichiers">
        {#if ready.length > 0}
          <dl class="nums">
            <div><dt>Pistes copiées</dt><dd>{copied}</dd></div>
            <div><dt>Converties</dt><dd>{tracks.length - copied}</dd></div>
            <div><dt>Fichiers</dt><dd>{ready.length}</dd></div>
          </dl>
        {/if}
        <AudioEffect files={ready} />
      </ServicePanel>
    </ServiceGrid>
    <ServicePanel title="Règles par format" note={container === "mp4" ? "OPUS n'existe pas en MP4 : il n'est proposé qu'avec MKV" : "Copier chaque piste telle quelle, ou la convertir"}>
      <AudioCodecTable {sources} {use} rules={audioCodecRules} {container} bitrate={audioBitrate} onaction={setAction} ontarget={setTarget} />
    </ServicePanel>
  </ServiceGrid>
</ServicePage>

{#if menu && active && !active.builtin}
  <Menu x={menu.x} y={menu.y} label="Actions du profil audio" onclose={() => (menu = null)}>
    <MenuItem onclick={() => startNaming("rename")}>Renommer « {active.label} »…</MenuItem>
    <MenuItem danger onclick={removeActive}>Supprimer « {active.label} »</MenuItem>
  </Menu>
{/if}

<style>
  .acts { display: flex; align-items: center; gap: var(--sp-3); min-height: var(--ctl-h-lg); padding-top: var(--sp-4); border-top: 1px solid var(--color-border); }
  .acts :global(.grow) { flex: 1 1 0; width: auto; min-width: 0; }
  .nums { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-5); margin: 0 0 var(--sp-5); }
  .nums dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .nums dd { margin: 0; font-size: var(--fs-display); font-weight: 600; font-variant-numeric: tabular-nums; color: var(--color-text); }
</style>

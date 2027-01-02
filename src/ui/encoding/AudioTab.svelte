<!--
  AudioTab — Encodage › Règles audio : le profil et ce que deviennent les pistes du fichier pris en exemple en haut, une règle
  par format d'origine dessous. Logique : appels à l'encodeur (règles, débit, profils).
-->
<script lang="ts">
  import { Button, Field, Menu, MenuItem, Select } from "#components/base";
  import AudioCodecTable from "./AudioCodecTable.svelte";
  import { audioEffectRows } from "#lib/encoding/audioEffect";
  import { exampleFile } from "#lib/exampleFile.svelte";
  import { langName } from "#lib/stores/naming";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { showUndo } from "#lib/stores/app/notice.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { AudioCodec } from "#lib/stores/types";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import ServicePage from "#components/setting/service/ServicePage.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceLine from "#components/setting/service/ServiceLine.svelte";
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

  const COMMON = ALL.slice(0, 6);
  const OTHERS = ALL.slice(6);

  /* ── Fichier pris en exemple ────────────────────────────────────────────── */
  let example = $derived(exampleFile.file ? (audioEffectRows([exampleFile.file.path])[0] ?? null) : null);
  let present = $derived(new Set(example?.tracks.map((t) => t.srcId)));
  const langOf = (code: string) => (code === "und" || !code ? "Langue inconnue" : langName(code));
  const why = $derived.by(() => {
    if (!example) return "";
    if (example.ownPreset) return `Il suit son préréglage « ${example.ownPreset} », pas les règles de cette page.`;
    const names = [...present].map((id) => (id === DEFAULT_SRC.id ? "« Tous les autres »" : (ALL.find((c) => c.id === id)?.label ?? id)));
    return names.length === 0 ? "" : names.length === 1 ? `Décidé par la règle ${names[0]}.` : `Décidé par les règles ${names.join(", ")}.`;
  });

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

<ServicePage label="Règles audio" example>
  {#snippet header()}
    <ServiceHeader title={head.title} detail={head.detail.replace(/\.$/, "")} color="var(--color-success)">
      {#snippet mark()}<Music class="ico" />{/snippet}
      {#snippet actions()}
        {#if naming}
          <Field class="w-48" placeholder={naming === "save" ? "Nom du profil" : "Nouveau nom"} bind:value={nameInput}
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
      {/snippet}
    </ServiceHeader>
  {/snippet}
  <ServiceGrid cols="stack">
    <ServicePanel title="Dans le fichier choisi">
      <ServiceLine label="Profil">
        <Select class="w-48" value={activeId ?? CUSTOM} options={profileOptions}
          onchange={(id) => { if (id !== CUSTOM) encoder.applyAudioPreset(id); }} aria-label="Profil audio" />
        <span class="lab">Débit des pistes converties</span>
        <Select class="w-48" options={BITRATES} value={audioBitrate} onchange={(v) => encoder.setAudioBitrate(v)} aria-label="Débit des pistes converties" disabled={!anyReencode} />
        {#if !anyReencode}<span class="hint">Aucun format n'est converti</span>{/if}
      </ServiceLine>
      <ServiceLine label="Pistes d'origine">
        {#if example?.tracks.length}
          {#each example.tracks as t, i (i)}<b>{langOf(t.lang)}, {t.from}</b>{#if t.title}<span class="hint">{t.title}</span>{/if}{/each}
          {#if example.dropped > 0}<span class="hint">{example.dropped} autre{example.dropped > 1 ? "s" : ""} retirée{example.dropped > 1 ? "s" : ""} par les langues gardées</span>{/if}
        {:else}<span class="hint">{example ? "Aucune piste audio gardée" : exampleFile.file ? "Ce fichier n'est plus à encoder" : "Ajoutez un fichier à la file pour voir ce que deviennent ses pistes"}</span>{/if}
      </ServiceLine>
      <ServiceLine label="Deviendront">
        {#if example?.tracks.length}
          {#each example.tracks as t, i (i)}<b>{t.copy ? `${t.from}, copiée` : t.to}</b>{/each}
          <span class="hint">{why}</span>
        {:else}<span class="hint">—</span>{/if}
        <Button variant="ghost" class="go" onclick={() => void windows.open({ id: "encoding-auto-assign" })}>Voir l'attribution</Button>
      </ServiceLine>
    </ServicePanel>
    <ServiceGrid>
      {#each [{ title: "Formats courants", note: "Ceux de la plupart des films et séries", list: COMMON }, { title: "Autres formats", note: container === "mp4" ? "Plus rares, ou sans compression. OPUS demande un fichier MKV" : "Plus rares, ou sans compression", list: OTHERS }] as g (g.title)}
        <ServicePanel title={g.title} note={g.note}>
          <AudioCodecTable sources={g.list} {present} rules={audioCodecRules} {container} bitrate={audioBitrate} onaction={setAction} ontarget={setTarget} />
        </ServicePanel>
      {/each}
    </ServiceGrid>
  </ServiceGrid>
</ServicePage>

{#if menu && active && !active.builtin}
  <Menu x={menu.x} y={menu.y} label="Actions du profil audio" onclose={() => (menu = null)}>
    <MenuItem onclick={() => startNaming("rename")}>Renommer « {active.label} »…</MenuItem>
    <MenuItem danger onclick={removeActive}>Supprimer « {active.label} »</MenuItem>
  </Menu>
{/if}

<style>
  b { font-weight: 600; }
  b + b { padding-left: var(--sp-5); border-left: 1px solid var(--color-border); }
  .lab { margin-left: var(--sp-6); font-size: var(--fs-xs); color: var(--color-subtext); }
  .hint { font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); }
  :global(.btn.go) { margin-left: auto; }
</style>

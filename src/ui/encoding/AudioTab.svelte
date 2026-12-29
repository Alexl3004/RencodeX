<!--
  AudioTab — Encodage › Règles audio, sur toute la largeur :
    · le profil audio et ses actions, le débit des pistes converties, en deux cases égales ;
    · deux chiffres clés cliquables (StatStrip) : « Règles » (une ligne par format d'origine) et « Effet sur vos fichiers »
      (ce que deviennent les pistes gardées, une saison d'un coup).
  Logique inchangée : mêmes appels à l'encodeur (règles, débit, profils).
-->
<script lang="ts">
  import { untrack } from "svelte";
  import { Button, Field, Menu, MenuItem, Select, SettingPage, StatStrip, type StatCell } from "#components/base";
  import AudioCodecTable from "./AudioCodecTable.svelte";
  import AudioEffect, { audioEffectRows } from "./AudioEffect.svelte";
  import { codecUse, countFiles } from "#lib/encoding/audioEffectModel";
  import { showUndo } from "#lib/stores/app/notice.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { AudioCodec } from "#lib/stores/types";
  import { audioCell, type AudioCell } from "#lib/ui/settingCells";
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

  /* ── Cases ──────────────────────────────────────────────────────────────── */
  let cell = $state<AudioCell>("rules");
  // Réglage choisi dans la palette ou la recherche : ouvre sa case avant que l'espace n'y défile.
  $effect(() => {
    const p = windows.pendingAnchor;
    const id = p?.id === "encoding-audio" ? audioCell(p.anchor) : null;
    if (id) untrack(() => { cell = id; });
  });
  const cells = $derived.by((): StatCell<AudioCell>[] => {
    const re = ALL.filter((c) => rule(c.id).action === "reencode").length;
    const tracks = ready.flatMap((f) => f.tracks);
    const copied = tracks.filter((t) => t.copy).length, conv = tracks.length - copied;
    return [
      {
        id: "rules", label: "Règles", tone: re ? "ok" : "off",
        value: re ? `${re} format${re > 1 ? "s" : ""} sur ${ALL.length} converti${re > 1 ? "s" : ""}` : "Tout est copié",
        detail: re === ALL.length ? "Aucun n'est copié" : re ? "Les autres sont copiés tels quels" : "Aucun format converti",
      },
      {
        id: "effect", label: "Effet sur vos fichiers", tone: tracks.length ? "ok" : "off",
        value: tracks.length ? `${copied} copiée${copied > 1 ? "s" : ""}, ${conv} convertie${conv > 1 ? "s" : ""}` : ready.length ? "Aucune piste gardée" : "Aucun fichier prêt",
        detail: ready.length ? `${tracks.length} piste${tracks.length > 1 ? "s" : ""} dans ${countFiles(ready)}` : "Ajoutez des fichiers à la file",
      },
    ];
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

<SettingPage title="Règles audio" heading description="Copier chaque piste audio telle quelle, ou la convertir dans un autre format.">
  <section class="au-top" aria-label="Profil et débit">
    <div class="au-cell">
      <span class="au-lbl">Profil</span>
      <div class="au-line">
        {#if naming}
          <Field class="au-grow" placeholder={naming === "save" ? "Nom du profil" : "Nouveau nom"} bind:value={nameInput}
            aria-label={naming === "save" ? "Nom du nouveau profil" : "Nouveau nom du profil"}
            onkeydown={(e) => {
              if (e.key === "Enter") confirmName();
              if (e.key === "Escape") naming = null;
            }} />
          <span class="au-acts">
            <Button variant="primary" disabled={!nameInput.trim()} onclick={confirmName}>{naming === "save" ? "Enregistrer" : "Renommer"}</Button>
            <Button variant="ghost" onclick={() => (naming = null)}>Annuler</Button>
          </span>
        {:else}
          <Select class="au-grow" value={activeId ?? CUSTOM} options={profileOptions}
            onchange={(id) => { if (id !== CUSTOM) encoder.applyAudioPreset(id); }} aria-label="Profil audio" />
          <span class="au-acts">
            <Button variant="secondary" disabled={!!active} title={active ? "Ces règles sont déjà celles de ce profil" : undefined} onclick={() => startNaming("save")}>Enregistrer comme profil…</Button>
            <Button variant="ghost" aria-label="Renommer ou supprimer le profil" title={active?.builtin ? "Un profil intégré ne se modifie pas" : "Renommer ou supprimer le profil"} disabled={!active || active.builtin} aria-haspopup="menu" aria-expanded={!!menu} onclick={openMenu}>
              <Ellipsis class="ico" />
            </Button>
          </span>
        {/if}
      </div>
    </div>
    <div class="au-cell">
      <span class="au-lbl">Débit des pistes converties</span>
      <div class="au-line" title={anyReencode ? undefined : "Aucun format n'est converti"}>
        <Select class="au-grow" options={BITRATES} value={audioBitrate} onchange={(v) => encoder.setAudioBitrate(v)} aria-label="Débit des pistes converties" disabled={!anyReencode} />
      </div>
    </div>
  </section>

  <StatStrip items={cells} label="Règles et effet" value={cell} onpick={(id) => (cell = id)}>
    {#if cell === "rules"}
      <AudioCodecTable {sources} {use} rules={audioCodecRules} {container} bitrate={audioBitrate} onaction={setAction} ontarget={setTarget} />
      {#if container === "mp4"}<p class="au-foot">OPUS n'existe pas en MP4 : il n'est proposé qu'avec MKV.</p>{/if}
    {:else}
      <AudioEffect files={ready} />
    {/if}
  </StatStrip>
</SettingPage>

{#if menu && active && !active.builtin}
  <Menu x={menu.x} y={menu.y} label="Actions du profil audio" onclose={() => (menu = null)}>
    <MenuItem onclick={() => startNaming("rename")}>Renommer « {active.label} »…</MenuItem>
    <MenuItem danger onclick={removeActive}>Supprimer « {active.label} »</MenuItem>
  </Menu>
{/if}

<style>
  /* Deux cases égales, séparées par un filet (même dessin que StatStrip). */
  .au-top {
    display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1px; overflow: hidden;
    background: var(--color-border); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .au-cell { min-width: 0; padding: var(--sp-5) var(--sp-6) var(--sp-6); background: var(--color-layer-1); }
  .au-lbl { font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .au-line { display: flex; gap: var(--sp-4); margin-top: var(--sp-3); }
  .au-line :global(.au-grow) { flex: 1 1 0; width: auto; min-width: 0; }
  /* Même largeur pour « Enregistrer comme profil… » et pour la saisie d'un nom : la liste ne bouge pas. */
  .au-acts { flex: none; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--sp-3); width: calc(var(--ctl-h-lg) * 6); }
  .au-foot { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  @container win (max-width: 760px) { .au-top { grid-template-columns: minmax(0, 1fr); } }
</style>

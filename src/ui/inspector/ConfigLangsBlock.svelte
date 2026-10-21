<!--
  ConfigLangsBlock — bloc « Langues à conserver » de Configuration multi (lot C4b).
  · Conserver (défaut) : résumé en lecture seule, par type de piste (« fre, eng (2 langues, 3 fichiers) »).
    Aucune interaction, aucun UND (l'utilisateur n'a pas exprimé l'intention de modifier les pistes sans langue).
  · Forcer : chips de langues (fréquence décroissante puis alphabétique ; au-delà de 8, les 6 premières + « + N autres »),
    « Tout sélectionner / désélectionner », et sous chaque type l'assignation GROUPÉE d'une langue aux pistes sans
    langue (extension du mono, qui reste piste par piste).
  Aucune écriture : tout remonte par callbacks vers le brouillon de ConfigurationTab.
-->
<script lang="ts">
  import { Button, Note, Segmented } from "$components/base";
  import LangChip from "./LangChip.svelte";
  import {
    forcedLangsText, langsSummary, undCounterText, visibleLangs,
    COLLAPSE_ABOVE, type AvailableLang, type LangKind, type LangsAggregate,
  } from "$lib/inspector/configModel";

  type Mode = "keep" | "force";

  interface Props {
    mode: Mode;
    onModeChange: (mode: Mode) => void;
    /** Mode Conserver : langues actuelles agrégées. */
    audio: LangsAggregate;
    subs: LangsAggregate;
    /** Mode Forcer : langues proposées et langues retenues. */
    availableAudio: AvailableLang[];
    availableSubs: AvailableLang[];
    selectedAudio: string[];
    selectedSubs: string[];
    onAudioChange: (codes: string[]) => void;
    onSubsChange: (codes: string[]) => void;
    /** UND groupé (Forcer) : pistes concernées, langue choisie (null = ne pas assigner), langues assignables [code, nom]. */
    undAudioCount: number;
    undSubsCount: number;
    undAudioLang: string | null;
    undSubsLang: string | null;
    undLangOptions: readonly (readonly [string, string])[];
    onUndAudioChange: (code: string | null) => void;
    onUndSubsChange: (code: string | null) => void;
    /** Nom complet d'une langue (infobulle), undefined si inconnue. */
    langName: (code: string) => string | undefined;
  }

  let {
    mode, onModeChange, audio, subs, availableAudio, availableSubs, selectedAudio, selectedSubs,
    onAudioChange, onSubsChange, undAudioCount, undSubsCount, undAudioLang, undSubsLang, undLangOptions,
    onUndAudioChange, onUndSubsChange, langName,
  }: Props = $props();

  const MODE_OPTIONS = [
    { id: "keep", label: "Conserver par fichier" },
    { id: "force", label: "Forcer" },
  ] as const;
  const NO_UND = "";

  let expanded = $state<Record<LangKind, boolean>>({ audio: false, subtitle: false });

  const groups = $derived({
    audio: {
      title: "Audio", noTrack: "Aucune piste audio", agg: audio, available: availableAudio, selected: selectedAudio,
      change: onAudioChange, undCount: undAudioCount, undLang: undAudioLang, undChange: onUndAudioChange,
      undLabel: "Pistes audio sans langue", undNone: "Aucune piste audio sans langue dans la sélection",
    },
    subtitle: {
      title: "Sous-titres", noTrack: "Aucun sous-titre", agg: subs, available: availableSubs, selected: selectedSubs,
      change: onSubsChange, undCount: undSubsCount, undLang: undSubsLang, undChange: onUndSubsChange,
      undLabel: "Sous-titres sans langue", undNone: "Aucun sous-titre sans langue dans la sélection",
    },
  });

  function toggle(kind: LangKind, code: string) {
    const g = groups[kind];
    g.change(g.selected.includes(code) ? g.selected.filter((c) => c !== code) : [...g.selected, code]);
  }
  function toggleAll(kind: LangKind) {
    const g = groups[kind];
    const all = g.available.map((a) => a.code);
    g.change(all.every((c) => g.selected.includes(c)) ? [] : all);
  }
  const allSelected = (kind: LangKind) => {
    const g = groups[kind];
    return g.available.length > 0 && g.available.every((a) => g.selected.includes(a.code));
  };
  const fullName = (code: string) => `${langName(code) ?? code.toUpperCase()} (${code.toUpperCase()})`;
</script>

{#snippet keepLine(title: string, kind: LangKind)}
  {@const s = langsSummary(groups[kind].agg, groups[kind].noTrack)}
  <div class="flex gap-3" title={s.title}>
    <span class="w-24 shrink-0 text-subtext text-meta">{title}</span>
    <span class={["min-w-0 break-words text-body select-text", s.muted ? "text-subtext" : "text-text"]}>{s.text}</span>
  </div>
{/snippet}

{#snippet forceGroup(kind: LangKind)}
  {@const g = groups[kind]}
  {@const vis = visibleLangs(g.available, new Set(g.selected), expanded[kind])}
  <div class="flex flex-col gap-2">
    <div class="flex items-center justify-between gap-2">
      <span class="text-text text-body">{g.title}</span>
      {#if g.available.length > 0}
        <Button size="sm" variant="ghost" onclick={() => toggleAll(kind)}>
          {allSelected(kind) ? "Tout désélectionner" : "Tout sélectionner"}
        </Button>
      {/if}
    </div>

    {#if g.available.length === 0}
      <p class="text-subtext text-meta">{g.noTrack}</p>
    {:else}
      <div class="flex flex-wrap gap-1">
        {#each vis.shown as a (a.code)}
          <LangChip code={a.code} label={langName(a.code)} active={g.selected.includes(a.code)} onClick={() => toggle(kind, a.code)} />
        {/each}
        {#if vis.hidden > 0}
          <Button size="sm" variant="ghost" onclick={() => (expanded[kind] = true)}>+ {vis.hidden} autre{vis.hidden > 1 ? "s" : ""}</Button>
        {:else if expanded[kind] && g.available.length > COLLAPSE_ABOVE}
          <Button size="sm" variant="ghost" onclick={() => (expanded[kind] = false)}>Réduire</Button>
        {/if}
      </div>
      <span class="min-w-0 truncate text-subtext text-meta" title={forcedLangsText(g.selected).title}>
        Conservées : {forcedLangsText(g.selected).text}
      </span>
    {/if}

    <div class="flex flex-col gap-1">
      <span class="text-subtext text-meta">{g.undLabel} →</span>
      <select
        class="ctl-input ctl-input--sm w-full"
        aria-label="{g.undLabel} : langue à assigner"
        disabled={g.undCount === 0}
        value={g.undLang ?? NO_UND}
        onchange={(e) => g.undChange((e.currentTarget as HTMLSelectElement).value || null)}
      >
        <option value={NO_UND}>— ne pas assigner —</option>
        {#each undLangOptions as [code, name] (code)}
          <option value={code}>{name} ({code.toUpperCase()})</option>
        {/each}
      </select>
      {#if g.undCount === 0}
        <span class="text-subtext text-meta">{g.undNone}</span>
      {:else if g.undLang}
        <span class="text-subtext text-meta">{undCounterText(kind, g.undCount, fullName(g.undLang))}</span>
        {#if !g.selected.includes(g.undLang)}
          <Note>{fullName(g.undLang)} n'est pas dans les langues conservées : ces pistes ne seront pas gardées.</Note>
        {/if}
      {/if}
    </div>
  </div>
{/snippet}

<section class="flex flex-col gap-2">
  <h3 class="text-subtext text-meta">Langues à conserver</h3>
  <Segmented label="Langues à conserver" options={MODE_OPTIONS} value={mode} onchange={(id) => onModeChange(id)} />

  {#if mode === "keep"}
    {@render keepLine("Audio", "audio")}
    {@render keepLine("Sous-titres", "subtitle")}
  {:else}
    <div class="flex flex-col gap-4">
      {@render forceGroup("audio")}
      {@render forceGroup("subtitle")}
    </div>
  {/if}
</section>

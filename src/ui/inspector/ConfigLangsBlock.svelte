<!--
  ConfigLangsBlock — « Langues à garder » pour plusieurs fichiers.
  « Selon chaque fichier » : les langues actuelles, en lecture seule (et d'où elles viennent quand des règles de pistes sont actives).
  « Les mêmes partout » : des cases par langue (les plus fréquentes d'abord ; au-delà de 8, les 6 premières puis « 3 autres ») et, s'il y
  a des pistes sans langue, celle à leur donner. Aucune écriture : tout remonte par callbacks vers le brouillon de ConfigurationTab.
-->
<script lang="ts">
  import { Button, Segmented, Select } from "#components/base";
  import { ASSIGNABLE_LANGS } from "#components/menus/fileContext/contextHelpers";
  import { LANG_NAMES } from "#lib/stores/naming";
  import { langsSummary, undCounterText, visibleLangs, type AvailableLang, type LangKind, type LangsAggregate } from "#lib/inspector/configModel";
  import ConfigRow from "./ConfigRow.svelte";
  import ConfigSection from "./ConfigSection.svelte";

  type Mode = "keep" | "force";

  interface Props {
    mode: Mode;
    onModeChange: (mode: Mode) => void;
    /** Langues actuelles, tous fichiers réunis. */
    audio: LangsAggregate;
    subs: LangsAggregate;
    /** « Les mêmes partout » : langues proposées et langues retenues. */
    availableAudio: AvailableLang[];
    availableSubs: AvailableLang[];
    selectedAudio: string[];
    selectedSubs: string[];
    onAudioChange: (codes: string[]) => void;
    onSubsChange: (codes: string[]) => void;
    /** Pistes sans langue : combien, et la langue à leur donner (null = ne rien changer). */
    undAudioCount: number;
    undSubsCount: number;
    undAudioLang: string | null;
    undSubsLang: string | null;
    onUndAudioChange: (code: string | null) => void;
    onUndSubsChange: (code: string | null) => void;
    /** Origine des sélections (règle de pistes, choix manuel, globale) ; vide = non affichée. */
    audioOrigin?: string;
    subsOrigin?: string;
  }

  let {
    mode, onModeChange, audio, subs, availableAudio, availableSubs, selectedAudio, selectedSubs, onAudioChange, onSubsChange,
    undAudioCount, undSubsCount, undAudioLang, undSubsLang, onUndAudioChange, onUndSubsChange, audioOrigin = "", subsOrigin = "",
  }: Props = $props();

  const MODES = [{ id: "keep", label: "Selon chaque fichier" }, { id: "force", label: "Les mêmes partout" }] as const;

  let expanded = $state<Record<LangKind, boolean>>({ audio: false, subtitle: false });

  const groups = $derived([
    {
      kind: "audio" as LangKind, title: "Audio", none: "Aucune piste audio", agg: audio, origin: audioOrigin, available: availableAudio, selected: selectedAudio,
      change: onAudioChange, undCount: undAudioCount, undLang: undAudioLang, undChange: onUndAudioChange,
    },
    {
      kind: "subtitle" as LangKind, title: "Sous-titres", none: "Aucun sous-titre", agg: subs, origin: subsOrigin, available: availableSubs, selected: selectedSubs,
      change: onSubsChange, undCount: undSubsCount, undLang: undSubsLang, undChange: onUndSubsChange,
    },
  ]);
  const name = (code: string) => LANG_NAMES[code] ?? code.toUpperCase();
  function current(agg: LangsAggregate, none: string) {
    return agg.codes.length > 0 ? agg.codes.map(name).join(", ") : langsSummary(agg, none).text;
  }
  const UND_OPTIONS = [{ value: "", label: "Ne rien changer" }, ...ASSIGNABLE_LANGS.map(([code, label]) => ({ value: code as string, label: label as string }))];
</script>

<ConfigSection title="Langues à garder" flush>
  <ConfigRow label="Choix" control>
    <Segmented compact label="Langues à garder" options={MODES} value={mode} onchange={(id) => onModeChange(id)} />
  </ConfigRow>
  {#each groups as g (g.kind)}
    {#if mode === "keep"}
      <ConfigRow label={g.title} value={[current(g.agg, g.none), g.origin && `(${g.origin})`].filter(Boolean).join(" ")} muted={g.agg.codes.length === 0} />
    {:else}
      {@const vis = visibleLangs(g.available, new Set(g.selected), expanded[g.kind])}
      <ConfigRow label={g.title}>
        {#if g.available.length === 0}<span class="lg-n">{g.none}</span>{:else}
          <span class="lg">
            {#each vis.shown as a (a.code)}
              <label title={a.frequency > 1 ? `Dans ${a.frequency} fichiers` : "Dans 1 fichier"}>
                <input type="checkbox" checked={g.selected.includes(a.code)}
                  onchange={() => g.change(g.selected.includes(a.code) ? g.selected.filter((c) => c !== a.code) : [...g.selected, a.code])} />{name(a.code)}
              </label>
            {/each}
            {#if vis.hidden > 0}<Button size="sm" variant="ghost" onclick={() => (expanded[g.kind] = true)}>{vis.hidden} autre{vis.hidden > 1 ? "s" : ""}</Button>{/if}
          </span>
        {/if}
      </ConfigRow>
      {#if g.undCount > 0}
        <ConfigRow label="Sans langue" control>
          <Select size="md" class="w-full" aria-label="Langue à donner aux pistes sans langue ({g.title.toLowerCase()})" value={g.undLang ?? ""} onchange={(v) => g.undChange(v || null)} options={UND_OPTIONS} />
        </ConfigRow>
        <ConfigRow label="">
          <span class={["lg-n", g.undLang && !g.selected.includes(g.undLang) && "lg-n--warn"]}>
            {#if !g.undLang}{g.undCount} piste{g.undCount > 1 ? "s" : ""} concernée{g.undCount > 1 ? "s" : ""}
            {:else if g.selected.includes(g.undLang)}{undCounterText(g.kind, g.undCount, name(g.undLang))}
            {:else}{name(g.undLang)} n'est pas dans les langues à garder : ces pistes seront retirées.{/if}
          </span>
        </ConfigRow>
      {/if}
    {/if}
  {/each}
</ConfigSection>

<style>
  .lg { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-6); }
  .lg label { display: inline-flex; align-items: center; gap: var(--sp-3); min-height: var(--ctl-h-sm); font-size: var(--fs-sm); color: var(--color-text); }
  .lg input { width: 16px; height: 16px; margin: 0; accent-color: var(--color-accent-fill); }
  .lg-n { font-size: var(--fs-xs); color: var(--color-subtext); }
  .lg-n--warn { color: var(--color-warning); }
</style>

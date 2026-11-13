<!--
  SubtitleFileForm — langue, titre, Forcé / SDH et dossier d'enregistrement d'un sous-titre calé (panneau du calage).
  Même logique que l'ancien pied de fenêtre (`SyncFooter`) : le titre suit la langue et les drapeaux tant qu'il n'a pas
  été modifié à la main ; « Autre » ouvre un code de langue sur 3 lettres. Les boutons sont dans la barre de tête.
-->
<script lang="ts">
  import { Field, Select, Switch } from "#components/base";
  import { LANG_NAMES } from "#lib/stores/naming";
  import { defaultSubTitle } from "#lib/stores/files/externalSub";
  import { LANG_QUICK, normalizeLangCode } from "#lib/subtitles/syncModel";
  import type { SaveOutputPath } from "#lib/subtitles/saveModel";

  let {
    lang = $bindable(), title = $bindable(), forced = $bindable(), sdh = $bindable(), outputPath = $bindable(),
    customDir, outputDir, onpickdir,
  }: {
    lang: string;
    title: string;
    forced: boolean;
    sdh: boolean;
    outputPath: SaveOutputPath;
    customDir: string;
    /** Dossier de sortie configuré (vide = destination indisponible). */
    outputDir: string;
    onpickdir: () => Promise<boolean>;
  } = $props();

  let titleTouched = $state(false);
  let other = $state(false);
  let otherText = $state("");

  const quick = (c: string) => (LANG_QUICK as readonly string[]).includes(c);
  const langOptions = [...LANG_QUICK.map((c) => ({ value: c as string, label: LANG_NAMES[c] ?? c.toUpperCase() })), { value: "other", label: "Autre…" }];
  const langValue = $derived(other || !quick(lang) ? "other" : lang);

  function syncTitle() { if (!titleTouched) title = defaultSubTitle(lang, { forced, sdh }); }
  function pickLang(id: string | null) {
    if (!id) return;
    if (id === "other") { other = true; otherText = quick(lang) ? "" : lang; return; }
    other = false;
    lang = id;
    syncTitle();
  }
  function onOther(v: string) {
    otherText = v;
    const code = normalizeLangCode(v);
    if (code) { lang = code; syncTitle(); }
  }

  const destOptions = $derived([
    { value: "next-to-video", label: "À côté de la vidéo" },
    ...(outputDir ? [{ value: "output-folder", label: "Dossier de sortie" }] : []),
    { value: "custom", label: "Choisir un dossier…" },
  ]);
  async function pickDest(id: string | null) {
    if (!id) return;
    if (id === "custom") { if (await onpickdir()) outputPath = "custom"; return; }
    outputPath = id as SaveOutputPath;
  }
  const destHint = $derived(outputPath === "output-folder" ? outputDir : outputPath === "custom" ? customDir : "");
</script>

<div class="sf">
  <div class="sf-row">
    <span class="sf-lbl">Langue</span>
    <Select size="sm" class="sf-ctl" aria-label="Langue de la piste" value={langValue} options={langOptions} onchange={pickLang} />
  </div>
  {#if langValue === "other"}
    <div class="sf-row">
      <span class="sf-lbl">Code</span>
      <Field mono size="sm" class="sf-ctl" maxlength={3} placeholder="por" aria-label="Code de langue sur 3 lettres"
        invalid={otherText !== "" && normalizeLangCode(otherText) === null}
        value={otherText} oninput={(e) => onOther(e.currentTarget.value)} />
    </div>
  {/if}
  <div class="sf-row">
    <span class="sf-lbl">Titre</span>
    <Field size="sm" class="sf-ctl" placeholder="Sans titre" aria-label="Titre de la piste" bind:value={title} oninput={() => (titleTouched = true)} />
  </div>
  <div class="sf-row"><span class="sf-lbl">Forcé</span><Switch checked={forced} label="Forcé" onchange={(v) => { forced = v; syncTitle(); }} /></div>
  <div class="sf-row"><span class="sf-lbl">SDH</span><Switch checked={sdh} label="Malentendants (SDH)" onchange={(v) => { sdh = v; syncTitle(); }} /></div>
  <div class="sf-row">
    <span class="sf-lbl">Dossier</span>
    <Select size="sm" class="sf-ctl" aria-label="Dossier d'enregistrement" value={outputPath} options={destOptions} onchange={pickDest} />
  </div>
  {#if destHint}<p class="sf-hint" title={destHint}>{destHint}</p>{/if}
</div>

<style>
  .sf { display: flex; flex-direction: column; gap: var(--sp-3); }
  .sf-row { display: flex; align-items: center; gap: var(--sp-4); min-height: var(--ctl-h-sm); }
  .sf-lbl { flex: none; width: 5rem; font-size: var(--fs-xs); color: var(--color-subtext); }
  .sf-row :global(.sf-ctl) { flex: 1 1 0; min-width: 0; }
  .sf-hint { margin: 0 0 0 calc(5rem + var(--sp-4)); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>

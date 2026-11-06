<!--
  SyncFooter — pied de la modale : langue, titre de la piste, drapeaux Forcé / SDH et boutons.
  Même logique que `ExternalSubModal` : le titre suit la langue et les drapeaux tant qu'il n'a pas été modifié à la main.
  « Enregistrer » écrit le SRT calé sur le disque (destination au choix, `onsave`) ; « Ajouter au fichier » passe par
  le flux existant, branché dans la modale (`onadd`).
-->
<script lang="ts">
  import { Button, Field, Note, Segmented, Switch } from "#components/base";
  import { LANG_NAMES } from "#lib/stores/naming";
  import { defaultSubTitle } from "#lib/stores/files/externalSub";
  import { LANG_QUICK, normalizeLangCode } from "#lib/subtitles/syncModel";
  import type { SaveOutputPath } from "#lib/subtitles/saveModel";

  interface Props {
    lang: string;
    title: string;
    forced: boolean;
    sdh: boolean;
    /** « Ajouter au fichier » possible (calage exprimable en décalage, SRT disponible, pas déjà ajouté). */
    canAdd: boolean;
    /** Destination de « Enregistrer ». */
    outputPath: SaveOutputPath;
    /** Dossier choisi (destination « custom »). */
    customDir: string;
    /** Dossier de sortie configuré (vide = destination indisponible). */
    outputDir: string;
    saving: boolean;
    /** Ouvre le dialogue natif de choix de dossier ; `false` si annulé. */
    onpickdir: () => Promise<boolean>;
    /** Pourquoi l'ajout est impossible (affiché sous les boutons), sinon `null`. */
    addBlockedReason: string | null;
    oncancel: () => void;
    onadd: () => void;
    onsave: () => void;
  }

  let {
    lang = $bindable(),
    title = $bindable(),
    forced = $bindable(),
    sdh = $bindable(),
    canAdd,
    outputPath = $bindable(),
    customDir,
    outputDir,
    saving,
    onpickdir,
    addBlockedReason,
    oncancel,
    onadd,
    onsave,
  }: Props = $props();

  let titleTouched = $state(false);
  let other = $state(false);
  let otherText = $state("");

  const quick = LANG_QUICK.map((c) => ({ id: c as string, label: LANG_NAMES[c] ?? c.toUpperCase() }));
  const options = [...quick, { id: "other", label: "Autre" }];
  const segValue = $derived(other || !(LANG_QUICK as readonly string[]).includes(lang) ? "other" : lang);

  function syncTitle() {
    if (!titleTouched) title = defaultSubTitle(lang, { forced, sdh });
  }

  function pickLang(id: string) {
    if (id === "other") {
      other = true;
      otherText = (LANG_QUICK as readonly string[]).includes(lang) ? "" : lang;
      return;
    }
    other = false;
    lang = id;
    syncTitle();
  }

  const destOptions = $derived([
    { id: "next-to-video", label: "À côté de la vidéo" },
    ...(outputDir ? [{ id: "output-folder", label: "Dossier de sortie" }] : []),
    { id: "custom", label: "Choisir un dossier…" },
  ]);

  async function pickDest(id: string) {
    if (id === "custom") {
      if (await onpickdir()) outputPath = "custom";
      return;
    }
    outputPath = id as SaveOutputPath;
  }

  const destHint = $derived(outputPath === "output-folder" ? outputDir : outputPath === "custom" ? customDir : "");

  function onOther(v: string) {
    otherText = v;
    const code = normalizeLangCode(v);
    if (code) {
      lang = code;
      syncTitle();
    }
  }
</script>

<div class="foot">
  <div class="row">
    <div class="f">
      <span class="lbl">Langue de la piste</span>
      <Segmented label="Langue de la piste" compact options={options} value={segValue} onchange={pickLang} />
    </div>
    {#if segValue === "other"}
      <div class="f">
        <span class="lbl">Code (3 lettres)</span>
        <Field mono size="sm" class="w-20" maxlength={3} placeholder="por" aria-label="Code de langue sur 3 lettres"
          invalid={otherText !== "" && normalizeLangCode(otherText) === null}
          value={otherText} oninput={(e) => onOther(e.currentTarget.value)} />
      </div>
    {/if}
  </div>

  <div class="row">
    <label class="f f--grow">
      <span class="lbl">Titre de la piste</span>
      <Field size="sm" placeholder="Sans titre" bind:value={title} oninput={() => (titleTouched = true)} />
    </label>
    <div class="flags">
      <label class="chk"><Switch checked={forced} label="Forcé" onchange={(v) => { forced = v; syncTitle(); }} /> Forcé</label>
      <label class="chk"><Switch checked={sdh} label="Malentendants (SDH)" onchange={(v) => { sdh = v; syncTitle(); }} /> Malentendants (SDH)</label>
    </div>
  </div>

  <div class="row">
    <div class="f">
      <span class="lbl">Dossier d'enregistrement</span>
      <Segmented label="Dossier d'enregistrement" compact options={destOptions} value={outputPath} onchange={pickDest} />
    </div>
    {#if destHint}<span class="hint" title={destHint}>{destHint}</span>{/if}
  </div>

  {#if addBlockedReason}<Note tone="warn">{addBlockedReason}</Note>{/if}

  <div class="btns">
    <Button variant="secondary" onclick={oncancel}>Annuler</Button>
    <Button variant="secondary" disabled={saving} onclick={onsave} title="Enregistrer le sous-titre calé (Ctrl+S)">Enregistrer</Button>
    <Button variant="primary" disabled={!canAdd} onclick={onadd} title="Ajouter au fichier (Ctrl+Entrée)">Ajouter au fichier</Button>
  </div>
</div>

<style>
  /* Jetons --sp-N : sp-4 = 8 px, sp-5 = 12 px, sp-6 = 16 px (les anciens repli ne s'appliquaient jamais). */
  .foot { width: 100%; display: flex; flex-direction: column; gap: var(--sp-4); }
  .row { display: flex; flex-wrap: wrap; align-items: end; gap: var(--sp-5); }
  /* Interrupteurs : groupe à part, aligné sur la hauteur du champ voisin, avec un vrai écart entre les deux. */
  .flags { display: flex; flex-wrap: wrap; align-items: center; column-gap: var(--sp-6); min-height: var(--ctl-h-sm); }
  .f { display: flex; flex-direction: column; gap: 2px; }
  .f--grow { flex: 1 1 200px; min-width: 0; }
  .lbl { font-size: var(--fs-xs); color: var(--color-subtext); }
  .chk { display: inline-flex; align-items: center; gap: var(--sp-4); font-size: var(--fs-sm); color: var(--color-text); }
  .hint { min-width: 0; flex: 1 1 160px; font-size: var(--fs-xs); color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .btns { display: flex; justify-content: flex-end; gap: var(--sp-4); }
</style>

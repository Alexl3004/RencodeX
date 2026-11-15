<!--
  StyleEditor — styles du sous-titre (panneau du calage, direction Studio).
  - SRT : pas de style ; choisir un préréglage le convertit en ASS (style « Default »), enregistré ensuite en `.ass`.
  - ASS : liste des styles du fichier (nombre de répliques), ajout (copie), renommage, suppression, préréglages, et
    réglages du style choisi (StyleFields).
  Tout passe par le store (annulable, Ctrl+Z) ; l'aperçu sur la vidéo suit en direct. Logique : #lib/subtitles/assModel.
  `mp4` : la sortie est en MP4 (mov_text ne garde pas les styles) → avertissement.
-->
<script lang="ts">
  import { untrack } from "svelte";
  import { Button, Field, Note, Select } from "#components/base";
  import { Copy, Pencil, Trash2 } from "@lucide/svelte";
  import type { SyncStore } from "#lib/subtitles/syncStore.svelte";
  import { STYLE_PRESETS, playResY, styleUsage } from "#lib/subtitles/assModel";
  import StyleFields from "./StyleFields.svelte";

  let { sync, mp4 = false }: { sync: SyncStore; mp4?: boolean } = $props();

  const styles = $derived(sync.originalTrack.ass?.styles ?? []);
  const usage = $derived(styleUsage(sync.originalTrack));
  /** Style édité : celui de la réplique sélectionnée au départ, sinon le premier. */
  let current = $state(untrack(() => {
    const i = sync.selectedCueIndex;
    return (i !== null ? sync.originalTrack.cues[i]?.ass?.style : undefined) ?? "Default";
  }));
  const style = $derived(styles.find((s) => s.name === current) ?? styles[0] ?? null);
  const styleOptions = $derived(styles.map((s) => ({ value: s.name, label: `${s.name} · ${usage.get(s.name) ?? 0}` })));

  let message = $state<string | null>(null);
  let renaming = $state(false);
  let renameDraft = $state("");

  function add() {
    const r = sync.addStyle(style?.name);
    if ("error" in r) message = r.error;
    else { current = r.name; message = null; }
  }
  function startRename() {
    if (!style) return;
    renameDraft = style.name;
    renaming = true;
  }
  function commitRename() {
    if (!style || !renaming) return;
    renaming = false;
    const to = renameDraft.trim();
    if (!to || to === style.name) return;
    message = sync.renameStyle(style.name, to);
    if (!message) current = to;
  }
  function remove() {
    if (!style) return;
    const name = style.name;
    message = sync.deleteStyle(name);
    if (!message) current = styles.find((s) => s.name !== name)?.name ?? "Default";
  }
</script>

<div class="se">
  {#if !sync.styled}
    <p class="se-text">Ce sous-titre est en SRT, sans style. Choisir un style le convertit en ASS : il sera enregistré en <span class="mono">.ass</span> et ajouté au fichier tel quel.</p>
    <div class="se-presets">
      {#each STYLE_PRESETS as p (p.id)}
        <Button size="sm" variant="secondary" onclick={() => (message = sync.convertToAss(p.id))}>{p.label}</Button>
      {/each}
    </div>
  {:else if style}
    <div class="se-head">
      {#if renaming}
        <Field
          size="sm"
          aria-label="Nouveau nom du style"
          bind:value={renameDraft}
          onblur={commitRename}
          onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); commitRename(); } else if (e.key === "Escape") { e.preventDefault(); renaming = false; } }}
        />
      {:else}
        <Select size="sm" class="se-pick" aria-label="Style à modifier" value={style.name} options={styleOptions} onchange={(v) => { current = v; message = null; }} />
      {/if}
      <Button size="sm" variant="ghost" aria-label="Nouveau style (copie de celui-ci)" title="Nouveau style (copie de celui-ci)" onclick={add}><Copy class="ico" aria-hidden="true" /></Button>
      <Button size="sm" variant="ghost" aria-label="Renommer le style" title="Renommer" onclick={startRename}><Pencil class="ico" aria-hidden="true" /></Button>
      <Button size="sm" variant="ghost" aria-label="Supprimer le style" title={styles.length <= 1 ? "Il faut garder au moins un style" : "Supprimer (ses répliques passent au premier style)"} disabled={styles.length <= 1} onclick={remove}><Trash2 class="ico" aria-hidden="true" /></Button>
    </div>

    <div class="se-presets" role="group" aria-label="Préréglages">
      {#each STYLE_PRESETS as p (p.id)}
        <Button size="sm" variant="ghost" title={`Appliquer « ${p.label} » au style ${style.name}`} onclick={() => (message = sync.applyPreset(style.name, p.id))}>{p.label}</Button>
      {/each}
    </div>

    <StyleFields {style} onchange={(patch) => (message = sync.updateStyle(style.name, patch))} />

    {#if message}<Note tone="warn">{message}</Note>{/if}
    {#if mp4}
      <Note tone="warn">La sortie est en MP4 : les sous-titres y sont en mov_text, sans style. Encodez en MKV pour garder les styles.</Note>
    {/if}
    <p class="se-help">Tailles en pixels d'une image de {playResY(sync.originalTrack)} lignes. Préférez une police courante : une police absente du lecteur est remplacée.</p>
  {/if}
</div>

<style>
  .se { display: flex; flex-direction: column; gap: var(--sp-3); }
  .se-text, .se-help { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .se-help { color: var(--color-subtext2); }
  .se-head { display: flex; align-items: center; gap: var(--sp-2); }
  .se-head :global(.se-pick), .se-head :global(input.ctl-input) { flex: 1 1 auto; min-width: 0; }
  .se-presets { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
</style>

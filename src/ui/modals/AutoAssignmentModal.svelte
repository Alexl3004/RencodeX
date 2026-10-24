<!--
  AutoAssignmentModal — « Attribution automatique des presets » (lot 4) : accès détaillé, en complément du sous-menu
  Encodage › Presets › Attribution automatique ▸ (bascule rapide).
  Aucune logique d'attribution ici : le mode passe par `encoder.setAssignMode` (qui réapplique les presets
  automatiques), le lien par `openPresetsSection` — exactement comme le sous-menu. Pas de « Enregistrer » : tout est immédiat.
-->
<script lang="ts">
  import { Sparkles } from "@lucide/svelte";
  import { Badge, Button, Modal, SettingGroup } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { openPresetsSection } from "#lib/stores/app/presetsCreate";
  import type { AssignMode } from "#lib/stores/app/presetsMenuModel";
  import {
    AUTO_ASSIGN_MODAL_TITLE, buildAssignChoices, detailAnchor, summarizeAssignment,
  } from "#lib/stores/app/autoAssignModalModel";

  let { onclose }: { onclose: () => void } = $props();

  let mode = $derived(encoder.assignMode as AssignMode);
  let choices = $derived(buildAssignChoices(mode));
  let summary = $derived(summarizeAssignment(mode, encoder.contentProfiles, encoder.autoPresetRules));

  /** Changement immédiat ; mode déjà actif : rien à rejouer. */
  function pick(m: AssignMode) {
    if (m !== encoder.assignMode) encoder.setAssignMode(m);
  }

  /** Ferme la modale (elle masquerait la fenêtre), puis ouvre Préréglages sur la section du mode actif. */
  async function openDetails() {
    const anchor = detailAnchor(mode);
    onclose();
    await openPresetsSection(windows, anchor);
  }
</script>

<Modal title={AUTO_ASSIGN_MODAL_TITLE} icon={Sparkles} size="sm" {onclose} initialFocus="input:checked">
  <div class="aa">
    <SettingGroup title="Mode" padded>
      <fieldset class="modes" disabled={encoder.encoding}>
        <legend class="sr-only">Mode d'attribution</legend>
        {#each choices as c (c.mode)}
          <label class="mode" class:mode--on={c.checked}>
            <input type="radio" name="assign-mode" value={c.mode} checked={c.checked} onchange={() => pick(c.mode)} />
            <span class="mode-text"><span class="mode-label">{c.label}</span><span class="mode-hint">{c.hint}</span></span>
          </label>
        {/each}
      </fieldset>
    </SettingGroup>

    <SettingGroup title="Aperçu" padded>
      <p class="preview" aria-live="polite">
        <Badge tone={summary.mode === "none" ? "muted" : "on"}>{summary.modeLabel}</Badge>
        <span>{summary.detail}</span>
      </p>
    </SettingGroup>

    <SettingGroup title="Configurer" padded>
      <Button variant="secondary" onclick={openDetails}>Ouvrir les réglages détaillés</Button>
    </SettingGroup>
  </div>

  {#snippet footer()}
    <Button variant="primary" onclick={onclose}>Fermer</Button>
  {/snippet}
</Modal>

<style>
  .aa { display: flex; flex-direction: column; gap: var(--sp-5); min-width: 0; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .modes { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; border: none; min-width: 0; }
  .mode {
    display: flex; align-items: flex-start; gap: 8px; padding: 6px 8px;
    border: 1px solid var(--color-border2); border-radius: var(--r-ctl); background: var(--color-field);
  }
  .mode:hover { border-color: var(--color-subtext2); }
  .mode--on { border-color: var(--color-accent); background: var(--color-muted); }
  .mode input { margin-top: 2px; accent-color: var(--color-accent); }
  .mode-text { display: flex; flex-direction: column; min-width: 0; }
  .mode-label { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .mode-hint { font-size: var(--fs-xs); color: var(--color-subtext); }
  .preview { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>

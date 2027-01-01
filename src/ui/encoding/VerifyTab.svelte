<!--
  VerifyTab — Encodage › Vérification des encodages. En-tête : ce qui se passera après chaque encodage. Deux onglets :
  « Contrôles » (le niveau, le sort des fichiers, les contrôles plus longs) et « Tous les critères » (sévérité de chacun).
  Un niveau n'est qu'un jeu de réglages par critère (voir encoding/verifyLevels.ts). Choisir la sévérité par défaut d'un
  critère efface son réglage (`setVerifyCheckOverride(ids, null)`).
-->
<script lang="ts">
  import { untrack } from "svelte";
  import { Button, EmptyState, Field, Note, Switch, Select } from "#components/base";
  import ServiceChoices from "#components/setting/service/ServiceChoices.svelte";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import ServicePage from "#components/setting/service/ServicePage.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import ServiceSteps from "#components/setting/service/ServiceSteps.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { verifyLevels } from "#lib/stores/app/verifyLevels.svelte";
  import { parseTolerance } from "#lib/stores/encoding/verify";
  import {
    VERIFY_COLUMNS, matchVerifyLevel, rowLevel, verifyCards, verifyCountsLabel, verifyHeadlineOf, verifyLevelOf, verifyOutcomesOf, verifyTrashCaution,
    type VerifyHeadlineInput, type VerifyRow,
  } from "#lib/stores/encoding/verifyLevels";
  import type { SizeGuardMode, SourceAction, VerifyCheckOverride } from "#lib/stores/types";
  import { SIZE_GUARD_OPTIONS } from "#lib/stores/encoding/sizeGuard";
  import { SOURCE_ACTION_OPTIONS, DEFAULT_SOURCE_MOVE_DIR } from "#lib/stores/encoding/sourceAction";
  import {
    QUALITY_OPTIONS, QUALITY_COST_WARNING, QUALITY_THRESHOLD_OPTIONS,
    defaultQualityThreshold, parseQualityThreshold,
  } from "#lib/stores/encoding/qualityMetric";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { verifyTab } from "#lib/ui/settingCells";
  import { VERIFY_TABS, type VerifyTabId } from "#lib/ui/windowTabs";
  import { fromSegments } from "#lib/ui/selectModel";
  import { FolderOpen, ShieldCheck } from "@lucide/svelte";

  let enabled = $derived(encoder.verifyEnabled);
  let overrides = $derived(encoder.verifyCheckOverrides);
  let level = $derived(verifyLevelOf(enabled, overrides));
  let cards = $derived(verifyCards(enabled, overrides, verifyLevels.savedCustom));

  let tab = $state<VerifyTabId>("checks");
  // Réglage choisi dans la palette ou la recherche : ouvre son onglet avant que l'espace n'y défile.
  $effect(() => {
    const p = windows.pendingAnchor;
    const id = p?.id === "encoding-verify" ? verifyTab(p.anchor) : null;
    if (id) untrack(() => { tab = id; });
  });
  const situation = $derived<VerifyHeadlineInput>({
    level, quality: encoder.qualityMetric, audioCheck: encoder.audioCheckEnabled, sizeGuard: encoder.sizeGuardMode,
    sourceAction: encoder.sourceAction, moveDir: encoder.sourceMoveDir.trim() || DEFAULT_SOURCE_MOVE_DIR,
  });
  const headline = $derived(verifyHeadlineOf(situation));
  const then = $derived(verifyOutcomesOf(situation));

  let tolSecs = $derived(encoder.verifyDurationTolSecs);
  let tolPct = $derived(encoder.verifyDurationTolPct);

  let sourceAction = $derived(encoder.sourceAction);
  let sourceMoveDir = $derived(encoder.sourceMoveDir);
  let sourceOption = $derived(SOURCE_ACTION_OPTIONS.find((o) => o.id === sourceAction));
  /** Sans vérification, l'original est toujours conservé : la liste le montre, le choix enregistré reviendra avec elle. */
  let sourceDesc = $derived(
    enabled ? sourceOption?.desc ?? ""
      : "Toujours conservé tant que rien n'est vérifié." + (sourceAction === "keep" ? "" : ` « ${sourceOption?.label} » reprendra avec une vérification.`),
  );
  let caution = $derived(verifyTrashCaution(level, overrides, sourceAction));

  let sizeGuard = $derived(encoder.sizeGuardMode);
  let sizeGuardDesc = $derived(SIZE_GUARD_OPTIONS.find((o) => o.id === sizeGuard)?.desc ?? "");
  /** La ligne parle du nouveau fichier, pas de « la sortie ». */
  const sizeOptions = fromSegments(SIZE_GUARD_OPTIONS.map((o) => (o.id === "discard" ? { ...o, label: "Le supprimer" } : o.id === "keep" ? { ...o, label: "Garder l'original" } : o)));

  let quality = $derived(encoder.qualityMetric);
  let qualityDesc = $derived(QUALITY_OPTIONS.find((o) => o.id === quality)?.desc ?? "");
  let thresholdMode = $derived(encoder.qualityThresholdMode);
  let thresholdDesc = $derived(QUALITY_THRESHOLD_OPTIONS.find((o) => o.id === thresholdMode)?.desc ?? "");
  let threshold = $derived(encoder.qualityThreshold);
  /** Seuil appliqué quand le champ est vide : celui de la métrique choisie. */
  let thresholdDefault = $derived(defaultQualityThreshold(quality));

  async function browseMoveDir() {
    try {
      const dialog = await import("@tauri-apps/plugin-dialog");
      const selected = await dialog.open({ directory: true });
      if (selected && typeof selected === "string") encoder.setSourceMoveDir(selected);
    } catch (e) {
      console.error("Plugin dialog non disponible", e);
    }
  }

  /** Saisie du seuil : vide = défaut de la métrique ; hors plage = ignorée, valeur courante remise. */
  function commitThreshold(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const v = parseQualityThreshold(input.value, quality);
    if (v === null) input.value = threshold === 0 ? "" : String(threshold);
    else encoder.setQualityThreshold(v);
  }
  /** Saisie invalide (vide, négative…) : on ignore et on remet la valeur courante dans le champ. */
  function commit(e: Event, apply: (v: number) => void, current: number) {
    const input = e.currentTarget as HTMLInputElement;
    const v = parseTolerance(input.value);
    if (v === null) input.value = String(current);
    else apply(v);
  }

  /* ── Critères ── */
  const LEVELS: readonly VerifyCheckOverride[] = ["failed", "warning", "off"];
  const LEVEL_LABEL: Record<VerifyCheckOverride, string> = { failed: "Échec", warning: "Avertir", off: "Ignorer" };

  /** La sévérité par défaut efface le réglage ; une autre l'enregistre. */
  function choose(r: VerifyRow, l: VerifyCheckOverride) {
    if (r.ids.length > 0) encoder.setVerifyCheckOverride(r.ids, l === r.severity ? null : l);
  }
  /** Flèches dans un groupe radio : choix précédent / suivant (en boucle), comme un groupe radio Windows. */
  function onRadioKey(e: KeyboardEvent, r: VerifyRow) {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const i = (LEVELS.indexOf(rowLevel(r, overrides)) + step + LEVELS.length) % LEVELS.length;
    choose(r, LEVELS[i]);
    (e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="radio"]')[i]?.focus();
  }
</script>

<ServicePage label="Vérification des encodages" tabs={VERIFY_TABS} {tab} ontab={(id) => (tab = id)} idPrefix="verify">
  {#snippet header()}
    <ServiceHeader title={headline.title} detail={headline.detail} color="var(--color-{enabled ? 'success' : 'subtext2'})">
      {#snippet mark()}<ShieldCheck class="ico" />{/snippet}
    </ServiceHeader>
  {/snippet}

  {#if tab === "checks"}
    <ServiceGrid cols="stack">
      <ServicePanel title="Ce qui se passera">
        <ServiceSteps label="Ce qui se passera" steps={[
          { label: "Tout va bien", value: then.good }, { label: "Un problème est trouvé", value: then.problem }, { label: "Plus lourd que l'original", value: then.heavier },
        ]} />
      </ServicePanel>
      <ServiceGrid>
        <ServicePanel title="Après chaque encodage" note="Le nouveau fichier est relu et comparé à l'original">
          <ServiceChoices label="Que vérifier après chaque encodage ?" value={level} onchange={(id) => verifyLevels.pick(id)}
            options={cards.map((c) => ({ id: c.id, label: c.label, desc: `${c.description} ${c.detail}.` }))} />
          <ServiceRow wrap label="Écart de durée accepté" detail="Le plus large des deux. 0 : ignoré." disabled={!enabled}>
            <label class="unit">
              <Field size="md" class="w-16" type="number" min="0" step="0.5" inputmode="decimal" disabled={!enabled}
                aria-label="Écart de durée accepté, en secondes" value={tolSecs}
                onchange={(e) => commit(e, (v) => encoder.setVerifyDurationTolSecs(v), tolSecs)} />
              <span>s</span>
            </label>
            <label class="unit">
              <Field size="md" class="w-16" type="number" min="0" step="0.1" inputmode="decimal" disabled={!enabled}
                aria-label="Écart de durée accepté, en pourcentage de l'original" value={tolPct}
                onchange={(e) => commit(e, (v) => encoder.setVerifyDurationTolPct(v), tolPct)} />
              <span>%</span>
            </label>
          </ServiceRow>
        </ServicePanel>

        <ServicePanel title="Suites et contrôles plus longs" note="Les deux derniers contrôles rallongent chaque fichier">
          <ServiceRow wrap label="Fichier d'origine{enabled ? ', si tout va bien' : ''}" detail={sourceDesc}>
            <Select size="md" class="w-48" disabled={!enabled} options={fromSegments(SOURCE_ACTION_OPTIONS)}
              value={enabled ? sourceAction : ("keep" as SourceAction)} onchange={(id) => encoder.setSourceAction(id)} aria-label="Fichier d'origine, si tout va bien" />
          </ServiceRow>
          {#if enabled && sourceAction === "move"}
            <div class="vb-extra">
              <div class="path">
                <Field size="md" mono class="flex-1 min-w-0" value={sourceMoveDir} placeholder={DEFAULT_SOURCE_MOVE_DIR}
                  aria-label="Dossier où déplacer les fichiers d'origine" spellcheck="false"
                  oninput={(e) => encoder.setSourceMoveDir((e.target as HTMLInputElement).value)} />
                <Button variant="secondary" size="md" onclick={browseMoveDir}><FolderOpen class="ico" aria-hidden="true" />Parcourir</Button>
              </div>
              <Note>
                Un nom simple (ex. <code>{DEFAULT_SOURCE_MOVE_DIR}</code>) crée ce dossier à côté de chaque original ; un chemin
                complet les réunit tous au même endroit. Un fichier du même nom n'est jamais écrasé : un numéro est ajouté.
                Les sous-titres externes restent en place.
              </Note>
            </div>
          {:else if enabled && sourceAction === "trash"}
            <div class="vb-extra">
              {#if caution}<Note tone="warn">{caution}</Note>{/if}
              <Note tone="warn">Un fichier trop gros pour la corbeille, ou sur un disque réseau ou amovible, peut être supprimé définitivement.</Note>
            </div>
          {/if}
          <ServiceRow wrap label="Si le nouveau fichier est plus lourd" detail={sizeGuardDesc}>
            <Select size="md" class="w-48" options={sizeOptions} value={sizeGuard} onchange={(id) => encoder.setSizeGuardMode(id as SizeGuardMode)} aria-label="Si le nouveau fichier est plus lourd" />
          </ServiceRow>
          <ServiceRow wrap label="Score de qualité" detail={qualityDesc} help={QUALITY_COST_WARNING}>
            <Select size="md" class="w-48" options={fromSegments(QUALITY_OPTIONS)} value={quality} onchange={(id) => encoder.setQualityMetric(id)} aria-label="Score de qualité" />
          </ServiceRow>
          {#if quality !== "none"}
            <ServiceRow label="Score minimal" detail={`Vide = ${String(thresholdDefault).replace(".", ",")}.`}>
              <Field size="md" class="w-16" type="number" min="0" step={quality === "ssim" ? 0.01 : 0.5} inputmode="decimal"
                aria-label="Score minimal accepté"
                disabled={thresholdMode === "off"}
                placeholder={String(thresholdDefault)}
                value={threshold === 0 ? "" : threshold}
                onchange={commitThreshold} />
            </ServiceRow>
            <ServiceRow wrap label="En dessous" detail={!enabled && thresholdMode !== "off" ? "Sans vérification, un simple avertissement est affiché." : thresholdDesc}>
              <Select size="md" class="w-48" options={fromSegments(QUALITY_THRESHOLD_OPTIONS)} value={thresholdMode} onchange={(id) => encoder.setQualityThresholdMode(id)} aria-label="Si le score est en dessous du minimum" />
            </ServiceRow>
          {/if}
          <ServiceRow wrap label="Volume du son" detail="Repère une piste muette ou saturée. Quelques secondes à quelques dizaines par fichier.">
            <Switch checked={encoder.audioCheckEnabled} label="Contrôler le volume du son de chaque piste" onchange={(v) => encoder.setAudioCheckEnabled(v)} />
          </ServiceRow>
        </ServicePanel>
      </ServiceGrid>
    </ServiceGrid>
  {:else if !enabled}
    <ServicePanel label="Tous les critères">
      <EmptyState title="Rien n'est vérifié" description="Choisissez une vérification dans « Contrôles » pour régler ses critères." />
    </ServicePanel>
  {:else}
    <ServiceGrid>
      {#each VERIFY_COLUMNS as col, ci (ci)}
        <ServicePanel title={ci === 0 ? "Fichier et vidéo" : "Pistes et titres"}
          note={ci === 0 ? "Si le critère n'est pas respecté. Le cercle en pointillés est le choix par défaut." : "« Échec » et « Avertir » signalent le fichier. L'original est toujours conservé."}>
          {#snippet actions()}
            {#if ci === 0}<span class="hint">{verifyCountsLabel(overrides)}</span>
            {:else}<Button variant="secondary" disabled={matchVerifyLevel(overrides) === "complete"} onclick={() => verifyLevels.reset()}>Remettre par défaut</Button>{/if}
          {/snippet}
          <div class="vm-colhead" aria-hidden="true">
            <span>Critère</span>
            {#each LEVELS as l (l)}<span class="lv">{LEVEL_LABEL[l]}</span>{/each}
          </div>
          {#each col as g (g.title)}
            <h3 class="vm-group">{g.title}</h3>
            {#each g.rows as r (r.label)}
              {@const eff = rowLevel(r, overrides)}
              <div class={["vm-row", level === "custom" && r.ids.length > 0 && eff !== r.severity && "vm-row--changed"]}>
                <div class="vm-name" title={r.detail}><span class="vm-label">{r.label}</span><span class="hint">{r.desc}</span></div>
                {#if r.ids.length > 0}
                  <div class="vm-radios" role="radiogroup" aria-label="{r.label}, si le critère n'est pas respecté" tabindex="-1" onkeydown={(e) => onRadioKey(e, r)}>
                    {#each LEVELS as l (l)}
                      <Button
                        variant="ghost"
                        role="radio"
                        class="vm-radio {eff === l ? 'vm-radio--on' : ''} {r.severity === l && eff !== l ? 'vm-radio--def' : ''}"
                        aria-checked={eff === l}
                        aria-label="{LEVEL_LABEL[l]}{r.severity === l ? ' (par défaut)' : ''}"
                        title="{LEVEL_LABEL[l]}{r.severity === l ? ' · par défaut' : ''}"
                        tabindex={eff === l ? 0 : -1}
                        onclick={() => choose(r, l)}
                      ><span class="vm-dot" aria-hidden="true"></span></Button>
                    {/each}
                  </div>
                {:else}
                  <div class="vm-radios vm-radios--fixed" role="img" aria-label="{LEVEL_LABEL[eff]}, suit « Piste par défaut »" title="Suit « Piste par défaut »">
                    {#each LEVELS as l (l)}
                      <span class={["vm-radio", eff === l && "vm-radio--on"]}><span class="vm-dot" aria-hidden="true"></span></span>
                    {/each}
                  </div>
                {/if}
              </div>
            {/each}
          {/each}
        </ServicePanel>
      {/each}
    </ServiceGrid>
  {/if}
</ServicePage>

<style>
  .hint { font-size: var(--fs-xs); color: var(--color-subtext); }
  .unit { display: inline-flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-body); color: var(--color-subtext); }
  .vb-extra { display: flex; flex-direction: column; gap: var(--sp-4); padding: 0 0 var(--sp-5); }
  .path { display: flex; align-items: center; gap: var(--sp-3); }
  .path :global(.btn) { gap: var(--sp-3); }

  .vm-colhead, .vm-row { display: grid; grid-template-columns: minmax(0, 1fr) repeat(3, 64px); align-items: center; border-bottom: 1px solid var(--color-border); }
  .vm-colhead { min-height: var(--ctl-h-lg); margin-top: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); }
  .lv { text-align: center; }
  .vm-group { margin: 0; padding: var(--sp-5) 0 var(--sp-3); border-bottom: 1px solid var(--color-border); font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .vm-row { flex: 1 0 auto; min-height: 44px; max-height: calc(var(--ctl-h-lg) * 2); }
  .vm-row:hover { background: var(--row-hover); }
  .vm-row--changed, .vm-row--changed:hover { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .vm-name { min-width: 0; display: flex; flex-direction: column; padding: var(--sp-2) 0; line-height: 1.4; }
  .vm-label { font-size: var(--fs-body); color: var(--color-text); }

  .vm-radios { grid-column: 2 / -1; display: grid; grid-template-columns: repeat(3, 64px); outline: none; }
  .vm-radios :global(.btn.vm-radio), .vm-radios--fixed .vm-radio {
    width: 100%; height: var(--ctl-h-md); min-width: 0; padding: 0; border: 0;
    display: flex; align-items: center; justify-content: center; background-color: transparent;
  }
  .vm-dot { width: 16px; height: 16px; box-sizing: border-box; border: 1px solid var(--color-control-stroke); border-radius: var(--radius-full); }
  .vm-radios :global(.vm-radio--on .vm-dot), .vm-radios--fixed .vm-radio--on .vm-dot { border: 5px solid var(--color-accent-fill); }
  /* Choix par défaut, quand un autre est retenu. */
  .vm-radios :global(.vm-radio--def .vm-dot) { border: 2px dashed var(--color-subtext); }
  .vm-radios--fixed { opacity: 0.6; }
</style>

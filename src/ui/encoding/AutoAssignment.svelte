<!--
  AutoAssignment — section « Attribution automatique » (page desktop, sans défilement) :
    · en haut, le choix du mode en deux grandes options : « Un seul préréglage » (celui de la barre d'outils) ou
      « Selon des règles » (ancien interrupteur, même réglage `assignMode`) ;
    · dessous, le tableau des règles (AutoPresetRules) ; mode « un seul préréglage » : il reste visible et modifiable
      (on prépare ses règles), atténué, avec ce que ça changerait ;
    · à droite, l'aperçu sur les fichiers chargés : préréglage que chacun reçoit, et pourquoi (règle n, choix manuel,
      préréglage global). Calcul pur : #lib/stores/encoding/autoPreview (mêmes règles que l'attribution réelle).
-->
<script lang="ts">
  import { encoder } from "#lib/stores/encoder.svelte";
  import { Button, EmptyState, SettingColumn, SettingGroup, SettingPage } from "#components/base";
  import { Check } from "@lucide/svelte";
  import { detectProfileKey } from "#lib/stores/encoding/contentProfiles";
  import { previewAssignments } from "#lib/stores/encoding/autoPreview";
  import type { AppFile } from "#lib/stores/types";
  import AutoPresetRules from "./AutoPresetRules.svelte";

  const on = $derived(encoder.assignMode === "rules");
  const presets = $derived(encoder.allEncodePresets());
  const presetLabel = (id: string | null) => (id ? (presets.find((p) => p.id === id)?.label ?? "Préréglage introuvable") : null);
  const globalLabel = $derived(presetLabel(encoder.activePresetId) ?? "Réglages personnalisés");

  const preview = $derived(
    previewAssignments(encoder.files, encoder.autoPresetRules, presets, (f) => detectProfileKey(f as AppFile), true),
  );
  const ruled = $derived(preview.filter((p) => p.outcome.kind === "rule").length);

  const MODES = [
    { id: "none", title: "Un seul préréglage", desc: "Tous les nouveaux fichiers prennent le préréglage choisi dans la barre d'outils." },
    { id: "rules", title: "Selon des règles", desc: "Chaque nouveau fichier prend le préréglage de la première règle qui lui correspond." },
  ] as const;
</script>

<SettingPage title="Attribution automatique" description="Choisit le préréglage de chaque nouveau fichier." fit cols={3}>
  <SettingColumn span={2}>
    <SettingGroup title="Attribution automatique" description="Choisit le préréglage de chaque nouveau fichier. Un préréglage choisi à la main n'est jamais remplacé.">
      <div class="modes" role="radiogroup" aria-label="Mode d'attribution">
        {#each MODES as m (m.id)}
          {@const sel = (m.id === "rules") === on}
          <Button
            variant="ghost"
            class="mode {sel ? 'mode--on' : ''}"
            role="radio"
            aria-checked={sel}
            onclick={() => encoder.setAssignMode(m.id)}
          >
            <span class="mode-head">
              <span class="mode-dot" class:mode-dot--on={sel} aria-hidden="true">{#if sel}<Check class="ico-sm" />{/if}</span>
              <span class="mode-title">{m.title}</span>
            </span>
            <span class="mode-desc">{m.desc}</span>
            <span class="mode-meta">
              {#if m.id === "none"}Préréglage actuel : <strong>{globalLabel}</strong>
              {:else}{encoder.autoPresetRules.length} règle{encoder.autoPresetRules.length > 1 ? "s" : ""} · sinon {globalLabel}{/if}
            </span>
          </Button>
        {/each}
      </div>
    </SettingGroup>

    <div class="rules-wrap" class:rules-wrap--off={!on}>
      <AutoPresetRules active={on} />
    </div>
  </SettingColumn>

  <SettingColumn>
    <SettingGroup
      fill
      title="Aperçu sur vos fichiers"
      description={encoder.files.length === 0
        ? "Ce que recevrait chaque fichier chargé."
        : on
          ? `${ruled} / ${preview.length} fichier${preview.length > 1 ? "s" : ""} pris par une règle.`
          : `Avec les règles : ${ruled} / ${preview.length} fichier${preview.length > 1 ? "s" : ""} changerai${ruled > 1 ? "ent" : "t"} de préréglage.`}
    >
      {#if encoder.files.length === 0}
        <EmptyState title="Aucun fichier chargé" description="Ajoutez des fichiers à la file : chacun s'affiche ici avec le préréglage qu'il recevrait." />
      {:else}
        <ul class="pv" aria-label="Préréglage reçu par chaque fichier">
          {#each preview as p (p.path)}
            {@const o = p.outcome}
            <li class="pv-row">
              <span class="pv-name" title={p.filename}>{p.filename}</span>
              <span class="pv-preset" class:pv-preset--rule={o.kind === "rule" && on}>
                {#if o.kind === "manual"}{presetLabel(o.presetId)}
                {:else if o.kind === "rule"}{presetLabel(o.presetId)}
                {:else}{globalLabel}{/if}
              </span>
              <span class="pv-why">
                {#if o.kind === "manual"}choisi à la main
                {:else if o.kind === "rule"}règle {o.ruleIndex + 1}{on ? "" : " (inactive)"}
                {:else}aucune règle · préréglage global{/if}
              </span>
            </li>
          {/each}
        </ul>
      {/if}
    </SettingGroup>
  </SettingColumn>
</SettingPage>

<style>
  .modes { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--sp-5); padding-top: var(--sp-4); }
  .modes :global(.btn.mode) {
    height: auto; display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-2);
    padding: var(--sp-5); text-align: left; font-weight: 400; white-space: normal;
    border: 1px solid var(--color-border); border-radius: var(--r-card); background: var(--color-layer-1);
  }
  .modes :global(.btn.mode--on) { border-color: var(--color-accent); background: var(--row-selected); }
  .mode-head { display: flex; align-items: center; gap: var(--sp-3); }
  .mode-dot {
    display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 50%;
    border: 1px solid var(--color-control-stroke);
  }
  .mode-dot--on { border-color: var(--color-accent); background: var(--color-accent); color: var(--color-on-accent); }
  .mode-title { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .mode-desc { font-size: var(--fs-xs); color: var(--color-subtext); line-height: 1.4; }
  .mode-meta { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .mode-meta strong { font-weight: 600; color: var(--color-text); }

  .rules-wrap { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
  .rules-wrap--off { opacity: 0.65; transition: opacity calc(0.15s * var(--motion-scale, 1)) var(--ease); }
  .rules-wrap--off:hover, .rules-wrap--off:focus-within { opacity: 1; }

  .pv { list-style: none; margin: 0; padding: 0; }
  .pv-row {
    display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "name preset" "why why";
    gap: 0 var(--sp-4); padding: var(--sp-3) 0; border-bottom: 1px solid var(--row-line);
  }
  .pv-name { grid-area: name; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--color-text); }
  .pv-preset { grid-area: preset; font-size: var(--fs-sm); color: var(--color-subtext); white-space: nowrap; }
  .pv-preset--rule { color: var(--color-accent); }
  .pv-why { grid-area: why; font-size: var(--fs-xs); color: var(--color-subtext2); }
</style>

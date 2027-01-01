<!-- BatchFlowTab.svelte — Encodage › Déroulement du lot : ce que l'application affiche avant, pendant et après un lot
     (revue, lot en cours, synthèse, rapport de fin de fichier), et ce que fait le PC à la fin. -->
<script lang="ts">
  import { Flag } from "@lucide/svelte";
  import { Switch } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { endAction } from "#lib/stores/encoding/endAction.svelte";
  import { endActionOptions, type EndActionId } from "#lib/stores/encoding/endActionModel";
  import ServiceChoices from "./service/ServiceChoices.svelte";
  import ServiceGrid from "./service/ServiceGrid.svelte";
  import ServiceHeader from "./service/ServiceHeader.svelte";
  import ServicePage from "./service/ServicePage.svelte";
  import ServicePanel from "./service/ServicePanel.svelte";
  import ServiceRow from "./service/ServiceRow.svelte";

  const TITLE: Record<EndActionId, string> = {
    none: "Le PC reste allumé à la fin du lot",
    sleep: "Le PC se mettra en veille à la fin du lot",
    hibernate: "Le PC passera en veille prolongée à la fin du lot",
    shutdown: "Le PC s'éteindra à la fin du lot",
  };
  const END_DESC: Record<EndActionId, string> = {
    none: "Le PC reste allumé.",
    sleep: "Reprise immédiate, le PC consomme un peu.",
    hibernate: "Le PC s'éteint et garde vos fenêtres.",
    shutdown: "Pensez à enregistrer vos autres travaux.",
  };
  const detail = $derived.by(() => {
    const before = encoder.startRecapAuto ? "La revue s'affiche avant le lot" : "Le lot démarre sans revue";
    return `${before}, ${encoder.batchSummaryAuto ? "la synthèse après" : "la synthèse s'ouvre sur demande"}`;
  });
  // Même store et même setter que « Et maintenant » du lot en cours (RunReview).
  const endOptions = $derived(endActionOptions(endAction.hibernateAvailable).map((o) => ({ ...o, desc: END_DESC[o.id] })));
  function setEnd(v: EndActionId) {
    endAction.set(v).catch((e) => notice.show(`Action de fin de lot non programmée : ${e}`));
  }
</script>

<ServicePage label="Déroulement du lot">
  {#snippet header()}
    <ServiceHeader title={TITLE[endAction.action]} {detail} color="var(--color-{endAction.action === 'none' ? 'success' : 'warning'})">
      {#snippet mark()}<Flag class="ico" />{/snippet}
    </ServiceHeader>
  {/snippet}
  <ServiceGrid>
    <ServicePanel title="Ce qui s'affiche" note="Dans l'ordre du lot">
      <ServiceRow wrap time="Avant" label="Revue avant le lot" detail="Contrôles et estimation, fichier par fichier. Coupée, le lot démarre directement.">
        <Switch checked={encoder.startRecapAuto} label="Afficher le récapitulatif au lancement d'un lot" onchange={(v) => encoder.setStartRecapAuto(v)} />
      </ServiceRow>
      <ServiceRow wrap time="Pendant" label="Lot en cours au lancement" detail="Fichier en cours et bilan en direct. Coupé, la file reste affichée et le lot s'ouvre depuis la barre du bas.">
        <Switch checked={encoder.batchRunAuto} label="Afficher le lot en cours au lancement d'un lot" onchange={(v) => encoder.setBatchRunAuto(v)} />
      </ServiceRow>
      <ServiceRow wrap time="Pendant" label="Résumé de chaque fichier" detail="S'ouvre dans l'inspecteur quand le fichier affiché se termine, s'il est le seul choisi.">
        <Switch checked={inspector.autoOpenInfos} label="Ouvrir le rapport quand le fichier inspecté se termine" onchange={(v) => inspector.setAutoOpenInfos(v)} />
      </ServiceRow>
      <ServiceRow wrap time="Après" label="Synthèse à la fin d'un lot" detail="Pour les lots de plusieurs fichiers, sauf si vous annulez. Toujours accessible par « Voir le bilan ».">
        <Switch checked={encoder.batchSummaryAuto} label="Ouvrir automatiquement la synthèse à la fin d'un lot" onchange={(v) => encoder.setBatchSummaryAuto(v)} />
      </ServiceRow>
    </ServicePanel>
    <ServicePanel title="Quand le lot est fini" note="Vaut pour un seul lot, puis revient à « Rien »">
      <ServiceChoices label="Quand le lot est fini" options={endOptions} value={endAction.action} onchange={setEnd} />
      <p class="foot">Un compte à rebours de 60 s permet d'annuler.</p>
    </ServicePanel>
  </ServiceGrid>
</ServicePage>

<style>
  .foot { margin: auto 0 0; padding-top: var(--sp-5); font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
</style>

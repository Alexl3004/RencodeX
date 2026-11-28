<!-- BatchFlowTab.svelte — Encodage › Déroulement du lot : ce que l'application affiche avant, pendant et après un lot
     (revue avant le lot, synthèse de fin de lot, rapport de fin de fichier). Ces réglages vivaient dans
     Paramètres › Notifications, alors que ce ne sont pas des notifications : mêmes stores, mêmes setters. -->
<script lang="ts">
  import { Select, SettingColumn, SettingGroup, SettingPage, SettingRow, Switch } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { endAction } from "#lib/stores/encoding/endAction.svelte";
  import { endActionOptions, type EndActionId } from "#lib/stores/encoding/endActionModel";

  /* Maquette L4-06 : « À la fin du lot » — même store et même setter que le bandeau du rendu (RenderSummary). */
  const endOptions = $derived(endActionOptions(endAction.hibernateAvailable).map((o) => ({ value: o.id, label: o.label })));
  function setEnd(v: EndActionId) {
    endAction.set(v).catch((e) => notice.show(`Action de fin de lot non programmée : ${e}`));
  }
</script>

<SettingPage title="Déroulement du lot" nav>
  <SettingColumn>
    <SettingGroup title="Avant et après l'encodage">
      <SettingRow
        title="Revue avant le lot"
        description="La file laisse place à la revue du lot : estimation, contrôles, réglages, notifications et sort des sources, fichier par fichier. Désactivé : le lot démarre directement."
      >
        <Switch
          checked={encoder.startRecapAuto}
          label="Afficher le récapitulatif au lancement d'un lot"
          onchange={(v) => encoder.setStartRecapAuto(v)}
        />
      </SettingRow>
      <SettingRow
        title="Synthèse à la fin d'un lot"
        description="S'ouvre seule pour les lots de plusieurs fichiers, hors annulation (sinon : bouton « Synthèse » du bandeau)."
      >
        <Switch
          checked={encoder.batchSummaryAuto}
          label="Ouvrir automatiquement la synthèse à la fin d'un lot"
          onchange={(v) => encoder.setBatchSummaryAuto(v)}
        />
      </SettingRow>
      <SettingRow
        title="Rapport à la fin d'un fichier"
        description="Ouvre l'onglet Infos dès que le fichier inspecté se termine, s'il est le seul inspecté et que l'inspecteur est sur « Pistes »."
      >
        <Switch
          checked={inspector.autoOpenInfos}
          label="Ouvrir l'onglet Infos quand le fichier inspecté se termine"
          onchange={(v) => inspector.setAutoOpenInfos(v)}
        />
      </SettingRow>
    </SettingGroup>
    <SettingGroup title="À la fin du lot">
      <SettingRow
        title="Action à la fin du lot"
        description="Un compte à rebours de 60 s permet d'annuler. Vaut pour le lot en cours ou le prochain, puis revient à « Rien »."
      >
        <Select size="md" class="w-50" options={endOptions} value={endAction.action} onchange={setEnd} aria-label="Action à la fin du lot" />
      </SettingRow>
    </SettingGroup>
  </SettingColumn>
</SettingPage>

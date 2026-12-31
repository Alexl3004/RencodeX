<!-- SettingsOpenSubtitlesWindow.svelte — Paramètres › OpenSubtitles : état en tête, puis une page de trois panneaux.
     Pied toujours affiché : état de l'enregistrement, « Annuler » et « Enregistrer ». Garde de fermeture : modifications non enregistrées → confirmation. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { ask } from "@tauri-apps/plugin-dialog";
  import { Captions } from "@lucide/svelte";
  import WindowBody from "./WindowBody.svelte";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import OpenSubtitlesAttribution from "#components/setting/OpenSubtitlesAttribution.svelte";
  import { OS_FIELD_IDS, quotaLine } from "#lib/stores/prefs/opensubtitlesModel";
  import OpenSubtitlesTab from "#components/setting/OpenSubtitlesTab.svelte";
  import { Button } from "#components/base";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { openSubtitlesSettings as os } from "#lib/stores/prefs/opensubtitlesSettings.svelte";

  /** `true` = on peut quitter (rien à perdre, ou confirmé). Même garde pour ×, Échap, menus et palette. */
  const canLeave = (): Promise<boolean> =>
    os.requestClose(() =>
      ask("Des modifications OpenSubtitles ne sont pas enregistrées. Quitter quand même ?", {
        title: "Modifications non enregistrées",
        kind: "warning",
        okLabel: "Quitter",
        cancelLabel: "Rester",
      }),
    );

  // Toujours affichée, boutons inactifs quand il n'y a rien à enregistrer : modifier un réglage ne déplace rien.
  let failed = $state(false);
  const note = $derived(!os.isDirty ? "Tout est enregistré" : failed ? "Non enregistré : le détail est dans le journal" : "Modifications non enregistrées");
  async function save() { failed = !(await os.save()); }
  function discard() { failed = false; os.discard(); }

  // L'en-tête dit l'état enregistré, pas la saisie en cours.
  const lacking = $derived(!os.hasApiKey ? { what: "la clé API", id: OS_FIELD_IDS.key } : os.username === "" ? { what: "l'identifiant", id: OS_FIELD_IDS.user } : !os.hasPassword ? { what: "le mot de passe", id: OS_FIELD_IDS.pass } : null);
  const missing = $derived(os.loaded && os.enabled ? lacking : null);
  const working = $derived(os.loaded && os.enabled && !lacking);
  const failure = $derived(os.testResult && !os.testResult.ok ? os.testResult.message : null);
  const title = $derived(!os.loaded ? "OpenSubtitles" : working ? "La recherche de sous-titres est active" : missing ? "La recherche attend vos identifiants" : "La recherche est désactivée");
  const detail = $derived(
    !os.loaded ? ""
    : os.testResult?.ok ? os.testResult.message
    : working ? [`Compte ${os.username}`, os.quota?.remaining != null && `${quotaLine(os.quota)} restant${os.quota.remaining > 1 ? "s" : ""}`].filter(Boolean).join(", ")
    : missing ? "Aucune requête ne part" : "Rien n'est cherché en ligne",
  );

  onMount(() => {
    void os.load().then(() => { if (os.configured) void os.refreshQuota(); });
    windows.registerGuard("settings-opensubtitles", canLeave);
    return () => windows.unregisterGuard("settings-opensubtitles", canLeave);
  });
</script>

<WindowBody>
  {#snippet header()}
    <ServiceHeader {title} {detail} detailOk={!!os.testResult?.ok} color="var(--color-{working ? 'success' : missing ? 'warning' : 'subtext'})"
      alert={failure ? { title: "Le test a échoué.", text: failure, tone: "danger" }
        : missing ? { title: `Il manque ${missing.what}.`, text: "Le compte et la clé sont gratuits, sur opensubtitles.com.", tone: "warning" } : null}>
      {#snippet mark()}<Captions class="ico" />{/snippet}
      {#snippet actions()}<Button variant="secondary" busy={os.testing} disabled={!os.loaded || (!os.hasApiKey && os.draft.apiKey.trim() === "")} onclick={() => os.testConnection()}>Tester la connexion</Button>{/snippet}
      {#snippet alertActions()}<Button variant="secondary" size="sm" onclick={() => document.getElementById(missing?.id ?? OS_FIELD_IDS.key)?.focus()}>{missing ? "Compléter" : "Voir le compte"}</Button>{/snippet}
    </ServiceHeader>
  {/snippet}
  <div class="page">
    <OpenSubtitlesTab />
    <OpenSubtitlesAttribution inline />
  </div>
  {#snippet footer()}
    <div class="save">
      <span class={["save-note", failed && os.isDirty && "save-note--error"]} role="status">{note}</span>
      <Button variant="ghost" disabled={!os.isDirty || os.saving} onclick={discard}>Annuler</Button>
      <Button variant="primary" busy={os.saving} disabled={!os.isDirty} onclick={save}>Enregistrer</Button>
    </div>
  {/snippet}
</WindowBody>

<style>
  /* Les panneaux descendent jusqu'en bas de la fenêtre ; trop petite, la page défile. */
  .page { box-sizing: border-box; min-height: 100%; display: flex; flex-direction: column; gap: var(--sp-5); padding: var(--sp-6); }
  .save { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: var(--sp-4); }
  .save-note { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--color-subtext); }
  .save-note--error { color: var(--color-danger); }
</style>

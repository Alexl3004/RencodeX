<!--
  BotDiagnostic.svelte — panneau « Vérification » : token, salons et panneau d'un coup, une ligne par
  résultat, puis l'accès d'une personne. Teste les valeurs affichées, même non enregistrées (sauf l'accès, lu dans la configuration enregistrée).
-->
<script lang="ts">
  import { Button, Field } from "#components/base";
  import ServiceFoot from "#components/setting/service/ServiceFoot.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import TestResult from "./TestResult.svelte";
  import type { BotDiagnostic } from "./botDiagnosticStore.svelte";
  import { accessVerdict } from "./botHelpers";

  let { diag, ready }: { diag: BotDiagnostic; /** Token et salon de commandes renseignés. */ ready: boolean } = $props();
  const uid = $props.id();

  const rows = [
    { key: "token", label: "Token" },
    { key: "log", label: "Salon des messages" },
    { key: "cmd", label: "Salon des commandes" },
    { key: "panel", label: "Panneau de contrôle" },
  ];
  const access = $derived("access" in diag.results ? accessVerdict(diag.results.access, diag.messages.access ?? "") : null);
</script>

<ServicePanel title="Vérification" note="Les salons reçoivent un vrai message">
<dl class="dg-rows">
  {#each rows as r (r.key)}<div><dt>{r.label}</dt><dd><TestResult {diag} key={r.key}>Pas encore testé</TestResult>{#if r.key === "panel"}<Button variant="ghost" size="sm" onclick={() => void diag.panel()} busy={diag.busyKey === "panel" && !diag.testingAll} disabled={!ready || (diag.busy && diag.busyKey !== "panel")} aria-label="Tester le panneau">Tester</Button>{/if}</dd></div>{/each}
</dl>

<div class="dg-who">
  <label for="{uid}-who">Une personne a-t-elle accès ?</label>
  <Field id="{uid}-who" mono bind:value={diag.accessInput} oninput={() => diag.forget("access")} placeholder="Identifiant Discord" autocomplete="off" inputmode="numeric" maxlength={20}
    onkeydown={(e) => { if (e.key === "Enter" && diag.accessInput.trim()) { e.preventDefault(); void diag.access(); } }} />
  <Button variant="secondary" onclick={() => void diag.access()} busy={diag.busyKey === "access"} disabled={!diag.accessInput.trim() || (diag.busy && diag.busyKey !== "access")}
    title="Lit la configuration enregistrée">Tester</Button>
  <span class={["dg-verdict", access && (access.allowed ? "ok" : "ko")]} role="status">{access?.text ?? ""}</span>
</div>
<ServiceFoot>
  <Button variant="secondary" onclick={() => void diag.all()} busy={diag.testingAll} disabled={!ready || (diag.busy && !diag.testingAll)}>Tout tester</Button>
</ServiceFoot>
</ServicePanel>

<style>
  .dg-rows { flex: 1 0 auto; display: flex; flex-direction: column; margin: var(--sp-4) 0 0; font-size: var(--fs-body-lg); line-height: 1.42; color: var(--color-text); }
  .dg-rows div { flex: 1 0 auto; display: flex; flex-direction: column; justify-content: center; min-height: calc(var(--ctl-h-lg) + var(--sp-4)); max-height: calc(var(--ctl-h-lg) * 2.5); border-top: 1px solid var(--color-border); }
  .dg-rows dd { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); min-width: 0; min-height: var(--ctl-h-sm); margin: 0; }
  .dg-who { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-4); padding: var(--sp-5) 0; border-top: 1px solid var(--color-border); font-size: var(--fs-sm); color: var(--color-text); }
  .dg-who label { flex-basis: 100%; }
  .dg-who :global(.ctl-input) { flex: 1 1 0; min-width: 0; }
  .dg-verdict { flex-basis: 100%; min-height: calc(var(--fs-xs) * 1.42); line-height: 1.42; font-size: var(--fs-xs); }
  .dg-verdict.ok { color: var(--color-success); }
  .dg-verdict.ko { color: var(--color-danger); }
</style>

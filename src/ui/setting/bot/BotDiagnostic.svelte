<!--
  BotDiagnostic.svelte — rubrique « Vérifier toute la configuration » : token, salons, panneau et accès d'un coup, puis une
  ligne par résultat. Teste les valeurs affichées, même non enregistrées (sauf l'accès, lu dans la configuration enregistrée).
-->
<script lang="ts">
  import { Button, Field } from "#components/base";
  import TestResult from "./TestResult.svelte";
  import type { BotDiagnostic } from "./botDiagnosticStore.svelte";
  import { accessVerdict } from "./botSteps";

  let { diag, ready }: { diag: BotDiagnostic; /** Token et salon de commandes renseignés. */ ready: boolean } = $props();
  const uid = $props.id();

  const rows = [
    { key: "token", label: "Token" },
    { key: "cmd", label: "Salon de commandes" },
    { key: "log", label: "Salon des messages" },
    { key: "panel", label: "Panneau de contrôle" },
  ];
  const access = $derived("access" in diag.results ? accessVerdict(diag.results.access, diag.messages.access ?? "") : null);
</script>

<div class="dg-head">
  <p>Teste le token, les deux salons et le panneau de contrôle. Les salons reçoivent un vrai message.</p>
  <Button variant="secondary" onclick={() => void diag.all()} busy={diag.testingAll} disabled={!ready || (diag.busy && !diag.testingAll)}>Tout tester</Button>
  <Button variant="ghost" onclick={() => void diag.panel()} busy={diag.busyKey === "panel" && !diag.testingAll} disabled={!ready || (diag.busy && diag.busyKey !== "panel")}>Tester le panneau</Button>
</div>

<dl class="dg-rows">
  {#each rows as r (r.key)}<dt>{r.label}</dt><dd><TestResult {diag} key={r.key}>Pas encore testé</TestResult></dd>{/each}
</dl>

<div class="dg-who">
  <label for="{uid}-who">Une personne a-t-elle accès ?</label>
  <Field id="{uid}-who" mono bind:value={diag.accessInput} oninput={() => diag.forget("access")} placeholder="Identifiant Discord" autocomplete="off" inputmode="numeric" maxlength={20}
    onkeydown={(e) => { if (e.key === "Enter" && diag.accessInput.trim()) { e.preventDefault(); void diag.access(); } }} />
  <Button variant="secondary" onclick={() => void diag.access()} busy={diag.busyKey === "access"} disabled={!diag.accessInput.trim() || (diag.busy && diag.busyKey !== "access")}
    title="Lit la configuration enregistrée">Tester</Button>
  <span class={["dg-verdict", access && (access.allowed ? "ok" : "ko")]} role="status">{access?.text ?? ""}</span>
</div>

<style>
  .dg-head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); }
  .dg-head p { flex: 1 1 260px; min-width: 0; margin: 0; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .dg-rows { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--sp-2) var(--sp-6); margin: 0; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-text); }
  .dg-rows dd { margin: 0; min-width: 0; }
  .dg-who { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-4); font-size: var(--fs-sm); color: var(--color-text); }
  .dg-who :global(.ctl-input) { flex: 1 1 160px; min-width: 0; }
  .dg-verdict { flex-basis: 100%; min-height: calc(var(--fs-xs) * 1.42); line-height: 1.42; font-size: var(--fs-xs); }
  .dg-verdict.ok { color: var(--color-success); }
  .dg-verdict.ko { color: var(--color-danger); }
</style>

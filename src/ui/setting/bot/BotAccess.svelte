<!-- BotAccessStep.svelte — panneau « Qui peut piloter » : tout le salon, ou seulement les personnes de la liste (tester, modifier, retirer, ajouter). -->
<script lang="ts">
  import { Button, Field } from "#components/base";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import type { BotConfigForm } from "./botConfigForm.svelte";
  import type { BotDiagnostic } from "./botDiagnosticStore.svelte";
  import { accessVerdict } from "./botHelpers";

  let { form, diag }: { form: BotConfigForm; diag: BotDiagnostic } = $props();
  const uid = $props.id();

  /** Donne le focus au champ d'édition et sélectionne son contenu à l'ouverture. */
  function focusSelect(el: HTMLInputElement | null) { el?.focus({ preventScroll: true }); el?.select(); }
  let editEl = $state<HTMLInputElement | null>(null);
  $effect(() => { if (form.editingId) focusSelect(editEl); });
</script>

<ServicePanel title="Qui peut piloter">
<div class="ba" role="radiogroup" aria-label="Qui peut piloter le bot">
  <label class="ba-opt">
    <input type="radio" name="{uid}-access" checked={!form.limited} onchange={() => form.setLimited(false)} />
    <span>Tout le salon des commandes<small>Pause et annulation comprises. Seule /fin, qui éteint le PC, reste bloquée.</small></span>
  </label>
  <label class="ba-opt">
    <input type="radio" name="{uid}-access" checked={form.limited} onchange={() => form.setLimited(true)} />
    <span>Seulement ces personnes<small>Les autres reçoivent un refus.</small></span>
  </label>
</div>

<!-- Toujours affichée : choisir « Seulement ces personnes » l'active, sans rien déplacer. -->
<fieldset class="ba-list" disabled={!form.limited} aria-label="Personnes autorisées">
  <small>Personnes autorisées</small>
    <ul aria-label="Personnes autorisées">
      {#each form.ids as id (id)}
        {@const key = `access:${id}`}
        <li>
          {#if form.editingId === id}
            <Field bind:el={editEl} mono size="sm" bind:value={form.editValue} oninput={() => form.clearAccessError()} autocomplete="off" inputmode="numeric" maxlength={20}
              aria-label="Nouvel identifiant pour {form.userNames[id] ?? id}"
              onkeydown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); form.commitEdit(); }
                else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); form.cancelEdit(); }
              }} />
            <Button size="sm" variant="secondary" onclick={() => form.commitEdit()}>Valider</Button>
            <Button size="sm" variant="ghost" onclick={() => form.cancelEdit()}>Annuler</Button>
          {:else}
            <span class="ba-who">
              {#if form.userNames[id]}{form.userNames[id]}{/if} <code title={id}>{id.slice(0, 4)}…{id.slice(-4)}</code>
              {#if key in diag.results}
                {@const v = accessVerdict(diag.results[key], diag.messages[key] ?? "")}
                <small class={v.allowed ? "ok" : "ko"} role="status">{v.text}</small>
              {/if}
            </span>
            <span class="ba-acts">
              <Button size="sm" variant="ghost" onclick={() => void diag.access(id)} busy={diag.busyKey === key}
                disabled={form.accessDirty || (diag.busy && diag.busyKey !== key)}
                title={form.accessDirty ? "Enregistrez d'abord : le test lit la configuration enregistrée" : undefined}
                aria-label="Tester l'accès de {form.userNames[id] ?? id}">Tester</Button>
              <Button size="sm" variant="ghost" onclick={() => form.startEdit(id)} aria-label="Modifier {form.userNames[id] ?? id}">Modifier</Button>
              <Button size="sm" variant="ghost" onclick={() => { form.removeId(id); diag.forget(key); }} aria-label="Retirer {form.userNames[id] ?? id}">Retirer</Button>
            </span>
          {/if}
        </li>
      {:else}
        <li class="ba-none">Personne pour l'instant</li>
      {/each}
    </ul>
  <div class="ba-add">
    <Field mono bind:value={form.newId} oninput={() => form.clearAccessError()} placeholder="Identifiant Discord (17 à 20 chiffres)"
      autocomplete="off" inputmode="numeric" maxlength={20} aria-label="Identifiant Discord à autoriser"
      onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); form.addId(); } }} />
    <Button variant="secondary" onclick={() => form.addId()} disabled={!form.newId.trim()}>Ajouter</Button>
  </div>
</fieldset>
<div class="ba-notes">
  <small>Dans Discord : Paramètres, Avancés, « Mode développeur », puis clic droit sur la personne et « Copier l'identifiant ».</small>
  <div class="ba-slot">
    {#if form.accessError}<small class="ko" role="alert">{form.accessError}</small>
    {:else if form.limited && form.ids.length === 0}<small class="warn" role="alert">Ajoutez au moins une personne, sinon l'accès reste ouvert.</small>{/if}
  </div>
</div>
</ServicePanel>

<style>
  .ba-opt {
    display: grid; grid-template-columns: var(--sp-6) minmax(0, 1fr); align-items: center; gap: var(--sp-5); min-height: calc(var(--ctl-h-lg) + var(--sp-5)); padding: var(--sp-3) 0;
    border-top: 1px solid var(--color-border); font-size: var(--fs-body-lg); line-height: 1.42; color: var(--color-text);
  }
  .ba-opt input { width: 16px; height: 16px; margin: 0; accent-color: var(--color-accent-fill); }
  small { font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .ba-opt small { display: block; }
  .ba-list { flex: 1 0 auto; display: flex; flex-direction: column; gap: var(--sp-3); min-width: 0; margin: 0; padding: var(--sp-5) 0 0; border: 0; border-top: 1px solid var(--color-border); }
  .ba-list ul { flex: 1 0 auto; list-style: none; margin: 0; padding: var(--sp-2) var(--sp-5); border-radius: var(--r-card); background: var(--color-layer-0); }
  .ba-list li { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1); min-height: calc(var(--ctl-h-lg) + var(--sp-2)); padding: var(--sp-2) 0; }
  .ba-list li + li { border-top: 1px solid var(--color-border); }
  .ba-list li :global(.ctl-input) { flex: 1 1 0; min-width: 0; }
  .ba-list li :global(.btn) { font-weight: 400; }
  .ba-acts { flex: none; display: flex; margin-left: auto; }
  .ba-none { font-size: var(--fs-xs); color: var(--color-subtext); }
  .ba-who { flex: 1 1 calc(var(--ctl-h-lg) * 3); min-width: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--sp-4); font-size: var(--fs-sm); color: var(--color-text); }
  .ba-who code { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext); }
  .ba-add { display: flex; gap: var(--sp-4); margin-top: var(--sp-3); }
  .ba-add :global(.ctl-input) { flex: 1 1 0; min-width: 0; }
  .ba-list:disabled .ba-who, .ba-list:disabled .ba-who code { color: var(--color-text-disabled); }
  .ba-notes { display: grid; gap: var(--sp-2); margin-top: var(--sp-4); }
  /* Ligne réservée au message : il apparaît sans rien pousser. */
  .ba-slot { display: flex; min-height: calc(var(--fs-xs) * 1.42); }
  small.ok { color: var(--color-success); }
  small.warn { color: var(--color-warning); }
  small.ko { color: var(--color-danger); }
</style>

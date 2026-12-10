<script lang="ts">
  import Loader from "#components/Loader.svelte";
  import { Eye, EyeOff, Plus, X, Pencil, Check, CircleCheck, CircleX } from "@lucide/svelte";
  import { Button, Field, Note, SettingGroup, SettingRow, Switch } from "#components/base";
  import { Save, RefreshCw } from "@lucide/svelte";
  import type { BotConfigForm } from "./botConfigForm.svelte";
  import type { BotDiagnostic } from "./botDiagnosticStore.svelte";

  let { form, diag, canRestart = false, onSaveRestart, envToken = false, envCmd = false, envLog = false }: {
    form: BotConfigForm;
    diag: BotDiagnostic;
    /** Bot actif ou en connexion : « Sauvegarder et redémarrer » a un sens. */
    canRestart?: boolean;
    onSaveRestart?: () => void | Promise<void>;
    /** Champ vide dans l'UI mais fourni par une variable d'environnement. */
    envToken?: boolean;
    envCmd?: boolean;
    envLog?: boolean;
  } = $props();

  // Noms des salons résolus (undefined = inconnu, null = introuvable).
  const cmdName = $derived(form.channelName(form.cmd));
  const logName = $derived(form.channelName(form.logCh));

  let showToken = $state(false);

  /** Donne le focus au champ d'édition et sélectionne son contenu à l'ouverture. */
  function focusSelect(node: HTMLInputElement) {
    node.focus();
    node.select();
  }
</script>

<!-- « Enregistrement » : une fois, en bas de la section Connexion (identifiants et accès sont enregistrés ensemble). -->
{#snippet saveRow()}
  <SettingRow
    title="Enregistrement"
    description={!form.dirty
      ? "À jour"
      : canRestart
        ? "Modifications non sauvegardées · un redémarrage est nécessaire"
        : "Modifications non sauvegardées"}
  >
    <Button
      variant={canRestart ? "default" : "primary"}
      onclick={() => form.save()}
      disabled={form.saving || !form.dirty}
      title={form.dirty ? "Sauvegarder la configuration (sans redémarrer)" : "Aucune modification"}
    >
      <Save class="ico" />
      {#if form.saving}<Loader size={10} stroke={1.5} color="currentColor" />{:else}Sauvegarder{/if}
    </Button>
    {#if canRestart}
      <Button
        variant="primary"
        onclick={() => onSaveRestart?.()}
        disabled={form.saving || !form.dirty || !form.token}
        title="Sauvegarder puis redémarrer le bot"
      >
        <RefreshCw class="ico" /> Sauvegarder et redémarrer
      </Button>
    {/if}
  </SettingRow>
{/snippet}

<SettingGroup boxed title="Identifiants du bot" description="Token et salons Discord utilisés par le bot de commandes.">
  <SettingRow title="Token du bot" for="bot-token" description="Jeton secret du bot (portail développeur Discord).">
    <div class="token-line">
      <Field
        id="bot-token"
        mono
        type={showToken ? "text" : "password"}
        bind:value={form.token}
        placeholder="MTEx…"
        autocomplete="off"
        spellcheck={false}
      />
      <Button
        variant="ghost"
        onclick={() => (showToken = !showToken)}
        aria-label={showToken ? "Masquer le token" : "Afficher le token"}
        title={showToken ? "Masquer le token" : "Afficher le token"}
      >
        {#if showToken}<EyeOff class="ico" />{:else}<Eye class="ico" />{/if}
      </Button>
    </div>
    {#snippet below()}
      {#if envToken}<Note>Champ vide : le token vient de <code>RENCODEX_DISCORD_TOKEN</code>.</Note>{/if}
    {/snippet}
  </SettingRow>

  <SettingRow title="Salon de commandes" for="bot-cmd-channel" description="Salon où le bot écoute les commandes.">
    <div class="ch-line">
      {#if cmdName}<span class="ch-name" title="Nom du salon sur Discord">#{cmdName}</span>{/if}
      <Field id="bot-cmd-channel" mono bind:value={form.cmd} placeholder="ID du salon" autocomplete="off" inputmode="numeric" />
    </div>
    {#snippet below()}
      {#if cmdName === null}<Note tone="warn">Salon introuvable, ou le bot n'y a pas accès.</Note>{/if}
      {#if envCmd}<Note>Champ vide : le salon vient de <code>RENCODEX_DISCORD_CMD_CHANNEL</code>.</Note>{/if}
    {/snippet}
  </SettingRow>

  <SettingRow title="Salon de logs" for="bot-log-channel" description="Salon où le bot publie le journal des encodages.">
    <div class="ch-line">
      {#if logName}<span class="ch-name" title="Nom du salon sur Discord">#{logName}</span>{/if}
      <Field id="bot-log-channel" mono bind:value={form.logCh} placeholder="ID du salon" autocomplete="off" inputmode="numeric" />
    </div>
    {#snippet below()}
      {#if logName === null}<Note tone="warn">Salon introuvable, ou le bot n'y a pas accès.</Note>{/if}
      {#if envLog}<Note>Champ vide : le salon vient de <code>RENCODEX_DISCORD_LOG_CHANNEL</code>.</Note>{/if}
    {/snippet}
  </SettingRow>
</SettingGroup>

<SettingGroup boxed title="Accès" description="Limitez le pilotage du bot à des utilisateurs Discord précis.">
  <SettingRow
    title="Restreindre l'accès"
    description={form.ids.length === 0
      ? "Ajoutez un ID pour activer la restriction."
      : form.restrict
        ? "Seuls les IDs ci-dessous peuvent piloter le bot."
        : "Désactivé : tout le salon peut piloter le bot."}
  >
    <Switch
      checked={form.restrict}
      label="Restreindre l'accès aux utilisateurs autorisés"
      disabled={form.ids.length === 0}
      onchange={() => form.toggleRestrict()}
    />
  </SettingRow>

  <SettingRow
    title="Utilisateurs autorisés"
    for="bot-allowed-id"
    description="Discord → Avancés → Mode développeur, puis clic droit sur l'utilisateur → Copier l'identifiant."
    stacked
  >
    <div class="add-line">
      <Field
        id="bot-allowed-id"
        mono
        bind:value={form.newId}
        oninput={() => form.clearAccessError()}
        onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); form.addId(); } }}
        placeholder="Ajouter un ID utilisateur (17–20 chiffres)"
        autocomplete="off"
        inputmode="numeric"
        maxlength={20}
        aria-label="ID utilisateur Discord à autoriser"
      />
      <Button variant="secondary" onclick={() => form.addId()} disabled={!form.newId.trim()}>
        <Plus class="ico" /> Ajouter
      </Button>
    </div>
    {#snippet below()}
      {#if form.accessError}
        <span class="access-error" role="alert">{form.accessError}</span>
      {/if}
      {#if form.ids.length > 0}
        <ul class="access-chips" aria-label="Utilisateurs autorisés">
          {#each form.ids as id (id)}
            <li class="access-chip" class:access-chip--editing={form.editingId === id}>
              {#if form.editingId === id}
                <input
                  class="access-chip-input"
                  bind:value={form.editValue}
                  oninput={() => form.clearAccessError()}
                  onkeydown={(e) => {
                    if (e.key === "Enter") { e.preventDefault(); form.commitEdit(); }
                    else if (e.key === "Escape") { e.preventDefault(); form.cancelEdit(); }
                  }}
                  autocomplete="off"
                  inputmode="numeric"
                  maxlength={20}
                  aria-label={`Nouvel ID pour ${id}`}
                  use:focusSelect
                />
                <Button variant="ghost" size="sm" class="chip-btn" onclick={() => form.commitEdit()} aria-label="Valider la modification" title="Valider (Entrée)">
                  <Check class="ico-sm" aria-hidden="true" />
                </Button>
                <Button variant="ghost" size="sm" class="chip-btn" onclick={() => form.cancelEdit()} aria-label="Annuler la modification" title="Annuler (Échap)">
                  <X class="ico-sm" aria-hidden="true" />
                </Button>
              {:else}
              {#if form.userNames[id]}
                <span class="access-chip-name">{form.userNames[id]}</span>
              {/if}
              <Button
                variant="ghost"
                size="sm"
                class="chip-test"
                onclick={() => diag.access(id)}
                disabled={diag.busy}
                title="Tester l'accès de cet ID (config sauvegardée)"
                aria-label={`Tester l'accès de ${id}`}
              >
                <code>{id}</code>
                {#if diag.busyKey === `access:${id}`}
                  <Loader size={10} stroke={1.5} color="currentColor" />
                {:else if `access:${id}` in diag.results}
                  {@const ok = diag.results[`access:${id}`]}
                  <span class="test-pill {ok ? 'test-pill--ok' : 'test-pill--ko'}" title={diag.messages[`access:${id}`]}>
                    {#if ok}<CircleCheck class="ico-sm" aria-label="Test réussi" />{:else}<CircleX class="ico-sm" aria-label="Test échoué" />{/if}
                  </span>
                {/if}
              </Button>
              <Button variant="ghost" size="sm" class="chip-btn" onclick={() => form.startEdit(id)} aria-label={`Modifier ${id}`} title="Modifier l'ID">
                <Pencil class="ico-sm" aria-hidden="true" />
              </Button>
              <Button variant="ghost" size="sm" class="chip-btn chip-btn--remove" onclick={() => form.removeId(id)} aria-label={`Retirer ${id}`} title="Retirer">
                <X class="ico-sm" aria-hidden="true" />
              </Button>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    {/snippet}
  </SettingRow>

  {@render saveRow()}
</SettingGroup>

<style>
  .token-line, .add-line { display: flex; gap: var(--sp-3); align-items: center; }
  .token-line :global(.ctl-input) { width: 280px; max-width: 100%; }
  .add-line { width: 100%; }
  /* Nom du salon résolu à gauche de son ID : on reconnaît le salon sans ouvrir Discord. */
  .ch-line { display: flex; align-items: center; gap: var(--sp-4); min-width: 0; }
  .ch-name { font-size: var(--fs-sm); color: var(--color-subtext); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 16rem; }
  .add-line :global(.ctl-input) { flex: 1; min-width: 0; }
</style>

<!-- OpenSubtitlesTab.svelte — Paramètres › OpenSubtitles : Activation · Identifiants · Quota · Langues préférées · Attribution.
     Enregistrement explicite (bouton « Enregistrer » du pied de fenêtre, voir SettingsOpenSubtitlesWindow) : les champs
     sont un brouillon (`openSubtitlesSettings.draft`). Les secrets enregistrés ne sont jamais affichés ni relus ici :
     un champ vide = inchangé (le placeholder le rappelle). « Révéler » ne montre que ce qui vient d'être saisi. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { ChevronDown, ChevronUp } from "@lucide/svelte";
  import { Badge, Button, Field, Note, SettingColumn, SettingGroup, SettingPage, SettingRow, Switch } from "#components/base";
  import OpenSubtitlesAttribution from "./OpenSubtitlesAttribution.svelte";
  import { openSubtitlesSettings as os } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
  import { SECRET_MASK, activationStatus, languageEntries, quotaLine, resetIn } from "#lib/stores/prefs/opensubtitlesModel";

  const KEY_ID = "os-api-key";
  const USER_ID = "os-username";
  const PASS_ID = "os-password";

  let showKey = $state(false);
  let showPass = $state(false);

  onMount(() => {
    void os.load().then(() => { if (os.configured) void os.refreshQuota(); });
  });

  const entries = $derived(languageEntries(os.draft.languages));
  const ranked = $derived(os.draft.languages);
  const reset = $derived(resetIn(os.quota?.reset_at ?? null, Date.now()));
  const keyPlaceholder = $derived(os.hasApiKey ? `${SECRET_MASK} (enregistrée)` : "Clé API OpenSubtitles");
  const passPlaceholder = $derived(os.hasPassword ? `${SECRET_MASK} (enregistré)` : "Mot de passe");
</script>

<!-- Page à navigation : une section à la fois (activation, identifiants, langues, quota, attribution). -->
<SettingPage title="OpenSubtitles" nav heading description="Recherche et téléchargement de sous-titres depuis l'inspecteur.">
  <SettingColumn>
  <SettingGroup title="Activation">
    <SettingRow
      title="Activer la recherche OpenSubtitles"
      description={activationStatus(os.draft.enabled, os.isIncomplete)}
      descriptionTone={os.isIncomplete ? "warn" : "default"}
    >
      <Switch
        checked={os.draft.enabled}
        label="Activer la recherche OpenSubtitles"
        disabled={!os.loaded || os.saving}
        onchange={(v) => os.setEnabled(v)}
      />
    </SettingRow>
    <Note>La recherche et le téléchargement de sous-titres nécessitent une clé API et un compte opensubtitles.com. Les identifiants sont chiffrés localement.</Note>
  </SettingGroup>

  <SettingGroup title="Identifiants">
    <SettingRow title="Clé API" for={KEY_ID} stacked description="Une valeur déjà enregistrée n'est jamais affichée : laissez le champ vide pour la conserver.">
      <div class="line">
        <Field
          id={KEY_ID}
          type={showKey ? "text" : "password"}
          mono
          autocomplete="off"
          spellcheck={false}
          placeholder={keyPlaceholder}
          value={os.draft.apiKey}
          oninput={(e: Event) => os.setApiKey((e.currentTarget as HTMLInputElement).value)}
          disabled={!os.loaded}
        />
        <Button variant="secondary" disabled={os.draft.apiKey === ""} onclick={() => (showKey = !showKey)}>{showKey ? "Masquer" : "Révéler"}</Button>
      </div>
    </SettingRow>
    <SettingRow title="Identifiant" for={USER_ID} stacked>
      <div class="line">
        <Field
          id={USER_ID}
          autocomplete="off"
          spellcheck={false}
          placeholder="Identifiant opensubtitles.com"
          value={os.draft.username}
          oninput={(e: Event) => os.setUsername((e.currentTarget as HTMLInputElement).value)}
          disabled={!os.loaded}
        />
      </div>
    </SettingRow>
    <SettingRow title="Mot de passe" for={PASS_ID} stacked>
      <div class="line">
        <Field
          id={PASS_ID}
          type={showPass ? "text" : "password"}
          autocomplete="new-password"
          spellcheck={false}
          placeholder={passPlaceholder}
          value={os.draft.password}
          oninput={(e: Event) => os.setPassword((e.currentTarget as HTMLInputElement).value)}
          disabled={!os.loaded}
        />
        <Button variant="secondary" disabled={os.draft.password === ""} onclick={() => (showPass = !showPass)}>{showPass ? "Masquer" : "Révéler"}</Button>
      </div>
    </SettingRow>
    <SettingRow title="Tester la connexion" description="Teste la saisie non enregistrée ; un champ vide utilise la valeur enregistrée.">
      <Button variant="secondary" busy={os.testing} onclick={() => os.testConnection()}>Tester la connexion</Button>
      {#snippet below()}
        {#if os.testResult}
          <p class="test-result" role="status">
            <Badge tone={os.testResult.ok ? "success" : "danger"}>{os.testResult.ok ? "OK" : "Erreur"}</Badge>
            <span class:test-result--error={!os.testResult.ok}>{os.testResult.message}</span>
          </p>
        {/if}
      {/snippet}
    </SettingRow>
    <Note>Créez un compte gratuit et une clé API sur opensubtitles.com.</Note>
  </SettingGroup>
  </SettingColumn>

  <SettingColumn>
  <SettingGroup title="Langues préférées">
    {#each entries as l (l.code)}
      {@const rank = ranked.indexOf(l.code)}
      <SettingRow title={l.label} description={rank >= 0 ? `Préférence n° ${rank + 1}` : undefined}>
        {#if rank >= 0}
          <Button variant="ghost" size="sm" aria-label={`Monter ${l.label}`} disabled={rank === 0} onclick={() => os.moveLanguage(l.code, -1)}><ChevronUp class="ico" /></Button>
          <Button variant="ghost" size="sm" aria-label={`Descendre ${l.label}`} disabled={rank === ranked.length - 1} onclick={() => os.moveLanguage(l.code, 1)}><ChevronDown class="ico" /></Button>
        {/if}
        <Switch checked={rank >= 0} label={l.label} disabled={!os.loaded} onchange={() => os.toggleLanguage(l.code)} />
      </SettingRow>
    {/each}
    <Note>Les langues sont envoyées à l'API pour filtrer les résultats.</Note>
  </SettingGroup>
  </SettingColumn>

  <SettingColumn>
  <SettingGroup title="Quota">
    <SettingRow
      title="Quota restant"
      description={reset ? `Réinitialisation : ${reset}.` : "L'heure de remise à zéro n'est connue qu'après un refus pour quota épuisé."}
    >
      <span class="value">{os.quotaLoading ? "…" : quotaLine(os.quota)}</span>
      <Button variant="secondary" disabled={os.quotaLoading || !os.configured} onclick={() => os.refreshQuota()}>Actualiser</Button>
    </SettingRow>
    {#if os.quotaError}<Note tone="warn">{os.quotaError}</Note>{/if}
    <Note>Un téléchargement consomme 1 unité de quota, même en cas d'échec.</Note>
  </SettingGroup>

  <SettingGroup title="Attribution" padded>
    <OpenSubtitlesAttribution />
  </SettingGroup>
  </SettingColumn>
</SettingPage>

<style>
  .line { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2, 8px); }
  .line :global(input) { flex: 1 1 18rem; min-width: 12rem; }
  .value { font-size: var(--fs-sm); color: var(--color-text); font-variant-numeric: tabular-nums; }
  .test-result { margin: var(--sp-2, 8px) 0 0; display: flex; align-items: center; gap: var(--sp-2, 8px); font-size: var(--fs-sm); color: var(--color-text); }
  .test-result--error { color: var(--color-danger); }
</style>

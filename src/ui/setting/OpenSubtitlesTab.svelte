<!-- OpenSubtitlesTab.svelte — Paramètres › OpenSubtitles : trois panneaux sur toute la fenêtre, recherche et quota, compte, langues.
     Enregistrement explicite (barre du pied, voir SettingsOpenSubtitlesWindow) : les champs sont un brouillon
     (`openSubtitlesSettings.draft`). Les secrets enregistrés ne sont jamais affichés ni relus ici : un champ vide =
     inchangé (le placeholder le rappelle). « Révéler » ne montre que ce qui vient d'être saisi. -->
<script lang="ts">
  import { ask } from "@tauri-apps/plugin-dialog";
  import { ChevronDown, ChevronUp } from "@lucide/svelte";
  import { Button, Field, Switch } from "#components/base";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import { openSubtitlesSettings as os } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
  import { OS_FIELD_IDS, SECRET_MASK, languageEntries, resetIn } from "#lib/stores/prefs/opensubtitlesModel";

  let showKey = $state(false);
  let showPass = $state(false);

  // Une langue hors liste reste affichée tant que son retrait n'est pas enregistré : la liste ne bouge pas.
  const entries = $derived(languageEntries([...new Set([...os.saved.languages, ...os.draft.languages])]));
  const ranked = $derived(os.draft.languages);
  const reset = $derived(resetIn(os.quota?.reset_at ?? null, Date.now()));

  async function clearCredentials() {
    const ok = await ask("Supprimer la clé API, l'identifiant et le mot de passe OpenSubtitles enregistrés ?", {
      title: "Supprimer les identifiants",
      kind: "warning",
      okLabel: "Supprimer",
      cancelLabel: "Annuler",
    });
    if (ok) await os.clearCredentials();
  }
</script>

<div class="ost">
  <ServicePanel title="Recherche en ligne" note="Disponible dans l'inspecteur, onglet Sous-titres">
    {#snippet actions()}
      <Switch checked={os.draft.enabled} label="Chercher des sous-titres sur OpenSubtitles" disabled={!os.loaded || os.saving} onchange={(v) => os.setEnabled(v)} />
    {/snippet}
    <div class="ost-quota"><strong class:unknown={os.quota?.remaining == null}>{os.quota?.remaining ?? "—"}</strong><span>{os.quota?.remaining === 1 ? "téléchargement restant" : "téléchargements restants"} aujourd'hui</span></div>
    <ServiceRow label="Remise à zéro" detail={os.quotaError ?? "Partagé avec votre compte OpenSubtitles"} tone={os.quotaError ? "error" : undefined}>
      <span class="ost-side">{reset ?? (os.quota ? "Connue une fois épuisé" : "Pas encore connue")}</span>
    </ServiceRow>
    <div class="ost-count"><span>Ce qui compte</span><small>Chaque téléchargement, même s'il échoue. Chercher ne compte pas.</small></div>
    <div class="ost-end"><Button variant="secondary" busy={os.quotaLoading} disabled={!os.configured} onclick={() => os.refreshQuota()}>Actualiser le quota</Button></div>
  </ServicePanel>

  <ServicePanel title="Compte">
    {#snippet actions()}<span class={["ost-side", os.loaded && (os.configured ? "ok" : os.draft.enabled && "warn")]}>{!os.loaded ? "" : os.configured ? "Configuré" : "À compléter"}</span>{/snippet}
    <div class="ost-field">
      <label for={OS_FIELD_IDS.key}>Clé API</label>
      <div class="ost-line">
        <Field id={OS_FIELD_IDS.key} type={showKey ? "text" : "password"} mono autocomplete="off" spellcheck={false} disabled={!os.loaded}
          placeholder={os.hasApiKey ? `${SECRET_MASK} (enregistrée)` : "Collez votre clé"} value={os.draft.apiKey}
          oninput={(e: Event) => os.setApiKey((e.currentTarget as HTMLInputElement).value)} />
        <Button variant="ghost" class="ost-show" disabled={os.draft.apiKey === ""} aria-label={showKey ? "Masquer la clé" : "Révéler la clé"} onclick={() => (showKey = !showKey)}>{showKey ? "Masquer" : "Révéler"}</Button>
      </div>
      <small>Compte gratuit et clé API sur opensubtitles.com.</small>
    </div>
    <div class="ost-field">
      <label for={OS_FIELD_IDS.user}>Identifiant</label>
      <div class="ost-line">
        <Field id={OS_FIELD_IDS.user} autocomplete="off" spellcheck={false} disabled={!os.loaded} placeholder="Identifiant opensubtitles.com" value={os.draft.username}
          oninput={(e: Event) => os.setUsername((e.currentTarget as HTMLInputElement).value)} />
      </div>
    </div>
    <div class="ost-field">
      <label for={OS_FIELD_IDS.pass}>Mot de passe</label>
      <div class="ost-line">
        <Field id={OS_FIELD_IDS.pass} type={showPass ? "text" : "password"} autocomplete="new-password" spellcheck={false} disabled={!os.loaded}
          placeholder={os.hasPassword ? `${SECRET_MASK} (enregistré)` : "Mot de passe"} value={os.draft.password}
          oninput={(e: Event) => os.setPassword((e.currentTarget as HTMLInputElement).value)} />
        <Button variant="ghost" class="ost-show" disabled={os.draft.password === ""} aria-label={showPass ? "Masquer le mot de passe" : "Révéler le mot de passe"} onclick={() => (showPass = !showPass)}>{showPass ? "Masquer" : "Révéler"}</Button>
      </div>
      <small>Un champ vide garde la valeur enregistrée. Tout est chiffré sur ce PC.</small>
    </div>
    <div class="ost-end"><Button variant="danger" class="ost-del" disabled={os.saving || (!os.hasApiKey && !os.hasPassword && os.saved.username === "")} onclick={clearCredentials}>Supprimer les identifiants…</Button></div>
  </ServicePanel>

  <ServicePanel title="Langues">
    {#snippet actions()}<span class="ost-side">{ranked.length === 0 ? "Toutes" : `${ranked.length} choisie${ranked.length > 1 ? "s" : ""}`}</span>{/snippet}
    <ul>
      {#each entries as l (l.code)}
        {@const rank = ranked.indexOf(l.code)}
        <li>
          <label><input type="checkbox" checked={rank >= 0} disabled={!os.loaded} onchange={() => os.toggleLanguage(l.code)} /><span>{l.label}</span></label>
          <span class="ost-rank">{rank < 0 ? "" : rank === 0 ? "1er choix" : `${rank + 1}e choix`}</span>
          <Button variant="ghost" size="sm" aria-label="Monter {l.label}" disabled={rank <= 0} onclick={() => os.moveLanguage(l.code, -1)}><ChevronUp class="ico" /></Button>
          <Button variant="ghost" size="sm" aria-label="Descendre {l.label}" disabled={rank < 0 || rank === ranked.length - 1} onclick={() => os.moveLanguage(l.code, 1)}><ChevronDown class="ico" /></Button>
        </li>
      {/each}
    </ul>
    <small>Seules ces langues sont demandées, dans cet ordre de préférence.</small>
  </ServicePanel>
</div>

<style>
  .ost { flex: 1 0 auto; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-6); }
  small { font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .ost-quota { display: grid; margin-top: var(--sp-4); padding: var(--sp-6) 0; border-top: 1px solid var(--color-border); font-size: var(--fs-xs); color: var(--color-subtext); }
  .ost-quota strong { font-family: var(--font-display); font-size: calc(var(--fs-display) * 2); font-weight: 600; line-height: 1.2; font-variant-numeric: tabular-nums; color: var(--color-text); }
  .ost-quota .unknown { color: var(--color-subtext2); }
  .ost-count { flex: 1 0 auto; display: grid; align-content: center; max-height: calc(var(--ctl-h-lg) * 3); padding: var(--sp-4) 0; border-top: 1px solid var(--color-border); font-size: var(--fs-body-lg); color: var(--color-text); }
  .ost-side { flex: none; font-size: var(--fs-sm); color: var(--color-subtext); }
  .ost-side.ok { color: var(--color-success); }
  .ost-side.warn { color: var(--color-warning); }
  .ost-field { flex: 1 0 auto; display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: var(--sp-3); max-height: calc(var(--ctl-h-lg) * 4); padding: var(--sp-5) 0; border-top: 1px solid var(--color-border); font-size: var(--fs-body-lg); color: var(--color-text); }
  .ost-line { display: flex; align-items: center; gap: var(--sp-3); }
  .ost-line :global(.ctl-input) { flex: 1 1 0; min-width: 0; }
  :global(.btn.ost-show) { min-width: calc(var(--ctl-h-lg) * 2 + var(--sp-4)); }
  .ost-end { margin-top: auto; padding-top: var(--sp-5); }
  .ost-end :global(.btn.ost-del:not(:hover, :active)) { background-color: transparent; border-color: var(--color-border2); }
  ul { flex: 1 0 auto; display: flex; flex-direction: column; margin: 0 0 var(--sp-5); padding: 0; list-style: none; }
  li { flex: 1 0 auto; display: flex; align-items: center; gap: var(--sp-2); min-width: 0; min-height: var(--ctl-h-md); max-height: calc(var(--ctl-h-lg) * 2); border-top: 1px solid var(--color-border); }
  li label { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: var(--sp-4); font-size: var(--fs-body-lg); color: var(--color-text); }
  /* Largeur réservée au rang : cocher une langue ne resserre pas son nom. */
  .ost-rank { flex: none; min-width: calc(var(--ctl-h-lg) + var(--sp-5)); text-align: right; font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
  @container win (max-width: 980px) {
    .ost { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .ost > :global(:last-child) { grid-column: 1 / -1; }
  }
  @container win (max-width: 660px) {
    .ost { grid-template-columns: minmax(0, 1fr); }
  }
</style>

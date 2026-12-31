<!-- OpenSubtitlesTab.svelte — Paramètres › OpenSubtitles : quatre chiffres clés cliquables (StatStrip), chacun ouvre ses
     réglages en pleine largeur : recherche, compte, quota, langues.
     Enregistrement explicite (barre du pied, voir SettingsOpenSubtitlesWindow) : les champs sont un brouillon
     (`openSubtitlesSettings.draft`). Les secrets enregistrés ne sont jamais affichés ni relus ici : un champ vide =
     inchangé (le placeholder le rappelle). « Révéler » ne montre que ce qui vient d'être saisi. -->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { ask } from "@tauri-apps/plugin-dialog";
  import { ChevronDown, ChevronUp } from "@lucide/svelte";
  import { Button, Field, SettingPage, SettingRow, StatStrip, Switch, type StatCell } from "#components/base";
  import OpenSubtitlesAttribution from "./OpenSubtitlesAttribution.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { openSubtitlesSettings as os } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
  import { SECRET_MASK, activationStatus, languageEntries, quotaLine, resetIn } from "#lib/stores/prefs/opensubtitlesModel";
  import { openSubtitlesCell, type OpenSubtitlesCell } from "#lib/ui/settingCells";

  const KEY_ID = "os-api-key";
  const USER_ID = "os-username";
  const PASS_ID = "os-password";

  let showKey = $state(false);
  let showPass = $state(false);

  let cell = $state<OpenSubtitlesCell>("on");
  let picked = false;
  const open = (id: OpenSubtitlesCell) => { picked = true; cell = id; };
  // Réglage choisi dans la palette, la recherche ou le menu : ouvre sa case avant que l'espace n'y défile.
  $effect(() => {
    const p = windows.pendingAnchor;
    const id = p?.id === "settings-opensubtitles" ? openSubtitlesCell(p.anchor) : null;
    if (id) untrack(() => open(id));
  });

  onMount(() => {
    void os.load().then(() => {
      if (os.configured) void os.refreshQuota();
      else if (!picked) cell = "account"; // la page s'ouvre sur ce qui reste à faire
    });
  });

  // Une langue hors liste reste affichée tant que son retrait n'est pas enregistré : la grille ne bouge pas.
  const entries = $derived(languageEntries([...new Set([...os.saved.languages, ...os.draft.languages])]));
  const ranked = $derived(os.draft.languages);
  const reset = $derived(resetIn(os.quota?.reset_at ?? null, Date.now()));
  const cells = $derived.by((): StatCell<OpenSubtitlesCell>[] => {
    const first = entries.find((l) => l.code === ranked[0]), more = ranked.length - 1;
    return [
      {
        id: "on", label: "Recherche",
        ...(!os.draft.enabled ? { value: "Désactivée", detail: "Rien n'est cherché en ligne", tone: "off" as const }
          : os.isIncomplete ? { value: "En attente", detail: "Il manque des identifiants", tone: "warn" as const }
          : { value: "Active", detail: "Dans l'inspecteur", tone: "ok" as const }),
      },
      { id: "account", label: "Compte", value: os.configured ? "Configuré" : "À compléter", detail: os.draft.username || "Aucun identifiant", tone: os.configured ? "ok" : os.draft.enabled ? "warn" : "off" },
      {
        id: "quota", label: "Quota", value: quotaLine(os.quota),
        detail: reset ? `Remise à zéro ${reset}` : os.quota ? "Restants aujourd'hui" : "Pas encore demandé", tone: os.quota?.remaining === 0 ? "warn" : os.quota ? "ok" : "off",
      },
      { id: "langs", label: "Langues", value: first?.label ?? "Toutes", detail: more > 0 ? `et ${more} autre${more > 1 ? "s" : ""}` : first ? "Une seule langue" : "Aucune préférence", tone: first ? "ok" : "off" },
    ];
  });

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

<SettingPage title="OpenSubtitles" heading description="Recherche et téléchargement de sous-titres depuis l'inspecteur.">
  <StatStrip items={cells} label="OpenSubtitles" value={cell} onpick={open}>
    {#if cell === "on"}
      <SettingRow title="Chercher des sous-titres sur OpenSubtitles" description={activationStatus(os.draft.enabled, os.isIncomplete)} descriptionTone={os.isIncomplete ? "warn" : "default"}>
        <Switch checked={os.draft.enabled} label="Chercher des sous-titres sur OpenSubtitles" disabled={!os.loaded || os.saving} onchange={(v) => os.setEnabled(v)} />
      </SettingRow>
    {:else if cell === "account"}
      <div class="acc">
        <div class="acc-field">
          <label for={KEY_ID}>Clé API</label>
          <div class="acc-line">
            <Field id={KEY_ID} type={showKey ? "text" : "password"} mono autocomplete="off" spellcheck={false} disabled={!os.loaded}
              placeholder={os.hasApiKey ? `${SECRET_MASK} (enregistrée)` : "Collez votre clé"} value={os.draft.apiKey}
              oninput={(e: Event) => os.setApiKey((e.currentTarget as HTMLInputElement).value)} />
            <Button variant="ghost" class="acc-show" disabled={os.draft.apiKey === ""} aria-label={showKey ? "Masquer la clé" : "Révéler la clé"} onclick={() => (showKey = !showKey)}>{showKey ? "Masquer" : "Révéler"}</Button>
          </div>
        </div>
        <div class="acc-field">
          <label for={USER_ID}>Identifiant</label>
          <div class="acc-line">
            <Field id={USER_ID} autocomplete="off" spellcheck={false} disabled={!os.loaded} placeholder="Identifiant opensubtitles.com" value={os.draft.username}
              oninput={(e: Event) => os.setUsername((e.currentTarget as HTMLInputElement).value)} />
          </div>
        </div>
        <div class="acc-field">
          <label for={PASS_ID}>Mot de passe</label>
          <div class="acc-line">
            <Field id={PASS_ID} type={showPass ? "text" : "password"} autocomplete="new-password" spellcheck={false} disabled={!os.loaded}
              placeholder={os.hasPassword ? `${SECRET_MASK} (enregistré)` : "Mot de passe"} value={os.draft.password}
              oninput={(e: Event) => os.setPassword((e.currentTarget as HTMLInputElement).value)} />
            <Button variant="ghost" class="acc-show" disabled={os.draft.password === ""} aria-label={showPass ? "Masquer le mot de passe" : "Révéler le mot de passe"} onclick={() => (showPass = !showPass)}>{showPass ? "Masquer" : "Révéler"}</Button>
          </div>
        </div>
      </div>
      <p class="line line--wrap">Compte gratuit et clé API sur opensubtitles.com. Laissez un champ vide pour garder la valeur enregistrée. Tout est chiffré sur ce PC.</p>
      <div class="acc-test">
        <Button variant="secondary" busy={os.testing} onclick={() => os.testConnection()}>Tester la connexion</Button>
        <p class={["line", os.testResult && (os.testResult.ok ? "line--ok" : "line--error")]} role="status" title={os.testResult?.message}>{os.testResult?.message ?? ""}</p>
        <Button variant="danger" disabled={os.saving || (!os.hasApiKey && !os.hasPassword && os.saved.username === "")} onclick={clearCredentials}>Supprimer les identifiants…</Button>
      </div>
    {:else if cell === "quota"}
      <SettingRow title="Téléchargements restants : {os.quota?.remaining ?? 'inconnu'}" description="Chaque téléchargement compte, même s'il échoue. {reset ? `Remise à zéro ${reset}.` : "L'heure de remise à zéro n'est connue qu'une fois le quota épuisé."}">
        <Button variant="secondary" busy={os.quotaLoading} disabled={!os.configured} onclick={() => os.refreshQuota()}>Actualiser</Button>
      </SettingRow>
      <p class={["line", os.quotaError && "line--warn"]} role="status" title={os.quotaError}>{os.quotaError ?? ""}</p>
    {:else}
      <ul class="langs">
        {#each entries as l (l.code)}
          {@const rank = ranked.indexOf(l.code)}
          <li>
            <label><input type="checkbox" checked={rank >= 0} disabled={!os.loaded} onchange={() => os.toggleLanguage(l.code)} /><span>{l.label}</span></label>
            <span class="langs-rank">{rank < 0 ? "" : rank === 0 ? "1er choix" : `${rank + 1}e choix`}</span>
            <Button variant="ghost" size="sm" aria-label="Monter {l.label}" disabled={rank <= 0} onclick={() => os.moveLanguage(l.code, -1)}><ChevronUp class="ico" /></Button>
            <Button variant="ghost" size="sm" aria-label="Descendre {l.label}" disabled={rank < 0 || rank === ranked.length - 1} onclick={() => os.moveLanguage(l.code, 1)}><ChevronDown class="ico" /></Button>
          </li>
        {/each}
      </ul>
      <p class="line line--wrap">Seules ces langues sont demandées. Les flèches changent l'ordre de préférence ; les langues restent à leur place.</p>
    {/if}
  </StatStrip>
  <OpenSubtitlesAttribution inline />
</SettingPage>

<style>
  .acc { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-5) var(--sp-7); }
  .acc-field { min-width: 0; display: grid; gap: var(--sp-2); font-size: var(--fs-body-lg); color: var(--color-text); }
  .acc-line { display: flex; align-items: center; gap: var(--sp-3); }
  .acc-line :global(input) { flex: 1 1 0; min-width: 0; }
  :global(.btn.acc-show) { min-width: calc(var(--ctl-h-lg) * 2 + var(--sp-4)); }
  .acc-test { display: flex; align-items: center; gap: var(--sp-5); }
  .acc-test .line { flex: 1 1 0; min-width: 0; }
  /* Une ligne réservée au résultat : il apparaît sans rien déplacer. */
  .line { margin: 0; min-height: 1.42em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .line--wrap { white-space: normal; }
  .line--ok { color: var(--color-success); }
  .line--warn { color: var(--color-warning); }
  .line--error { color: var(--color-danger); }
  .langs { margin: 0; padding: 0; list-style: none; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1px; background: var(--color-border); border: 1px solid var(--color-border); border-radius: var(--r-ctl); overflow: hidden; }
  .langs li { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; min-height: var(--ctl-h-lg); padding: 0 var(--sp-4) 0 var(--sp-5); background: var(--color-layer-1); }
  .langs label { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: var(--sp-4); font-size: var(--fs-sm); color: var(--color-text); }
  /* Largeur réservée au rang : cocher une langue ne resserre pas son nom. */
  .langs-rank { flex: none; min-width: calc(var(--ctl-h-lg) + var(--sp-5)); text-align: right; font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
  @container win (max-width: 760px) {
    .acc { grid-template-columns: minmax(0, 1fr); }
    .langs { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
</style>

<script lang="ts">
  /**
   * Nommage › Banc d'essai : un nom de fichier brut collé passe dans `clean_filename` (backend) puis dans les réglages
   * de nommage actuels. Le nom généré sur le fichier sélectionné est dans le bandeau commun (NamingPreviewBar).
   */
  import { Field, Note, SettingPage, SettingStats } from "#components/base";
  import type { StatItem } from "#components/base/SettingStats.svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { CleanedName } from "#lib/stores/types";

  // ── Test de nom en direct ──────────────────────────────────────────────────
  // Passe le nom brut collé dans `clean_filename` (backend Rust, donc avec la
  // liste actuelle des groupes de release) puis applique les réglages de
  // nommage courants. Aucun fichier n'a besoin d'être importé.

  let testInput = $state("");
  let testCleaned = $state<CleanedName | null>(null);
  let testError = $state("");
  let testLoading = $state(false);
  let testSeq = 0; // ignore les réponses obsolètes si l'utilisateur tape vite

  $effect(() => {
    const raw = testInput.trim();
    const videoCodec = encoder.videoCodec;   // lu hors du timer : le nom suggéré suit le codec choisi
    if (!raw) {
      testCleaned = null;
      testError = "";
      testLoading = false;
      return;
    }
    testLoading = true;
    const seq = ++testSeq;
    const timer = setTimeout(() => {
      invoke<CleanedName>("clean_filename", {
        raw,
        audioLangs: [],
        subLangs: [],
        videoCodec,
      })
        .then((r) => {
          if (seq !== testSeq) return;
          testCleaned = r;
          testError = "";
        })
        .catch((e) => {
          if (seq !== testSeq) return;
          testCleaned = null;
          testError = String(e);
        })
        .finally(() => {
          if (seq === testSeq) testLoading = false;
        });
    }, 200);
    return () => clearTimeout(timer);
  });

  // Nom final avec les réglages actuels (sans pistes : tag audio vide).
  // Dépend de `encoder.*` via getDisplayName, donc se met à jour si les
  // réglages changent pendant que l'onglet est ouvert.
  let testFinalName = $derived.by(() => {
    if (!testCleaned) return "";
    return encoder.getDisplayName({
      cleaned: testCleaned,
      output_name: "",
      path: "",
      filename: testInput.trim(),
      size_mb: 0,
      duration_secs: 0,
      fps: 0,
      audio_langs: [],
      sub_langs: [],
      streams: [],
      status: "ready",
      output_ext: ".mkv",
      sub_extract_status: "none",
      external_subs: [],
    });
  });

  let testFields = $derived(
    testCleaned
      ? [
          { key: "Titre", val: testCleaned.title },
          { key: "Année", val: testCleaned.year },
          { key: "Saison/Épisode", val: testCleaned.season_episode },
          { key: "Édition", val: testCleaned.edition },
          { key: "Résolution", val: testCleaned.resolution },
          { key: "Source", val: testCleaned.source },
          { key: "HDR", val: testCleaned.hdr },
          { key: "Plateforme", val: testCleaned.provider },
        ]
      : [],
  );

  // Direction B : chiffres clés en tête de page.
  const stats = $derived.by((): StatItem[] => {
    const empty = !testInput.trim();
    const found = testFields.filter((f) => f.val).length;
    return [
      { label: "État", value: empty ? "En attente" : testError ? "Erreur" : testLoading ? "Analyse…" : "Analysé", detail: empty ? "Collez un nom de fichier" : testError ? "Le backend a refusé ce nom" : "Avec les réglages actuels", tone: empty ? "off" : testError ? "error" : testLoading ? "busy" : "ok" },
      { label: "Champs reconnus", value: testCleaned ? `${found} / ${testFields.length}` : "—", detail: "Titre, année, saison, source…", tone: testCleaned ? (found ? "ok" : "warn") : "off" },
      { label: "Titre extrait", value: testCleaned?.title || "—", detail: testCleaned?.title ? "Après retrait des mots exclus" : "Aucun titre", tone: testCleaned?.title ? "ok" : "off" },
      { label: "Nom final", value: testFinalName ? `${testFinalName.length} caractères` : "—", detail: testFinalName ? "Extension comprise" : "Rien à nommer", tone: testFinalName ? "ok" : "off" },
    ];
  });
</script>

<!-- Maquette L4-13 : le champ pleine largeur sous son titre, puis deux cartes : ce que le backend extrait, et le nom. -->
<SettingPage title="Banc d'essai" heading description="Tester un nom de fichier brut sans l'importer : ce que l'analyse en extrait, et le nom produit par les réglages actuels.">
  {#snippet intro()}<SettingStats items={stats} label="Banc d'essai" />{/snippet}
  <!-- Direction B : le champ dans une carte pleine largeur, puis les deux cartes de résultat côte à côte. -->
  <div class="bt">
    <section class="bt-in" aria-labelledby="bt-title">
      <header class="bt-head">
        <h3 id="bt-title" class="bt-h">Tester un nom de fichier brut</h3>
        <p class="bt-d">Collez un nom de fichier : il est analysé avec vos mots exclus actuels (groupes de release).</p>
      </header>
      <div class="bt-body">
      <Field
        id="pv-test-input"
        size="lg"
        mono
        class="w-full"
        aria-label="Nom de fichier brut"
        bind:value={testInput}
        placeholder="ex : [SubsPlease] Show Name - 05 (1080p) [ABCD1234].mkv"
        spellcheck="false"
        autocomplete="off"
      />
      {#if testError}
        <p class="test-error font-mono" role="alert">{testError}</p>
      {:else if testInput.trim() === ""}
        <Note>Un groupe encore présent dans « Titre » n'est pas reconnu : ajoutez-le dans Nommage › Mots exclus.</Note>
      {/if}
      </div>
    </section>

    {#if testCleaned && !testError}
      <div class="bt-cards" class:opacity-60={testLoading}>
        <section class="bt-card" aria-labelledby="bt-clean">
          <h3 id="bt-clean" class="bt-h">Résultat de clean_filename</h3>
          <dl class="bt-dl">
            {#each testFields as f (f.key)}
              <dt>{f.key}</dt><dd class={["val", !f.val && "val--empty"]}>{f.val || "—"}</dd>
            {/each}
          </dl>
        </section>
        <section class="bt-card" aria-labelledby="bt-res">
          <h3 id="bt-res" class="bt-h">Résultat</h3>
          <p class="bt-d">Réglages actuels, sans pistes.</p>
          <span class="bt-k">Nom suggéré (backend)</span>
          <div class="name">{testCleaned.suggested || "—"}</div>
          <span class="bt-k">Nom final</span>
          <div class="name name--final">{testFinalName || "—"}</div>
        </section>
      </div>
    {:else}
      <section class="bt-card bt-card--empty" aria-labelledby="bt-res">
        <h3 id="bt-res" class="bt-h">Résultat</h3>
        <p class="empty">Le détail (titre, saison, source, provider…) et le nom final apparaissent ici.</p>
      </section>
    {/if}
  </div>
</SettingPage>

<style>
  .bt { display: flex; flex-direction: column; gap: var(--sp-5); min-width: 0; }
  .bt-in {
    display: flex; flex-direction: column; overflow: hidden;
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .bt-head { padding: var(--sp-5) var(--sp-5) var(--sp-4); border-bottom: 1px solid var(--color-border); }
  .bt-body { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-5); }
  .bt-h { margin: 0; font-family: var(--font-display); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .bt-d { margin: 2px 0 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .bt-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-5); align-items: stretch; }
  @media (max-width: 1100px) { .bt-cards { grid-template-columns: minmax(0, 1fr); } }
  .bt-card {
    display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0;
    padding: var(--sp-5); background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .bt-dl { display: grid; grid-template-columns: 9rem minmax(0, 1fr); gap: var(--sp-3) var(--sp-5); margin: var(--sp-4) 0 0; font-size: var(--fs-body-lg); }
  .bt-dl dt { color: var(--color-subtext); }
  .bt-dl dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
  .bt-k { margin-top: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); }
  .val { color: var(--color-text); }
  .val--empty { color: var(--color-subtext2); }
  .name { font-size: var(--fs-body-lg); line-height: 1.5; color: var(--color-text); word-break: break-all; }
  .name--final { font-size: var(--fs-subtitle); font-weight: 600; }
  .test-error { margin: 0; font-size: var(--fs-xs); color: var(--color-danger); word-break: break-all; }
  .empty { margin: var(--sp-2) 0 0; font-size: var(--fs-sm); color: var(--color-subtext); }
</style>

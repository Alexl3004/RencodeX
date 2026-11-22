// fadeIn.ts — action Svelte sur <img> : une image encore en chargement part transparente et apparaît en fondu
// (`--dur-base`, app.css `img.img-fading` / `img.img-fade-in`). Une image déjà chargée (cache) s'affiche tout de suite,
// sans effet. Changement de `src` : même règle pour la nouvelle image. Échec de chargement : l'image n'est plus masquée
// (le composant gère déjà son repli).
export function fadeIn(img: HTMLImageElement) {
  const done = () => {
    if (!img.classList.contains("img-fading")) return;
    img.classList.remove("img-fading");
    img.classList.add("img-fade-in");
  };
  const arm = () => {
    img.classList.remove("img-fade-in");
    if (img.complete && img.naturalWidth > 0) return;
    img.classList.add("img-fading");
  };
  // Nouvelle source posée par le composant : réarmer avant le chargement.
  const mo = new MutationObserver(() => arm());
  mo.observe(img, { attributes: true, attributeFilter: ["src"] });
  img.addEventListener("load", done);
  img.addEventListener("error", done);
  arm();
  return {
    destroy() {
      mo.disconnect();
      img.removeEventListener("load", done);
      img.removeEventListener("error", done);
    },
  };
}

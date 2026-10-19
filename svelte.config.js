import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
  preprocess: vitePreprocess(),
  compilerOptions: {
    runes: true
  },
  vitePlugin: {
    // Le projet est en mode runes ; @number-flow/svelte est écrit en syntaxe Svelte 4 et doit rester
    // compilé en mode « legacy » (les autres dépendances, ex. layerchart, restent en runes).
    dynamicCompileOptions({ filename }) {
      if (filename.replace(/\\/g, '/').includes('/node_modules/@number-flow/')) return { runes: false };
    }
  },
  kit: {
    adapter: adapter(),
    alias: {
      $components: 'src/ui',
      $lib: 'src/lib'
    }
  }
};

export default config;
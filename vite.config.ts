import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    tailwindcss(),
    sveltekit({
      preprocess: vitePreprocess(),
      compilerOptions: {
        runes: true
      },
      // Le projet est en mode runes ; @number-flow/svelte est écrit en syntaxe Svelte 4 et doit rester
      // compilé en mode « legacy » (les autres dépendances, ex. layerchart, restent en runes).
      dynamicCompileOptions({ filename }: { filename: string }) {
        if (filename.replace(/\\/g, '/').includes('/node_modules/@number-flow/')) return { runes: false };
      },
      adapter: adapter(),
      alias: {
        $components: 'src/ui',
        $lib: 'src/lib'
      }
    })
  ],
  server: {
    fs: {
      allow: ['.']
    }
  }
});
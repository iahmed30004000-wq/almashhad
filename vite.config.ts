import { defineConfig, type Plugin } from 'vite';

/** يحوّل سكربت الوحدة إلى سكربت عادي مؤجَّل: الموقع المبني بيشتغل حتى لو انفتح كملف (بلا خادم) وبلا إنترنت. */
function classicScript(): Plugin {
  return {
    name: 'mashhad-classic-script',
    enforce: 'post',
    transformIndexHtml(html) {
      return html
        .replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/g, '<script defer src="$1"></script>')
        .replace(/ crossorigin(?=[ >])/g, '');
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [classicScript()],
  build: {
    target: 'es2022',
    sourcemap: false,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1200,
    rollupOptions: { output: { format: 'iife', inlineDynamicImports: true } },
  },
  server: { host: '0.0.0.0' },
});

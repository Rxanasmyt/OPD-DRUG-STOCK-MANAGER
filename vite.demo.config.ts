// The practice site (demo/README.md): the real app without the Firebase library, without the project's address and keys, and without a service worker.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const p = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
const shim = (name: string) => p('./scripts/manual-shots/shims/' + name + '.ts');
export default defineConfig({
  root: p('./demo'), base: '/', publicDir: p('./public'), envPrefix: 'DEMO_', // none of the real build's VITE_ settings can slip in
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^virtual:pwa-register$/, replacement: shim('pwa-register') }, { find: /^firebase\/app$/, replacement: shim('app') }, { find: /^firebase\/auth$/, replacement: shim('auth') },
      { find: /^firebase\/firestore$/, replacement: shim('firestore') }, { find: /^(\.\.?\/)+firebase$/, replacement: shim('firebase') },
    ],
  },
  build: { outDir: p('./dist-demo'), emptyOutDir: true, chunkSizeWarningLimit: 4000, rollupOptions: { output: { manualChunks: { 'vendor-react': ['react', 'react-dom'] } } } },
});

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // So the page also works under /office/, where the API serves it online.
  base: './',
  server: {
    port: 5173,
    strictPort: true,
    // The page and the API look like one website, so the sign-in cookie never crosses sites.
    proxy: { '/admin': process.env.API_URL ?? 'http://localhost:4000' },
  },
});

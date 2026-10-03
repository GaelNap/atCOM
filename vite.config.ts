import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Browser-side containers (bolt.new, StackBlitz) reach the dev server through
// their own preview hostnames; Vite's host check answers 403 "Blocked request"
// to any hostname it does not know, and the preview stays blank.
const CONTAINER_HOSTS = ['.webcontainer-api.io', '.webcontainer.io', '.stackblitz.io'];

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
  server: {
    allowedHosts: CONTAINER_HOSTS,
  },
  preview: {
    allowedHosts: CONTAINER_HOSTS,
  },
});

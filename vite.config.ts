import { defineConfig } from 'vite';

// Превью-окружение: хост https://{port}-{sandboxId}.e2b.app.
// Поэтому сервер слушает 0.0.0.0 и принимает любые разрешённые хосты.
export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    strictPort: true,
    allowedHosts: true,
  },
});

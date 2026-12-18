import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// Nama repo GitHub Pages menentukan base path (dan URL di QR).
// Sementara: 'wm-posture-vote' (AL-0003). Ganti di sini bila nama repo final berbeda.
const REPO_NAME = 'wm-posture-vote';

const page = (file: string) => fileURLToPath(new URL(file, import.meta.url));

export default defineConfig(({ command }) => ({
  base: command === 'build' ? `/${REPO_NAME}/` : '/',
  build: {
    rollupOptions: {
      input: {
        index: page('./index.html'),
        vote: page('./vote.html'),
        live: page('./live.html'),
        admin: page('./admin.html'),
      },
    },
  },
}));

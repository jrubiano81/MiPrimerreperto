/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // El service worker (public/sw.js) lee /.vite/manifest.json para guardar todas las pantallas y abrir sin internet.
  build: { manifest: true },
  test: { environment: 'node', include: ['src/**/*.test.ts', 'src/**/*.test.tsx'] },
})

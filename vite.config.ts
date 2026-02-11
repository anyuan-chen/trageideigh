import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { devvit } from '@devvit/start/vite';

const isTest = process.env['VITEST'] === 'true';

export default defineConfig({
  plugins: [react(), tailwind(), ...(isTest ? [] : [devvit()])],
});

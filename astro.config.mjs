// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwind from '@astrojs/tailwind';

// https://astro.build/config
export default defineConfig({
  // CHANGE THIS: Set to your tool's subdomain
  site: 'https://contrast.aidxn.com',
  integrations: [
    react(),
    tailwind(),
  ],
});

// @ts-check
import { defineConfig, sessionDrivers } from 'astro/config';

import tailwindcss from '@tailwindcss/vite';
import cloudflare from '@astrojs/cloudflare';

// https://astro.build/config
export default defineConfig({
  // Server-rendered app: auth, sessions and API routes run on demand.
  output: 'server',

  // We run our OWN D1-backed session system (src/lib/auth). Astro's built-in
  // sessions are unused, so pin a driver that needs no binding purely to stop the
  // Cloudflare adapter from auto-requiring a `SESSION` KV namespace binding.
  // (The adapter only forces the KV driver when `session.driver` is unset.)
  session: {
    driver: sessionDrivers.http(),
  },

  vite: {
    plugins: [tailwindcss()],
  },

  // CSP (m6.2): Astro hashes the inline hydration bootstrap it emits, so the policy
  // can forbid inline script execution without 'unsafe-inline'. Style attributes are
  // used by the paper-document components, so styles keep 'unsafe-inline' — a style
  // attribute cannot exfiltrate a session.
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        "img-src 'self' data:",
        "connect-src 'self'",
        "font-src 'self' data:",
        "object-src 'none'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ],
      styleDirective: { resources: ["'self'", "'unsafe-inline'"] },
      scriptDirective: { resources: ["'self'"], strictDynamic: false },
    },
  },

  // `passthrough` image service → no `IMAGES` binding required at deploy time.
  adapter: cloudflare({
    imageService: 'passthrough',
  }),
});

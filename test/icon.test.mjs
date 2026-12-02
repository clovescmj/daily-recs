import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { refreshToolbarIcon } from '../src/background/icon.js';

describe('toolbar icon without news', () => {
  for (const dark of [true, false]) {
    it(`asks for files that exist, from the root of the extension (dark: ${dark})`, async () => {
      let asked;
      globalThis.chrome = {
        storage: { local: { get: async (key) => (key === 'colorScheme' ? { colorScheme: dark } : {}) } },
        action: { setIcon: async (details) => { asked = details; } },
      };
      await refreshToolbarIcon();
      for (const path of Object.values(asked.path)) {
        // A relative path is resolved from the folder of the service worker (src/background/) and fails to load.
        assert.ok(path.startsWith('/'), `${path} is relative`);
        assert.ok(existsSync(new URL(`..${path}`, import.meta.url)), `${path} does not exist`);
      }
    });
  }
});

// The design system: one definition for each shared part, and nothing left behind. The parts are in src/styles/components.css, and
// design/system.html shows all of them.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const all = fs.readdirSync(path.join(root, 'src'), { recursive: true }).map((name) => path.join(root, 'src', name));
const read = (file) => fs.readFileSync(file, 'utf8');
const code = (file) => read(file).replace(/\/\*[\s\S]*?\*\//g, '');
const css = all.filter((f) => f.endsWith('.css'));
const markup = all.filter((f) => /\.(js|html)$/.test(f)).map(read).join('\n');
const componentsFile = path.join(root, 'src/styles/components.css');
const classesOf = (text) => new Set([...text.matchAll(/\.([a-z][\w-]*)(?=[^{}]*\{)/gi)].map((m) => m[1]));
const name = (file) => path.relative(root, file);

describe('design system', () => {
  it('the braces of every stylesheet are balanced (one too many silently drops the rule after it)', () => {
    for (const file of css) {
      let depth = 0;
      for (const char of code(file)) {
        if (char === '{') depth += 1;
        if (char === '}') depth -= 1;
        assert.ok(depth >= 0, `${name(file)}: a } that closes nothing`);
      }
      assert.equal(depth, 0, `${name(file)}: a { that is never closed`);
    }
  });

  it('every class of our stylesheets is used by a page or a script', () => {
    const dead = css.flatMap((file) => [...classesOf(code(file))].filter((cls) => !new RegExp(`(?<![\\w-])${cls}(?![\\w-])`).test(markup)).map((cls) => `${name(file)}  .${cls}`));
    assert.deepEqual(dead, []);
  });

  it('the shared classes are all .dr-* (this file is loaded into Bandcamp\'s pages), but for the states', () => {
    assert.deepEqual([...classesOf(code(componentsFile))].filter((cls) => !cls.startsWith('dr-') && !cls.startsWith('is-') && !['on', 'show'].includes(cls)), []);
  });

  it('a screen may place a component, never redraw it (a new look is a variant in components.css)', () => {
    const redrawn = [];
    for (const file of css.filter((f) => f !== componentsFile)) {
      for (const [, selector, body] of code(file).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (!/\.dr-(button|icon-button|sep|box|window|play|field|progress|spinner|wave|skeleton|section-title|empty|card|row|notice|new-tag)([\w-]*)(:[\w-]+(\([^)]*\))?)*\s*$/.test(selector.trim())) continue;
        for (const m of body.matchAll(/(?:^|[;\s])(background|border|border-color|color|font|font-size|font-weight|height|box-shadow)\s*:/g)) redrawn.push(`${name(file)}  ${selector.trim()}  ${m[1]}`);
      }
    }
    assert.deepEqual(redrawn, []);
  });

  it('every duration is a token', () => {
    const loose = [];
    for (const file of css.filter((f) => !f.endsWith('tokens.css'))) {
      for (const [, prop, value] of code(file).matchAll(/(?<![\w-])(transition|animation)\s*:\s*([^;}]+)/g)) {
        for (const time of value.replace(/var\(--[\w-]+,[^)]*\)/g, '').matchAll(/(?<![\w-])\d*\.?\d+m?s\b/g)) if (time[0] !== '0s') loose.push(`${name(file)}  ${prop}: ${value.trim()}`);
      }
    }
    assert.deepEqual(loose, []);
  });

  it('design/system.html shows every component and variant', () => {
    const page = read(path.join(root, 'design/system.html'));
    assert.deepEqual([...classesOf(code(componentsFile))].filter((cls) => cls.startsWith('dr-') && cls !== 'dr-tab' && !new RegExp(`(?<![\\w-])${cls}(?![\\w-])`).test(page)), []);
  });

  it('every window has its parts: a head, then a body with sections, then maybe a foot', () => {
    const pages = [...all.filter((f) => f.endsWith('.html')), path.join(root, 'design/system.html')].map(read).join('\n');
    const windows = pages.split(/class="dr-window(?=[ "])/).slice(1);
    assert.ok(windows.length >= 3);
    for (const html of windows) {
      const parts = [...html.matchAll(/class="dr-window-(head|body|section|foot)(?=[ "])/g)].map((m) => m[1]).join(' ');
      assert.match(parts, /^head body( section)+( foot)?$/);
    }
  });
});

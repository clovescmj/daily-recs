import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Design tokens: typography, colours, spacing, layers and the focus ring come from src/styles/tokens.css and from nowhere else.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const files = [];
(function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    if (fs.statSync(file).isDirectory()) walk(file);
    else if (/\.(css|html)$/.test(name)) files.push(file);
  }
})(root);
const tokensFile = path.join(root, 'styles', 'tokens.css');
const read = (file) => fs.readFileSync(file, 'utf8');
const lines = (file) => read(file).split('\n').map((text, i) => ({ text, at: `${path.relative(root, file)}:${i + 1}` }));

const jsFiles = () => {
  const found = [];
  (function walk(dir) {
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name);
      if (fs.statSync(file).isDirectory()) walk(file);
      else if (name.endsWith('.js')) found.push(file);
    }
  })(root);
  return found;
};

const TYPE_TOKEN = /--dr-(?:font-(?:xs|s|base|m|l|title|xl|display)|weight-[a-z]+|line-[a-z0-9-]+)\b/g;
const declarations = (text) => [...text.matchAll(/(?:^|[\s;{])(font-size|font-weight|line-height|font)\s*:\s*([^;}]+)/g)].map((m) => [m[1], m[2].trim()]);
const stripVars = (value) => value.replace(/var\([^)]*\)/g, '').replace(/\/\*.*?\*\//g, '').trim();

describe('design tokens', () => {
  it('no size, weight or line height is written as a number outside tokens.css', () => {
    const loose = [];
    for (const file of files.filter((f) => f !== tokensFile)) {
      for (const { text, at } of lines(file)) {
        for (const [prop, value] of declarations(text)) {
          const rest = stripVars(value);
          const allowed = prop === 'font' ? !/\d/.test(rest) : /^(|inherit|initial|normal|0)$/.test(rest);
          if (!allowed) loose.push(`${at}  ${prop}: ${value}`);
        }
      }
    }
    assert.deepEqual(loose, []);
  });

  it('every typography token that is used is defined, and every one that is defined is used', () => {
    const defined = new Set([...read(tokensFile).matchAll(new RegExp(`^\\s*(${TYPE_TOKEN.source})\\s*:`, 'gm'))].map((m) => m[1]));
    const used = new Set();
    for (const file of files.filter((f) => f !== tokensFile)) for (const m of read(file).matchAll(new RegExp(`var\\((${TYPE_TOKEN.source})`, 'g'))) used.add(m[1]);
    for (const m of read(tokensFile).matchAll(new RegExp(`var\\((${TYPE_TOKEN.source})`, 'g'))) used.add(m[1]);
    assert.deepEqual([...used].filter((t) => !defined.has(t)), [], 'used but not defined');
    assert.deepEqual([...defined].filter((t) => !used.has(t)), [], 'defined but never used');
  });

  it('there is no second namespace for the same scale', () => {
    const old = files.flatMap((file) => lines(file).filter(({ text }) => /--bc-(font|line|weight)/.test(text)).map(({ at }) => at));
    assert.deepEqual(old, []);
  });

  it('no colour is written as a value outside tokens.css (a mask only needs an opaque black)', () => {
    const loose = [];
    for (const file of files.filter((f) => f !== tokensFile)) {
      for (const { text, at } of lines(file)) {
        const code = text.replace(/\/\*.*?\*\//g, '').replace(/^\s*--[\w-]+\s*:.*$/, (m) => m);
        if (/mask-image/.test(code)) continue;
        for (const m of code.matchAll(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g)) loose.push(`${at}  ${m[0]}`);
      }
    }
    assert.deepEqual(loose, []);
  });

  it('every custom property is --dr-* (no second set of shorter names), and every var() has a definition', () => {
    const defined = new Set();
    const badNames = [];
    const used = new Map();
    for (const file of files) {
      for (const { text, at } of lines(file)) {
        for (const m of text.matchAll(/(?:^|[\s;{(])(--[a-z0-9-]+)\s*:/g)) {
          defined.add(m[1]);
          if (!m[1].startsWith('--dr-')) badNames.push(`${at}  ${m[1]}`);
        }
        for (const m of text.matchAll(/var\((--[a-z0-9-]+)/g)) used.set(m[1], at);
      }
    }
    for (const file of jsFiles()) {   // (a property set from a script: setProperty('--x', ...) or style="--x: ...")
      const code = read(file);
      for (const m of code.matchAll(/setProperty\('(--[a-z0-9-]+)'/g)) defined.add(m[1]);
      for (const m of code.matchAll(/style="[^"]*?(--[a-z0-9-]+)\s*:/g)) { defined.add(m[1]); if (!m[1].startsWith('--dr-')) badNames.push(`${path.relative(root, file)}  ${m[1]}`); }
    }
    assert.deepEqual(badNames, []);
    assert.deepEqual([...used].filter(([name]) => !defined.has(name)).map(([name, at]) => `${at}  ${name}`), []);
  });

  it('every token of tokens.css is used somewhere', () => {
    const everything = [...files, ...jsFiles()].map(read).join('\n');
    const unused = [...read(tokensFile).matchAll(/^\s*(--dr-[a-z0-9-]+)\s*:/gm)].map((m) => m[1])
      .filter((name) => !new RegExp(`${name}(?![a-z0-9-])`).test(everything.replace(new RegExp(`^\\s*${name}\\s*:.*$`, 'm'), '')) );
    assert.deepEqual(unused, []);
  });

  it('padding, margin and gap use the spacing scale; the only loose values are the optical adjustments of 1, 3, 5 and 11 px', () => {
    const OPTICAL = new Set(['1', '3', '5', '11']);   // matched to Bandcamp's own pixels (the "new" tag, the seek handle, the play button)
    const loose = [];
    const PIXEL_MATCHED = path.join(root, 'player', 'bandcamp-player.css');   // the player bar copies Bandcamp's own player: its spacing is theirs (6, 10, 14 px), not ours
    for (const file of files.filter((f) => f !== tokensFile && f !== PIXEL_MATCHED)) {
      for (const { text, at } of lines(file)) {
        for (const m of text.replace(/\/\*.*?\*\//g, '').matchAll(/(?<![\w-])((?:padding|margin|gap|row-gap|column-gap)(?:-[a-z]+)*)\s*:\s*([^;}]*)/g)) {
          for (const px of m[2].matchAll(/(?<![-\d.\w])(\d+)px(?![\w.])/g)) if (!OPTICAL.has(px[1])) loose.push(`${at}  ${m[1]}: ${m[2].trim()}`);
        }
      }
    }
    assert.deepEqual(loose, []);
  });

  it('z-index is a layer token, or a small number for the order inside one component', () => {
    const loose = [];
    for (const file of files.filter((f) => f !== tokensFile)) {
      for (const { text, at } of lines(file)) {
        for (const m of text.matchAll(/z-index\s*:\s*(-?\d+)/g)) if (Math.abs(Number(m[1])) > 9) loose.push(`${at}  z-index: ${m[1]}`);
      }
    }
    assert.deepEqual(loose, []);
  });

  it('the focus ring and the width of the panels are tokens', () => {
    const loose = [];
    for (const file of files.filter((f) => f !== tokensFile)) {
      for (const { text, at } of lines(file)) {
        if (/outline\s*:\s*\d/.test(text) || /outline-offset\s*:\s*\d/.test(text)) loose.push(`${at}  outline written as a number`);
        if (/\b388px\b/.test(text.replace(/\/\*.*?\*\//g, ''))) loose.push(`${at}  388px`);
      }
    }
    assert.deepEqual(loose, []);
  });
});

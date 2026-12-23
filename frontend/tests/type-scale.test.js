import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const files = ['tokens.css', 'app.css', 'operations.css'];

describe('type scale', () => {
  it('never renders text below 12px', () => {
    const stylesDir = path.resolve(process.cwd(), 'src/styles');
    const tooSmall = [];
    for (const file of files) {
      const css = readFileSync(path.join(stylesDir, file), 'utf8');
      for (const match of css.matchAll(/font-size:\s*([0-9.]+)px/g)) {
        if (Number(match[1]) < 12) {
          tooSmall.push(`${file}: ${match[0]}`);
        }
      }
    }
    expect(tooSmall).toEqual([]);
  });
});

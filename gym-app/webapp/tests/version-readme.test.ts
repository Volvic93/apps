import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../src/logic/backup';

/** Wunsch des Nutzers (09.12.2026): Hinter jedem Link zur App steht im Repository die aktuelle Version. */
describe('Version hinter den Links', () => {
  const version = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')).version as string;
  it('package.json und APP_VERSION stimmen überein', () => {
    expect(APP_VERSION).toBe(version);
  });
  for (const file of ['../../README.md', '../README.md', 'INSTALLATION.md']) {
    it(`${file} nennt hinter dem Link zur Web-App die Version ${version}`, () => {
      const text = readFileSync(join(process.cwd(), file), 'utf8');
      // Links in Markdown-Form <…> bzw. Tabellen; Adressen zum Abtippen in `…` sind keine Links
      const links = text.split('\n').filter((l) => l.includes('<https://volvic93.github.io/apps/gym-app/>'));
      expect(links.length).toBeGreaterThan(0);
      for (const l of links) expect(l, l).toMatch(new RegExp(`Version ${version.replace(/\./g, '\\.')}\\b`));
    });
  }
  it('Startseite setzt die Version beim Bau ein', () => {
    expect(readFileSync(join(process.cwd(), '../../site/index.html'), 'utf8')).toContain('__EISENZEIT_VERSION__');
  });
});

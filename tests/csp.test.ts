import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('CSP allows the Google Identity Services stylesheet', () => {
  const html = readFileSync('index.html', 'utf8');
  const csp = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1] ?? '';
  const style = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('style-src')) ?? '';
  expect(style).toContain('https://accounts.google.com/gsi/style');
  expect(style).toContain("'self'");
});

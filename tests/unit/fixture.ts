import fs from 'node:fs';

const fixturesRoot = new URL('../../fixtures/', import.meta.url);

export function readFixtureText(relativePath: string): string {
  return fs.readFileSync(new URL(relativePath, fixturesRoot), 'utf8');
}

export function readFixtureJson<T = unknown>(relativePath: string): T {
  return JSON.parse(readFixtureText(relativePath)) as T;
}

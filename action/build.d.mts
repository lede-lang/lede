export function resolveVersion(input: string | undefined, actionRef: string | undefined): string;
export function npmCommand(name: 'npm' | 'npx', platform?: string, node?: string): string[];
export function publishedVersion(
  version: string,
  input: string | undefined,
  has: (version: string) => boolean,
  warn: (message: string) => void,
): string;
export function flag(value: string | undefined, fallback: boolean): boolean;
export function globRegExp(pattern: string): RegExp;
export function findFiles(root: string, patterns: string, outDir: string): string[];
export function outputFor(outDir: string, rel: string): string;
export function main(env: Record<string, string | undefined>, log?: (s: string) => void): { files: string[]; outDir: string };

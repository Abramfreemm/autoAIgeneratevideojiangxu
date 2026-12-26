import { createHash } from 'node:crypto';

export function canonicalStringify(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalStringify(item)).join(',') + ']';
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return '{' + entries.map(([k, v]) => JSON.stringify(k) + ':' + canonicalStringify(v)).join(',') + '}';
  }
  return JSON.stringify(value);
}

export function sha256Hex(value: Buffer | Uint8Array | string | unknown): string {
  const hash = createHash('sha256');
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    hash.update(value);
  } else if (typeof value === 'string') {
    hash.update(value, 'utf8');
  } else {
    hash.update(canonicalStringify(value), 'utf8');
  }
  return hash.digest('hex');
}

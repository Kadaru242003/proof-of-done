// Canonical JSON and hashing. Same data in, same hash out, regardless of key order.
import { createHash } from 'crypto';

export function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort()
      .filter((k) => value[k] !== undefined)
      .map((k) => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  }
  return JSON.stringify(value === undefined ? null : value);
}

export function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

export function hashOf(value) {
  return sha256(canonical(value));
}

// Sort a list of objects by a string key so collection order never changes the hash.
export function sortBy(list, key) {
  return [...(list || [])].sort((a, b) => String(a[key]).localeCompare(String(b[key])));
}

const PUNCTUATION_OR_SPACE = /[\s\p{P}\p{S}]+/gu;

export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(PUNCTUATION_OR_SPACE, '');
}

export function codePointLength(value) {
  return Array.from(String(value ?? '')).length;
}

export function uniqueStrings(values) {
  const seen = new Set();
  const result = [];
  for (const value of values) {
    const text = String(value ?? '').trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    result.push(text);
  }
  return result;
}

export function bigrams(value) {
  const chars = Array.from(normalizeText(value));
  const result = new Set();
  if (chars.length === 0) return result;
  if (chars.length === 1) {
    result.add(chars[0]);
    return result;
  }
  for (let i = 0; i < chars.length - 1; i += 1) {
    result.add(chars[i] + chars[i + 1]);
  }
  return result;
}

export function diceCoefficient(leftSet, rightSet) {
  if (leftSet.size === 0 || rightSet.size === 0) return 0;
  let overlap = 0;
  const [small, large] = leftSet.size <= rightSet.size ? [leftSet, rightSet] : [rightSet, leftSet];
  for (const item of small) {
    if (large.has(item)) overlap += 1;
  }
  return (2 * overlap) / (leftSet.size + rightSet.size);
}

export function splitSentences(value) {
  const text = String(value ?? '').replace(/\r\n/g, '\n').trim();
  if (!text) return [];
  return text
    .split(/(?<=[。！？；])|\n+/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

export function takeCodePoints(value, max) {
  const chars = Array.from(String(value ?? ''));
  if (chars.length <= max) return String(value ?? '');
  return chars.slice(0, max).join('');
}

export function truncateMiddle(value, max = 180) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (Array.from(text).length <= max) return text;
  const chars = Array.from(text);
  return `${chars.slice(0, max - 1).join('')}…`;
}

export function containsAny(text, terms) {
  const normalized = normalizeText(text);
  return terms.some((term) => normalized.includes(normalizeText(term)));
}

export function countMatches(text, terms) {
  const normalized = normalizeText(text);
  let count = 0;
  for (const term of terms) {
    if (normalized.includes(normalizeText(term))) count += 1;
  }
  return count;
}

export function toIsoDate(value) {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return null;
  return value.toISOString().slice(0, 10);
}

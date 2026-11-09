const SENSITIVE_KEY = /(phone|mobile|email|id_card|idcard|token|api[_-]?key|authorization|password|secret|credential|cookie)/i;

const STRING_PATTERNS = [
  [/(?<!\d)1[3-9]\d{9}(?!\d)/g, '[手机号已脱敏]'],
  [/(?<!\d)0\d{2,3}-\d{7,8}(?!\d)/g, '[座机已脱敏]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[邮箱已脱敏]'],
  [/(?<!\d)\d{17}[\dXx](?!\d)/g, '[证件号已脱敏]'],
  [/sk-[A-Za-z0-9_-]{8,}/g, '[密钥已脱敏]'],
  [/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [令牌已脱敏]']
];

export function redactString(value) {
  let text = String(value ?? '');
  for (const [pattern, replacement] of STRING_PATTERNS) {
    text = text.replace(pattern, replacement);
  }
  return text;
}

export function redactValue(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (depth > 8) return '[层级过深已截断]';
  if (typeof value === 'string') return redactString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1));
  if (typeof value === 'object') {
    if (value instanceof Error) {
      return { name: value.name, message: redactString(value.message) };
    }
    const result = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = SENSITIVE_KEY.test(key) ? '[REDACTED]' : redactValue(item, depth + 1);
    }
    return result;
  }
  return redactString(String(value));
}

import { extractDomain } from '../utils/hash';
import type { SettingsRecord } from '../types/memory';

const BLOCKED_PROTOCOLS = new Set([
  'chrome:',
  'chrome-extension:',
  'edge:',
  'about:',
  'devtools:',
  'view-source:',
  'data:',
  'blob:',
]);

const SENSITIVE_URL_PATTERNS = [
  /\/login\b/i,
  /\/signin\b/i,
  /\/auth\b/i,
  /\/oauth\b/i,
  /\/checkout\b/i,
  /\/payment\b/i,
];

export interface PrivacyCheckResult {
  allowed: boolean;
  reason?: string;
}

export function shouldIndexUrl(
  rawUrl: string,
  settings: Pick<SettingsRecord, 'autoCapture' | 'excludedDomains'>
): PrivacyCheckResult {
  if (!settings.autoCapture) {
    return { allowed: false, reason: 'Auto-capture is paused by user' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { allowed: false, reason: 'Invalid URL' };
  }

  if (BLOCKED_PROTOCOLS.has(parsed.protocol)) {
    return { allowed: false, reason: `Protocol ${parsed.protocol} is excluded` };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { allowed: false, reason: 'Only HTTP/HTTPS pages are indexed' };
  }

  const domain = extractDomain(rawUrl);
  for (const excluded of settings.excludedDomains) {
    const cleanExcluded = excluded.trim().toLowerCase();
    if (!cleanExcluded) continue;
    if (domain === cleanExcluded || domain.endsWith(`.${cleanExcluded}`)) {
      return { allowed: false, reason: `Domain ${domain} is in exclusion list` };
    }
  }

  for (const pattern of SENSITIVE_URL_PATTERNS) {
    if (pattern.test(parsed.pathname)) {
      return { allowed: false, reason: 'Sensitive auth/payment path excluded' };
    }
  }

  return { allowed: true };
}


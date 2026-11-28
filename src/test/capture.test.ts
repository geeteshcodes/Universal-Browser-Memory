import { describe, expect, it } from 'vitest';
import { chunkText } from '../capture/chunker';
import { extractPageFromDocument } from '../capture/readabilityExtractor';
import { shouldIndexUrl } from '../privacy/privacyFilter';
import { DEFAULT_SETTINGS } from '../types/memory';
import { normalizeUrl } from '../utils/hash';

describe('Capture & Privacy Pipeline', () => {
  it('normalizes URLs by stripping tracking params and trailing slashes', () => {
    const clean = normalizeUrl('https://example.com/articles/gpu/?utm_source=x&fbclid=123#top');
    expect(clean).toBe('https://example.com/articles/gpu');
  });

  it('enforces privacy filter for blocked protocols, excluded domains, and auth paths', () => {
    expect(shouldIndexUrl('chrome://extensions', DEFAULT_SETTINGS).allowed).toBe(false);
    expect(shouldIndexUrl('https://mail.google.com/mail/u/0/', DEFAULT_SETTINGS).allowed).toBe(false);
    expect(shouldIndexUrl('https://example.com/login', DEFAULT_SETTINGS).allowed).toBe(false);
    expect(shouldIndexUrl('https://arxiv.org/abs/2401.00001', DEFAULT_SETTINGS).allowed).toBe(true);
  });

  it('chunks text with overlap and deduplicates identical chunks', () => {
    const text = 'CUDA memory allocation is critical for GPU kernels. '.repeat(25);
    const chunks = chunkText(text, 200, 40);
    expect(chunks.length).toBeGreaterThan(1);
    const hashes = new Set(chunks.map((c) => c.contentHash));
    expect(hashes.size).toBe(chunks.length);
  });

  it('extracts article content, headings, metadata, and images from DOM', () => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(
      `<!doctype html>
      <html>
        <head>
          <title>Understanding KV Cache</title>
          <meta name="description" content="Deep dive into LLM inference KV cache." />
          <meta name="author" content="Ada Lovelace" />
        </head>
        <body>
          <article>
            <h1>Understanding KV Cache</h1>
            <p>Continuous batching and paged attention optimize GPU memory bandwidth during transformer inference.</p>
            <img src="https://example.com/kv-diagram.png" alt="KV Cache Architecture Diagram" />
          </article>
        </body>
      </html>`,
      'text/html'
    );

    const payload = extractPageFromDocument(doc, 'https://example.com/kv-cache');
    expect(payload.title).toContain('Understanding KV Cache');
    expect(payload.textContent).toContain('paged attention');
    expect(payload.metadata.author).toBe('Ada Lovelace');
    expect(payload.headings.length).toBeGreaterThan(0);
    expect(payload.media.some((m) => m.altText === 'KV Cache Architecture Diagram')).toBe(true);
  });
});


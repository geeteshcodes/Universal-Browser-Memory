import { Readability } from '@mozilla/readability';
import DOMPurify from 'dompurify';
import { runSiteAdapter } from './siteAdapters';
import type {
  ExtractedMediaItem,
  ExtractedPagePayload,
  PageCategory,
  StructuredMetadata,
} from '../types/memory';

function getMeta(doc: Document, nameOrProp: string): string | undefined {
  const el =
    doc.querySelector(`meta[name="${nameOrProp}"]`) ||
    doc.querySelector(`meta[property="${nameOrProp}"]`);
  return el?.getAttribute('content')?.trim() || undefined;
}

function extractHeadings(doc: Document): Array<{ level: number; text: string }> {
  const nodes = Array.from(doc.querySelectorAll('h1, h2, h3'));
  return nodes
    .map((el) => ({
      level: Number(el.tagName.slice(1)),
      text: el.textContent?.replace(/\s+/g, ' ').trim() || '',
    }))
    .filter((h) => h.text.length > 0)
    .slice(0, 60);
}

function extractJsonLd(doc: Document): Record<string, unknown>[] {
  const scripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'));
  const results: Record<string, unknown>[] = [];
  for (const s of scripts) {
    try {
      const parsed = JSON.parse(s.textContent || '');
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === 'object') results.push(item as Record<string, unknown>);
        }
      } else if (parsed && typeof parsed === 'object') {
        results.push(parsed as Record<string, unknown>);
      }
    } catch {
      // Ignore malformed JSON-LD
    }
  }
  return results;
}

function extractImages(doc: Document, baseUrl: string): ExtractedMediaItem[] {
  const imgs = Array.from(doc.querySelectorAll('img'));
  const items: ExtractedMediaItem[] = [];
  const seen = new Set<string>();

  for (const img of imgs) {
    const rawSrc = img.getAttribute('src') || img.getAttribute('data-src');
    if (!rawSrc || rawSrc.startsWith('data:')) continue;
    let srcUrl = rawSrc;
    try {
      srcUrl = new URL(rawSrc, baseUrl).toString();
    } catch {
      continue;
    }
    if (seen.has(srcUrl)) continue;
    const altText = img.getAttribute('alt')?.trim() || undefined;
    const title = img.getAttribute('title')?.trim() || undefined;
    const figure = img.closest('figure');
    const caption = figure?.querySelector('figcaption')?.textContent?.trim() || undefined;

    // Skip tiny tracking pixels or unlabeled decorative icons when dimensions are known
    const width = img.naturalWidth || img.width || undefined;
    const height = img.naturalHeight || img.height || undefined;
    if (width && height && width < 40 && height < 40) continue;

    if (altText || caption || title) {
      seen.add(srcUrl);
      items.push({
        modality: 'image',
        srcUrl,
        altText,
        title,
        caption,
        width,
        height,
      });
    }
    if (items.length >= 25) break;
  }

  return items;
}

function extractProductSpecs(doc: Document, jsonLd: Record<string, unknown>[]): {
  price?: string;
  specs?: Record<string, string>;
} {
  const specs: Record<string, string> = {};
  let price: string | undefined;

  for (const item of jsonLd) {
    const offers = item.offers as Record<string, unknown> | undefined;
    if (offers && typeof offers === 'object' && offers.price) {
      const currency = offers.priceCurrency ? String(offers.priceCurrency) + ' ' : '';
      price = `${currency}${String(offers.price)}`.trim();
    }
  }

  // Extract key-value pairs from spec tables and definition lists
  const rows = Array.from(doc.querySelectorAll('table tr'));
  for (const row of rows.slice(0, 40)) {
    const cells = row.querySelectorAll('th, td');
    if (cells.length === 2) {
      const key = cells[0].textContent?.replace(/\s+/g, ' ').trim();
      const val = cells[1].textContent?.replace(/\s+/g, ' ').trim();
      if (key && val && key.length <= 50 && val.length <= 160) {
        specs[key] = val;
      }
    }
  }

  const dts = Array.from(doc.querySelectorAll('dl dt'));
  for (const dt of dts.slice(0, 30)) {
    const dd = dt.nextElementSibling;
    if (dd && dd.tagName.toLowerCase() === 'dd') {
      const key = dt.textContent?.replace(/\s+/g, ' ').trim();
      const val = dd.textContent?.replace(/\s+/g, ' ').trim();
      if (key && val && key.length <= 50 && val.length <= 160) {
        specs[key] = val;
      }
    }
  }

  return {
    price,
    specs: Object.keys(specs).length > 0 ? specs : undefined,
  };
}

function extractVideoAndAudioElements(doc: Document, baseUrl: string): ExtractedMediaItem[] {
  const items: ExtractedMediaItem[] = [];
  const videos = Array.from(doc.querySelectorAll('video'));
  for (const v of videos.slice(0, 5)) {
    const src = v.getAttribute('src') || v.querySelector('source')?.getAttribute('src') || baseUrl;
    const title = v.getAttribute('title') || v.getAttribute('aria-label') || doc.title;
    items.push({
      modality: 'video',
      srcUrl: src,
      title: title || undefined,
      durationSec: Number.isFinite(v.duration) && v.duration > 0 ? Math.round(v.duration) : undefined,
    });
  }

  const audios = Array.from(doc.querySelectorAll('audio'));
  for (const a of audios.slice(0, 5)) {
    const src = a.getAttribute('src') || a.querySelector('source')?.getAttribute('src') || baseUrl;
    const title = a.getAttribute('title') || a.getAttribute('aria-label') || doc.title;
    items.push({
      modality: 'audio',
      srcUrl: src,
      title: title || undefined,
      durationSec: Number.isFinite(a.duration) && a.duration > 0 ? Math.round(a.duration) : undefined,
    });
  }

  return items;
}

function inferCategory(doc: Document, url: string, jsonLd: Record<string, unknown>[]): PageCategory {
  const lowerUrl = url.toLowerCase();
  if (lowerUrl.includes('/docs/') || lowerUrl.includes('documentation') || lowerUrl.includes('developer.')) {
    return 'documentation';
  }
  for (const item of jsonLd) {
    const type = String(item['@type'] || '').toLowerCase();
    if (type.includes('product')) return 'product';
    if (type.includes('scholarlyarticle')) return 'research_paper';
    if (type.includes('videoobject')) return 'video';
    if (type.includes('music') || type.includes('audio')) return 'audio';
    if (type.includes('article') || type.includes('newsarticle') || type.includes('blogposting')) {
      return 'article';
    }
  }
  if (doc.querySelector('article')) return 'article';
  return 'webpage';
}

export function extractPageFromDocument(doc: Document, url: string): ExtractedPagePayload {
  const cloned = doc.cloneNode(true) as Document;
  let articleTitle = doc.title?.trim() || url;
  let articleText = '';
  let articleHtml: string | undefined;

  try {
    const reader = new Readability(cloned);
    const parsed = reader.parse();
    if (parsed) {
      if (parsed.title) articleTitle = parsed.title.trim();
      if (parsed.textContent) articleText = parsed.textContent.replace(/\s+/g, ' ').trim();
      if (parsed.content) {
        articleHtml = DOMPurify.sanitize(parsed.content);
      }
    }
  } catch {
    // Fallback to body text
  }

  if (!articleText) {
    articleText = (doc.body?.textContent || '').replace(/\s+/g, ' ').trim();
  }

  const adapter = runSiteAdapter(doc, url);
  const jsonLd = extractJsonLd(doc);
  const headings = extractHeadings(doc);
  const productInfo = extractProductSpecs(doc, jsonLd);

  const keywordsRaw = getMeta(doc, 'keywords');
  const keywords = keywordsRaw
    ? keywordsRaw.split(',').map((k) => k.trim()).filter(Boolean)
    : undefined;

  const metadata: StructuredMetadata = {
    description: adapter.metadata?.description || getMeta(doc, 'description') || getMeta(doc, 'og:description'),
    keywords: adapter.metadata?.keywords || keywords,
    author: adapter.metadata?.author || getMeta(doc, 'author'),
    publishedAt: getMeta(doc, 'article:published_time') || getMeta(doc, 'date'),
    siteName: adapter.metadata?.siteName || getMeta(doc, 'og:site_name'),
    price: adapter.metadata?.price || productInfo.price,
    specs: adapter.metadata?.specs || productInfo.specs,
    jsonLd: jsonLd.length > 0 ? jsonLd : undefined,
  };

  const specsText = metadata.specs
    ? Object.entries(metadata.specs)
        .map(([k, v]) => `${k}: ${v}`)
        .join('. ')
    : '';

  const combinedText = [articleTitle, metadata.description, specsText, articleText, adapter.extraText]
    .filter(Boolean)
    .join('\n\n')
    .trim();

  const media: ExtractedMediaItem[] = [
    ...(adapter.media || []),
    ...extractVideoAndAudioElements(doc, url),
    ...extractImages(doc, url),
  ];

  const iconEl =
    doc.querySelector('link[rel="icon"]') ||
    doc.querySelector('link[rel="shortcut icon"]');
  let faviconUrl: string | undefined;
  const iconHref = iconEl?.getAttribute('href');
  if (iconHref) {
    try {
      faviconUrl = new URL(iconHref, url).toString();
    } catch {
      faviconUrl = undefined;
    }
  }

  return {
    url,
    title: articleTitle,
    category: adapter.category || inferCategory(doc, url, jsonLd),
    textContent: combinedText,
    sanitizedHtml: articleHtml,
    headings,
    metadata,
    media,
    entities: adapter.entities || [],
    faviconUrl,
    capturedAt: Date.now(),
  };
}


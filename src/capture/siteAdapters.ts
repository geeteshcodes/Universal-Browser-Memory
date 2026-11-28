import type { ExtractedMediaItem, PageCategory, StructuredMetadata } from '../types/memory';

export interface SiteAdapterResult {
  category?: PageCategory;
  extraText?: string;
  metadata?: Partial<StructuredMetadata>;
  media?: ExtractedMediaItem[];
  entities?: Array<{ name: string; type: 'person' | 'product' | 'technology' | 'concept' | 'organization' | 'other' }>;
}

function getMetaContent(doc: Document, selector: string): string | undefined {
  const el = doc.querySelector(selector);
  return el?.getAttribute('content')?.trim() || undefined;
}

export function runSiteAdapter(doc: Document, url: string): SiteAdapterResult {
  let hostname = '';
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    return {};
  }

  // YouTube adapter
  if (hostname.includes('youtube.com') || hostname === 'youtu.be') {
    const channel =
      doc.querySelector('#channel-name a')?.textContent?.trim() ||
      getMetaContent(doc, 'meta[itemprop="author"]') ||
      undefined;
    const description =
      doc.querySelector('#description-inline-expander')?.textContent?.trim() ||
      getMetaContent(doc, 'meta[name="description"]');

    // Extract visible transcript segments if transcript panel is open
    const segmentNodes = Array.from(doc.querySelectorAll('ytd-transcript-segment-renderer'));
    const segments = segmentNodes
      .map((node) => {
        const timeStr = node.querySelector('.segment-timestamp')?.textContent?.trim() || '0:00';
        const text = node.querySelector('.segment-text')?.textContent?.trim() || '';
        const parts = timeStr.split(':').map(Number);
        const startSec =
          parts.length === 2
            ? parts[0] * 60 + parts[1]
            : parts.length === 3
              ? parts[0] * 3600 + parts[1] * 60 + parts[2]
              : 0;
        return { startSec, transcriptText: text };
      })
      .filter((s) => s.transcriptText.length > 0);

    const transcriptText = segments.map((s) => s.transcriptText).join(' ');

    return {
      category: 'video',
      extraText: [description, transcriptText].filter(Boolean).join('\n\n'),
      metadata: {
        author: channel,
        siteName: 'YouTube',
      },
      media: [
        {
          modality: 'video',
          srcUrl: url,
          title: doc.title,
          caption: description,
          transcript: transcriptText || undefined,
          segments: segments.length > 0 ? segments : undefined,
        },
      ],
      entities: channel ? [{ name: channel, type: 'person' }] : [],
    };
  }

  // GitHub adapter
  if (hostname === 'github.com') {
    const readme = doc.querySelector('article.markdown-body')?.textContent?.trim();
    const about = doc.querySelector('.BorderGrid-cell p.f4')?.textContent?.trim();
    const topics = Array.from(doc.querySelectorAll('a.topic-tag'))
      .map((el) => el.textContent?.trim())
      .filter((t): t is string => Boolean(t));

    return {
      category: 'repository',
      extraText: [about, readme].filter(Boolean).join('\n\n'),
      metadata: {
        siteName: 'GitHub',
        keywords: topics,
        description: about,
      },
      entities: topics.map((t) => ({ name: t, type: 'technology' as const })),
    };
  }

  // ArXiv / Research Paper adapter
  if (hostname.includes('arxiv.org')) {
    const abstract = doc.querySelector('blockquote.abstract')?.textContent?.replace(/^Abstract:\s*/i, '').trim();
    const authors = Array.from(doc.querySelectorAll('.authors a'))
      .map((a) => a.textContent?.trim())
      .filter((a): a is string => Boolean(a));

    return {
      category: 'research_paper',
      extraText: abstract,
      metadata: {
        siteName: 'arXiv',
        author: authors.join(', ') || undefined,
        description: abstract,
      },
      entities: authors.map((a) => ({ name: a, type: 'person' as const })),
    };
  }

  // Reddit adapter
  if (hostname.includes('reddit.com')) {
    const postText =
      doc.querySelector('[data-test-id="post-content"]')?.textContent?.trim() ||
      doc.querySelector('shreddit-post')?.textContent?.trim();
    const comments = Array.from(doc.querySelectorAll('shreddit-comment p, [data-testid="comment"] p'))
      .slice(0, 20)
      .map((p) => p.textContent?.trim())
      .filter(Boolean)
      .join('\n');

    return {
      category: 'discussion',
      extraText: [postText, comments].filter(Boolean).join('\n\n'),
      metadata: { siteName: 'Reddit' },
    };
  }

  // Spotify / Audio adapter
  if (hostname.includes('spotify.com') || hostname.includes('soundcloud.com')) {
    const desc = getMetaContent(doc, 'meta[name="description"]');
    return {
      category: 'audio',
      extraText: desc,
      metadata: { siteName: hostname },
      media: [
        {
          modality: 'audio',
          srcUrl: url,
          title: doc.title,
          caption: desc,
        },
      ],
    };
  }

  return {};
}


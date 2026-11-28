import { beforeEach, describe, expect, it } from 'vitest';
import { fallbackEmbed } from '../ai/embeddingEngine';
import { runRetrievalBenchmark } from '../benchmark/retrievalBenchmark';
import { extractPageFromDocument } from '../capture/readabilityExtractor';
import { DB_NAME, resetDBConnection } from '../db/database';
import { getSnapshotsForPage, savePageCapture } from '../db/memoryRepository';
import {
  detectResearchSessions,
  getKnowledgeGraphData,
  getRecommendationsForPage,
} from '../knowledge/knowledgeGraph';
import { hybridSearch } from '../retrieval/hybridSearch';
import { diffSnapshots } from '../storage/snapshotDiff';
import type { ExtractedPagePayload } from '../types/memory';

const testEmbedder = async (text: string) => ({
  vector: fallbackEmbed(text),
  modelId: 'test-fallback',
});

function makePayload(overrides: Partial<ExtractedPagePayload>): ExtractedPagePayload {
  return {
    url: 'https://example.com/item',
    title: 'Default',
    category: 'article',
    textContent: 'Default text.',
    headings: [],
    metadata: {},
    media: [],
    entities: [],
    capturedAt: Date.now(),
    ...overrides,
  };
}

describe('Multimodal, Knowledge Graph, Diffs & Benchmark', () => {
  beforeEach(async () => {
    await resetDBConnection();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  });

  it('extracts structured product specs and price from tables and JSON-LD', () => {
    const doc = new DOMParser().parseFromString(
      `<!doctype html>
      <html>
        <head>
          <title>ProBook 14 OLED</title>
          <script type="application/ld+json">
            {"@type":"Product","offers":{"price":"1299","priceCurrency":"USD"}}
          </script>
        </head>
        <body>
          <table>
            <tr><th>Display</th><td>14-inch OLED</td></tr>
            <tr><th>Memory</th><td>16 GB RAM</td></tr>
          </table>
        </body>
      </html>`,
      'text/html'
    );

    const payload = extractPageFromDocument(doc, 'https://shop.example.com/probook');
    expect(payload.category).toBe('product');
    expect(payload.metadata.price).toBe('USD 1299');
    expect(payload.metadata.specs?.['Display']).toBe('14-inch OLED');
    expect(payload.metadata.specs?.['Memory']).toBe('16 GB RAM');
    expect(payload.textContent).toContain('16 GB RAM');
  });

  it('retrieves timestamped video segments in hybridSearch', async () => {
    await savePageCapture(
      makePayload({
        url: 'https://www.youtube.com/watch?v=abc123',
        title: 'Transformer Architecture Whiteboard',
        category: 'video',
        textContent: 'Explaining self-attention and CUDA memory allocation on a whiteboard.',
        media: [
          {
            modality: 'video',
            srcUrl: 'https://www.youtube.com/watch?v=abc123',
            title: 'Transformer Architecture Whiteboard',
            segments: [
              { startSec: 120, transcriptText: 'Here we explain CUDA memory allocation.' },
              { startSec: 340, transcriptText: 'Next is multi-head attention.' },
            ],
          },
        ],
      }),
      testEmbedder
    );

    const q = 'CUDA memory allocation';
    const hits = await hybridSearch(q, fallbackEmbed(q));
    expect(hits.length).toBe(1);
    expect(hits[0].matchedSegments?.length).toBeGreaterThan(0);
    expect(hits[0].matchedSegments?.[0].startSec).toBe(120);
  });

  it('builds knowledge graph, detects research sessions, and recommends related pages', async () => {
    const baseTime = Date.now();
    const p1 = await savePageCapture(
      makePayload({
        url: 'https://docs.example.com/cuda',
        title: 'CUDA Kernel Optimization',
        textContent: 'CUDA kernels and GPU memory coalescing for LLM inference.',
        capturedAt: baseTime - 10 * 60 * 1000,
      }),
      testEmbedder
    );

    await savePageCapture(
      makePayload({
        url: 'https://docs.example.com/kv-cache',
        title: 'KV Cache in LLM Inference',
        textContent: 'Optimizing KV Cache and Attention on GPU with CUDA.',
        capturedAt: baseTime - 5 * 60 * 1000,
      }),
      testEmbedder
    );

    // Separate session 3 hours later
    await savePageCapture(
      makePayload({
        url: 'https://music.example.com/ambient',
        title: 'Atmospheric Electronic Mix',
        category: 'audio',
        textContent: 'Ambient synthwave and atmospheric electronic music.',
        capturedAt: baseTime + 3 * 60 * 60 * 1000,
      }),
      testEmbedder
    );

    const graph = await getKnowledgeGraphData();
    expect(graph.nodes.some((n) => n.kind === 'entity' && n.label === 'CUDA')).toBe(true);
    expect(graph.edges.length).toBeGreaterThan(0);

    const sessions = await detectResearchSessions(45);
    expect(sessions.length).toBe(2);

    const recs = await getRecommendationsForPage(
      'KV Cache GPU CUDA',
      fallbackEmbed('KV Cache GPU CUDA'),
      p1.page.url
    );
    expect(recs.some((r) => r.url === 'https://docs.example.com/kv-cache')).toBe(true);
    expect(recs.every((r) => r.url !== p1.page.url)).toBe(true);
  });

  it('computes sentence-level diff between historical snapshots', async () => {
    const url = 'https://docs.example.com/spec';
    await savePageCapture(
      makePayload({
        url,
        title: 'Spec v1',
        textContent: 'First sentence stays. Old sentence is removed.',
      }),
      testEmbedder
    );
    const second = await savePageCapture(
      makePayload({
        url,
        title: 'Spec v2',
        textContent: 'First sentence stays. New sentence is added.',
      }),
      testEmbedder
    );

    const snaps = await getSnapshotsForPage(second.page.id);
    const diff = await diffSnapshots(snaps[1], snaps[0], false);
    expect(diff.addedCount).toBe(1);
    expect(diff.removedCount).toBe(1);
    expect(diff.lines.some((l) => l.type === 'added' && l.text.includes('New sentence'))).toBe(true);
  });

  it('runs retrieval benchmark returning Recall@3 and MRR', async () => {
    const p1 = await savePageCapture(
      makePayload({
        url: 'https://ml.example.com/flash-attention',
        title: 'FlashAttention',
        textContent: 'IO-aware exact attention algorithm using SRAM tiling.',
      }),
      testEmbedder
    );

    const report = await runRetrievalBenchmark(
      [{ query: 'IO-aware exact attention SRAM', expectedPageId: p1.page.id }],
      async (q) => fallbackEmbed(q)
    );

    expect(report.queryCount).toBe(1);
    expect(report.metrics.length).toBe(3);
    for (const m of report.metrics) {
      expect(m.recallAt3).toBe(1);
      expect(m.mrr).toBe(1);
    }
  });
});

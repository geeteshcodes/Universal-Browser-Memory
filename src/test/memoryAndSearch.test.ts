import { beforeEach, describe, expect, it } from 'vitest';
import { fallbackEmbed } from '../ai/embeddingEngine';
import { runConversationalRag } from '../ai/ragPipeline';
import { DB_NAME, resetDBConnection } from '../db/database';
import {
  getAllPages,
  getSnapshotsForPage,
  savePageCapture,
  saveSettings,
  setPageStarred,
} from '../db/memoryRepository';
import { hybridSearch } from '../retrieval/hybridSearch';
import { runStorageCleanup } from '../storage/storageManager';
import type { ExtractedPagePayload } from '../types/memory';

const testEmbedder = async (text: string) => ({
  vector: fallbackEmbed(text),
  modelId: 'test-fallback',
});

function makePayload(overrides: Partial<ExtractedPagePayload>): ExtractedPagePayload {
  return {
    url: 'https://example.com/default',
    title: 'Default Title',
    category: 'article',
    textContent: 'Default text content for testing.',
    headings: [],
    metadata: {},
    media: [],
    entities: [],
    capturedAt: Date.now(),
    ...overrides,
  };
}

describe('Memory Repository, Hybrid Search, Cleanup & RAG', () => {
  beforeEach(async () => {
    await resetDBConnection();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  });

  it('saves page capture, creates historical snapshot on content change, and protects starred pages', async () => {
    const url = 'https://gpu.dev/memory-guide';
    const first = await savePageCapture(
      makePayload({
        url,
        title: 'GPU Memory Management Guide',
        textContent: 'CUDA memory allocation uses cudaMalloc and unified memory pools.',
      }),
      testEmbedder
    );

    expect(first.isNewPage).toBe(true);
    expect(first.contentChanged).toBe(true);

    // Revisit with changed content -> creates second snapshot
    const second = await savePageCapture(
      makePayload({
        url,
        title: 'GPU Memory Management Guide v2',
        textContent: 'CUDA memory allocation uses cudaMalloc, unified memory, and async stream-ordered allocators.',
      }),
      testEmbedder
    );

    expect(second.isNewPage).toBe(false);
    expect(second.contentChanged).toBe(true);
    expect(second.page.visitCount).toBe(2);

    const snaps = await getSnapshotsForPage(second.page.id);
    expect(snaps.length).toBe(2);

    // Star the page and verify snapshots become protected
    await setPageStarred(second.page.id, true);
    const protectedSnaps = await getSnapshotsForPage(second.page.id);
    expect(protectedSnaps.every((s) => s.protected)).toBe(true);
  });

  it('retrieves relevant pages via hybrid BM25 + vector search', async () => {
    await savePageCapture(
      makePayload({
        url: 'https://laptops.example.com/zenbook',
        title: 'Zenbook OLED Review',
        category: 'product',
        textContent: 'This ultrabook features a 14-inch OLED display, 16 GB RAM, and 1 TB NVMe SSD.',
      }),
      testEmbedder
    );

    await savePageCapture(
      makePayload({
        url: 'https://cooking.example.com/pasta',
        title: 'Homemade Pasta Recipe',
        category: 'article',
        textContent: 'Mix flour and eggs to prepare fresh tagliatelle pasta.',
      }),
      testEmbedder
    );

    const query = 'laptop with OLED display and 16 GB RAM';
    const hits = await hybridSearch(query, fallbackEmbed(query), { limit: 5 });

    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].page.url).toBe('https://laptops.example.com/zenbook');
  });

  it('evicts expired unstarred pages during cleanup while preserving starred pages', async () => {
    const oldTimestamp = Date.now() - 45 * 24 * 60 * 60 * 1000; // 45 days ago

    const starredRes = await savePageCapture(
      makePayload({
        url: 'https://papers.example.com/attention',
        title: 'FlashAttention Paper',
        textContent: 'IO-aware exact attention with tiling on GPU SRAM.',
        capturedAt: oldTimestamp,
      }),
      testEmbedder
    );
    await setPageStarred(starredRes.page.id, true);

    await savePageCapture(
      makePayload({
        url: 'https://news.example.com/temp',
        title: 'Temporary News Item',
        textContent: 'Ephemeral news article that should expire after retention window.',
        capturedAt: oldTimestamp,
      }),
      testEmbedder
    );

    const report = await runStorageCleanup(false);
    expect(report.removedPages).toBe(1);

    const remaining = await getAllPages();
    expect(remaining.length).toBe(1);
    expect(remaining[0].id).toBe(starredRes.page.id);
  });

  it('returns grounded citations in RAG and clearly reports when topic is missing', async () => {
    await saveSettings({ ollamaEnabled: false });

    await savePageCapture(
      makePayload({
        url: 'https://ml.example.com/quantization',
        title: 'LLM Quantization Techniques',
        textContent: 'AWQ and GPTQ reduce 16-bit weights to 4-bit integers for local LLM inference.',
      }),
      testEmbedder
    );

    const foundRag = await runConversationalRag(
      'quantization techniques for local LLM',
      fallbackEmbed('quantization techniques for local LLM')
    );
    expect(foundRag.foundInArchive).toBe(true);
    expect(foundRag.citations.length).toBeGreaterThan(0);

    const missingRag = await runConversationalRag(
      'quantum chromodynamics lattice gauge simulation',
      fallbackEmbed('quantum chromodynamics lattice gauge simulation')
    );
    expect(missingRag.foundInArchive).toBe(false);
    expect(missingRag.citations.length).toBe(0);
  });
});


import { getDB } from '../db/database';
import { scoreBM25 } from '../retrieval/bm25';
import { hybridSearch } from '../retrieval/hybridSearch';
import { cosineSimilarity } from '../retrieval/vectorIndex';
import type { BenchmarkMetric, BenchmarkReport } from '../types/memory';

export interface BenchmarkQueryCase {
  query: string;
  expectedPageId: string;
}

/**
 * Benchmarks BM25, Vector, and Hybrid retrieval using Recall@3, MRR, and latency (Section 11).
 */
export async function runRetrievalBenchmark(
  cases: BenchmarkQueryCase[],
  embedQuery: (text: string) => Promise<number[]>
): Promise<BenchmarkReport> {
  if (cases.length === 0) {
    return { queryCount: 0, metrics: [], ranAt: Date.now() };
  }

  const db = await getDB();
  const [pages, chunks, embeddings] = await Promise.all([
    db.getAll('pages'),
    db.getAll('chunks'),
    db.getAll('embeddings'),
  ]);

  const pageMap = new Map(pages.map((p) => [p.id, p]));
  const embByChunkId = new Map(embeddings.map((e) => [e.chunkId, e.vector]));

  const evaluate = async (mode: BenchmarkMetric['mode']): Promise<BenchmarkMetric> => {
    let hitsAt3 = 0;
    let mrrSum = 0;
    let totalMs = 0;

    for (const c of cases) {
      const start = performance.now();
      let rankedPageIds: string[] = [];

      if (mode === 'hybrid') {
        const vec = await embedQuery(c.query);
        const res = await hybridSearch(c.query, vec, { limit: 10 });
        rankedPageIds = res.map((r) => r.page.id);
      } else if (mode === 'bm25') {
        const docs = chunks.map((ch) => ({
          id: ch.id,
          text: `${pageMap.get(ch.pageId)?.title || ''} ${ch.text}`,
        }));
        const scores = scoreBM25(c.query, docs);
        const sorted = [...chunks]
          .map((ch) => ({ pageId: ch.pageId, score: scores.get(ch.id) || 0 }))
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score);
        rankedPageIds = Array.from(new Set(sorted.map((x) => x.pageId))).slice(0, 10);
      } else {
        const vec = await embedQuery(c.query);
        const sorted = [...chunks]
          .map((ch) => {
            const emb = embByChunkId.get(ch.id);
            return { pageId: ch.pageId, score: emb ? cosineSimilarity(vec, emb) : 0 };
          })
          .sort((a, b) => b.score - a.score);
        rankedPageIds = Array.from(new Set(sorted.map((x) => x.pageId))).slice(0, 10);
      }

      totalMs += performance.now() - start;

      const rankIdx = rankedPageIds.indexOf(c.expectedPageId);
      if (rankIdx !== -1) {
        if (rankIdx < 3) hitsAt3++;
        mrrSum += 1 / (rankIdx + 1);
      }
    }

    return {
      mode,
      recallAt3: hitsAt3 / cases.length,
      mrr: mrrSum / cases.length,
      avgLatencyMs: totalMs / cases.length,
    };
  };

  const metrics = [
    await evaluate('bm25'),
    await evaluate('vector'),
    await evaluate('hybrid'),
  ];

  return {
    queryCount: cases.length,
    metrics,
    ranAt: Date.now(),
  };
}

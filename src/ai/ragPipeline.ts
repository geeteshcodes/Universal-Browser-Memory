import { getSettings } from '../db/memoryRepository';
import { hybridSearch } from '../retrieval/hybridSearch';
import { chatWithOllama, checkOllamaHealth } from './ollamaClient';
import type { RagCitation, RagResponse, SearchFilters } from '../types/memory';

const MIN_RELEVANCE_SCORE = 0.22;

export async function runConversationalRag(
  query: string,
  queryVector: number[],
  filters?: SearchFilters
): Promise<RagResponse> {
  const settings = await getSettings();
  const hits = await hybridSearch(query, queryVector, {
    ...filters,
    limit: filters?.limit ?? 6,
  });

  const relevantHits = hits.filter(
    (h) => h.score >= MIN_RELEVANCE_SCORE && (h.bm25Score > 0 || h.vectorScore >= 0.28)
  );

  if (relevantHits.length === 0) {
    return {
      answer:
        'I could not find relevant information in your local browser memory for this query. Try broadening your terms or visiting/indexing more pages on this topic.',
      citations: [],
      usedOllama: false,
      modelName: 'none',
      foundInArchive: false,
    };
  }

  const citations: RagCitation[] = relevantHits.map((hit, idx) => ({
    index: idx + 1,
    pageId: hit.page.id,
    title: hit.page.title,
    url: hit.page.url,
    excerpt: hit.chunk.text.slice(0, 260) + (hit.chunk.text.length > 260 ? '…' : ''),
    score: hit.score,
  }));

  const contextBlock = relevantHits
    .map(
      (hit, idx) =>
        `[${idx + 1}] Title: ${hit.page.title}\nURL: ${hit.page.url}\nVisited: ${new Date(
          hit.page.lastVisitedAt
        ).toLocaleDateString()}\nExcerpt: ${hit.chunk.text}`
    )
    .join('\n\n---\n\n');

  if (settings.ollamaEnabled) {
    const health = await checkOllamaHealth(settings.ollamaBaseUrl);
    if (health.available) {
      try {
        const systemPrompt = [
          'You are Universal Browser Memory, a local-first personal browsing assistant.',
          'Answer the user question ONLY using the retrieved browser archive excerpts below.',
          'Cite sources inline using [1], [2], etc.',
          'If the excerpts do not contain enough information to answer part of the question, explicitly state what is missing from the archive rather than guessing.',
        ].join(' ');

        const answer = await chatWithOllama(settings.ollamaBaseUrl, settings.ollamaModel, [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: `Retrieved Browser Archive:\n\n${contextBlock}\n\nQuestion: ${query}`,
          },
        ]);

        if (answer) {
          return {
            answer,
            citations,
            usedOllama: true,
            modelName: settings.ollamaModel,
            foundInArchive: true,
          };
        }
      } catch {
        // Fall back to extractive summary below
      }
    }
  }

  // Extractive grounded fallback when Ollama is offline or disabled
  const summaryLines = citations.map(
    (c) => `• **[${c.index}] ${c.title}**: "${c.excerpt}"`
  );
  const answer = [
    `Found ${citations.length} relevant source(s) in your local browser memory (Ollama not connected — showing grounded archive excerpts):`,
    '',
    ...summaryLines,
  ].join('\n');

  return {
    answer,
    citations,
    usedOllama: false,
    modelName: 'extractive-local',
    foundInArchive: true,
  };
}

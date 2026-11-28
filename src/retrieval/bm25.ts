/**
 * Lightweight Okapi BM25 keyword retrieval over text chunks and page metadata.
 */

export interface BM25Document {
  id: string;
  text: string;
}

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of',
  'with', 'by', 'from', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could', 'should',
  'that', 'this', 'these', 'those', 'it', 'its', 'as', 'about', 'into', 'what',
  'which', 'who', 'when', 'where', 'how', 'i', 'me', 'my', 'you', 'your',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

export function scoreBM25(
  query: string,
  documents: BM25Document[],
  k1 = 1.5,
  b = 0.75
): Map<string, number> {
  const scores = new Map<string, number>();
  const queryTerms = tokenize(query);
  if (queryTerms.length === 0 || documents.length === 0) return scores;

  const tokenizedDocs = documents.map((doc) => ({
    id: doc.id,
    tokens: tokenize(doc.text),
  }));

  const N = tokenizedDocs.length;
  const avgdl =
    tokenizedDocs.reduce((sum, d) => sum + d.tokens.length, 0) / Math.max(1, N);

  // Document frequency per query term
  const df = new Map<string, number>();
  const uniqueQueryTerms = Array.from(new Set(queryTerms));

  for (const term of uniqueQueryTerms) {
    let count = 0;
    for (const doc of tokenizedDocs) {
      if (doc.tokens.includes(term)) count++;
    }
    df.set(term, count);
  }

  for (const doc of tokenizedDocs) {
    const dl = doc.tokens.length;
    if (dl === 0) continue;

    // Term frequencies in this document
    const tf = new Map<string, number>();
    for (const token of doc.tokens) {
      tf.set(token, (tf.get(token) || 0) + 1);
    }

    let score = 0;
    for (const term of queryTerms) {
      const termFreq = tf.get(term) || 0;
      if (termFreq === 0) continue;

      const docFreq = df.get(term) || 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const denom = termFreq + k1 * (1 - b + b * (dl / Math.max(1, avgdl)));
      score += idf * ((termFreq * (k1 + 1)) / denom);
    }

    if (score > 0) {
      scores.set(doc.id, score);
    }
  }

  return scores;
}


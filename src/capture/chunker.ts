import { hashString } from '../utils/hash';

export interface TextChunk {
  index: number;
  text: string;
  contentHash: string;
  tokenEstimate: number;
}

/**
 * Splits normalized text into overlapping chunks, preferring sentence/paragraph boundaries.
 */
export function chunkText(
  rawText: string,
  chunkSize = 500,
  chunkOverlap = 80
): TextChunk[] {
  const cleaned = rawText.replace(/\r\n/g, '\n').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const safeSize = Math.max(100, chunkSize);
  const safeOverlap = Math.min(Math.max(0, chunkOverlap), Math.floor(safeSize / 2));

  const chunks: TextChunk[] = [];
  const seenHashes = new Set<string>();
  let start = 0;
  let index = 0;

  while (start < cleaned.length) {
    let end = Math.min(start + safeSize, cleaned.length);

    // Prefer breaking at sentence or word boundary when not at the very end
    if (end < cleaned.length) {
      const slice = cleaned.slice(start, end);
      const lastSentence = Math.max(
        slice.lastIndexOf('. '),
        slice.lastIndexOf('! '),
        slice.lastIndexOf('? ')
      );
      if (lastSentence > safeSize * 0.5) {
        end = start + lastSentence + 1;
      } else {
        const lastSpace = slice.lastIndexOf(' ');
        if (lastSpace > safeSize * 0.5) {
          end = start + lastSpace;
        }
      }
    }

    const piece = cleaned.slice(start, end).trim();
    if (piece.length > 0) {
      const contentHash = hashString(piece);
      if (!seenHashes.has(contentHash)) {
        seenHashes.add(contentHash);
        chunks.push({
          index: index++,
          text: piece,
          contentHash,
          tokenEstimate: Math.ceil(piece.length / 4),
        });
      }
    }

    if (end >= cleaned.length) break;
    const nextStart = end - safeOverlap;
    start = nextStart > start ? nextStart : end;
  }

  return chunks;
}


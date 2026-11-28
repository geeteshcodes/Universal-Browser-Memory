import { chatWithOllama, checkOllamaHealth } from '../ai/ollamaClient';
import { getSettings } from '../db/memoryRepository';
import type { SnapshotDiffLine, SnapshotDiffResult, SnapshotRecord } from '../types/memory';

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Computes a clean sentence-level diff between two historical snapshots,
 * with optional local Ollama change summarization.
 */
export async function diffSnapshots(
  older: SnapshotRecord,
  newer: SnapshotRecord,
  includeAiSummary = false
): Promise<SnapshotDiffResult> {
  const oldLines = splitSentences(older.textContent);
  const newLines = splitSentences(newer.textContent);

  const oldSet = new Set(oldLines);
  const newSet = new Set(newLines);

  const lines: SnapshotDiffLine[] = [];
  let addedCount = 0;
  let removedCount = 0;

  for (const line of oldLines) {
    if (!newSet.has(line)) {
      lines.push({ type: 'removed', text: line });
      removedCount++;
    } else {
      lines.push({ type: 'unchanged', text: line });
    }
  }

  for (const line of newLines) {
    if (!oldSet.has(line)) {
      lines.push({ type: 'added', text: line });
      addedCount++;
    }
  }

  let aiSummary: string | undefined;
  if (includeAiSummary && (addedCount > 0 || removedCount > 0)) {
    const settings = await getSettings();
    if (settings.ollamaEnabled) {
      const health = await checkOllamaHealth(settings.ollamaBaseUrl);
      if (health.available) {
        try {
          const addedSample = lines
            .filter((l) => l.type === 'added')
            .slice(0, 8)
            .map((l) => `+ ${l.text}`)
            .join('\n');
          const removedSample = lines
            .filter((l) => l.type === 'removed')
            .slice(0, 8)
            .map((l) => `- ${l.text}`)
            .join('\n');

          aiSummary = await chatWithOllama(settings.ollamaBaseUrl, settings.ollamaModel, [
            {
              role: 'system',
              content: 'Summarize the key content changes between two webpage snapshots in 2-3 concise sentences.',
            },
            {
              role: 'user',
              content: `Removed:\n${removedSample || '(none)'}\n\nAdded:\n${addedSample || '(none)'}`,
            },
          ]);
        } catch {
          aiSummary = undefined;
        }
      }
    }
  }

  return {
    olderSnapshotId: older.id,
    newerSnapshotId: newer.id,
    addedCount,
    removedCount,
    lines: lines.slice(0, 120),
    aiSummary,
  };
}

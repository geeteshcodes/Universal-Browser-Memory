import { getDB } from '../db/database';
import { deletePage, getSettings, getStorageStats } from '../db/memoryRepository';
import type { CleanupReport } from '../types/memory';

/**
 * Intelligent Storage Manager (Section 4):
 * - Removes expired temporary (unstarred) pages past retentionDays.
 * - When storage exceeds cleanupThresholdPercent, evicts oldest unstarred pages
 *   until usage drops below target (70% of maxBytes).
 * - Never deletes starred pages or their protected snapshots.
 */
export async function runStorageCleanup(force = false): Promise<CleanupReport> {
  const db = await getDB();
  const settings = await getSettings();
  const statsBefore = await getStorageStats();
  const now = Date.now();

  const report: CleanupReport = {
    removedPages: 0,
    removedSnapshots: 0,
    removedChunks: 0,
    removedEmbeddings: 0,
    freedBytes: 0,
    ranAt: now,
  };

  const allPages = await db.getAll('pages');
  const retentionCutoff = now - settings.retentionDays * 24 * 60 * 60 * 1000;

  // 1. Remove expired temporary (unstarred) pages
  const unstarredPages = allPages.filter((p) => !p.starred);
  for (const page of unstarredPages) {
    if (page.lastVisitedAt < retentionCutoff) {
      const snaps = await db.getAllFromIndex('snapshots', 'by-pageId', page.id);
      const chunks = await db.getAllFromIndex('chunks', 'by-pageId', page.id);
      const embs = await db.getAllFromIndex('embeddings', 'by-pageId', page.id);

      await deletePage(page.id);
      report.removedPages++;
      report.removedSnapshots += snaps.length;
      report.removedChunks += chunks.length;
      report.removedEmbeddings += embs.length;
    }
  }

  // 2. Check quota threshold
  let currentStats = await getStorageStats();
  if (force || currentStats.usagePercent >= settings.cleanupThresholdPercent) {
    const remainingUnstarred = (await db.getAll('pages'))
      .filter((p) => !p.starred)
      .sort((a, b) => a.lastVisitedAt - b.lastVisitedAt); // oldest first

    const targetPercent = Math.max(50, settings.cleanupThresholdPercent - 15);

    for (const page of remainingUnstarred) {
      if (!force && currentStats.usagePercent <= targetPercent) break;
      if (force && currentStats.usagePercent <= 70 && report.removedPages > 0) break;

      const snaps = await db.getAllFromIndex('snapshots', 'by-pageId', page.id);
      const chunks = await db.getAllFromIndex('chunks', 'by-pageId', page.id);
      const embs = await db.getAllFromIndex('embeddings', 'by-pageId', page.id);

      await deletePage(page.id);
      report.removedPages++;
      report.removedSnapshots += snaps.length;
      report.removedChunks += chunks.length;
      report.removedEmbeddings += embs.length;

      currentStats = await getStorageStats();
    }
  }

  report.freedBytes = Math.max(0, statsBefore.totalBytes - currentStats.totalBytes);
  return report;
}


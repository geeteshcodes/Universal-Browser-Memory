import React, { useEffect, useState } from 'react';
import { Archive, ChevronRight, ExternalLink, GitCompare, History, Star, Trash2 } from 'lucide-react';
import { deletePage, getAllPages, getSnapshotsForPage } from '../../db/memoryRepository';
import type { PageRecord, SnapshotDiffResult, SnapshotRecord } from '../../types/memory';

interface ArchiveTabProps {
  onToggleStar: (pageId: string, starred: boolean) => Promise<void>;
}

export const ArchiveTab: React.FC<ArchiveTabProps> = ({ onToggleStar }) => {
  const [pages, setPages] = useState<PageRecord[]>([]);
  const [selectedPage, setSelectedPage] = useState<PageRecord | null>(null);
  const [snapshots, setSnapshots] = useState<SnapshotRecord[]>([]);
  const [activeSnapshot, setActiveSnapshot] = useState<SnapshotRecord | null>(null);
  const [diffResult, setDiffResult] = useState<SnapshotDiffResult | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);

  const loadStarred = async () => {
    const starred = await getAllPages({ starredOnly: true });
    setPages(starred);
  };

  useEffect(() => {
    void loadStarred();
  }, []);

  const openSnapshots = async (page: PageRecord) => {
    setSelectedPage(page);
    setDiffResult(null);
    const snaps = await getSnapshotsForPage(page.id);
    setSnapshots(snaps);
    setActiveSnapshot(snaps[0] || null);
  };

  const handleCompareLatest = async () => {
    if (!selectedPage || snapshots.length < 2) return;
    setDiffLoading(true);
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'DIFF_SNAPSHOTS',
        pageId: selectedPage.id,
        olderSnapshotId: snapshots[1].id,
        newerSnapshotId: snapshots[0].id,
        includeAiSummary: true,
      });
      if (res?.ok) {
        setDiffResult(res.diff);
      }
    } finally {
      setDiffLoading(false);
    }
  };

  const handleUnstar = async (pageId: string) => {
    await onToggleStar(pageId, false);
    if (selectedPage?.id === pageId) {
      setSelectedPage(null);
      setSnapshots([]);
      setActiveSnapshot(null);
    }
    await loadStarred();
  };

  const handleDelete = async (pageId: string) => {
    await deletePage(pageId);
    if (selectedPage?.id === pageId) {
      setSelectedPage(null);
      setSnapshots([]);
      setActiveSnapshot(null);
    }
    await loadStarred();
  };

  if (selectedPage) {
    return (
      <div className="flex flex-col gap-3">
        <button
          onClick={() => setSelectedPage(null)}
          className="text-xs text-indigo-400 hover:text-indigo-300 self-start"
        >
          ← Back to Starred Archive
        </button>

        <div className="bg-slate-900 border border-slate-800 rounded-lg p-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">{selectedPage.title}</h3>
              <a
                href={selectedPage.url}
                target="_blank"
                rel="noreferrer"
                className="text-[11px] text-indigo-300 hover:underline flex items-center gap-1 mt-0.5"
              >
                {selectedPage.domain}
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
              Protected
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs font-medium text-slate-300">
          <span className="flex items-center gap-1.5">
            <History className="w-3.5 h-3.5 text-indigo-400" />
            <span>Historical Snapshots ({snapshots.length})</span>
          </span>
          {snapshots.length >= 2 && (
            <button
              onClick={() => (diffResult ? setDiffResult(null) : handleCompareLatest())}
              disabled={diffLoading}
              className="flex items-center gap-1 text-[11px] bg-slate-800 hover:bg-slate-700 text-indigo-300 px-2 py-1 rounded transition"
            >
              <GitCompare className="w-3 h-3" />
              <span>{diffLoading ? 'Diffing...' : diffResult ? 'Hide Diff' : 'Compare Latest'}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {snapshots.map((snap, idx) => (
            <button
              key={snap.id}
              onClick={() => {
                setDiffResult(null);
                setActiveSnapshot(snap);
              }}
              className={`px-2.5 py-1 rounded text-[11px] border transition ${
                !diffResult && activeSnapshot?.id === snap.id
                  ? 'bg-indigo-600 border-indigo-500 text-white'
                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
              }`}
            >
              v{snapshots.length - idx} • {new Date(snap.capturedAt).toLocaleDateString()}
            </button>
          ))}
        </div>

        {diffResult ? (
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-3 text-xs max-h-[340px] overflow-y-auto flex flex-col gap-2">
            <div className="flex items-center gap-3 text-[11px]">
              <span className="text-emerald-400">+{diffResult.addedCount} added</span>
              <span className="text-rose-400">-{diffResult.removedCount} removed</span>
            </div>
            {diffResult.aiSummary && (
              <div className="bg-indigo-600/15 border border-indigo-500/30 rounded p-2 text-[11px] text-indigo-200">
                {diffResult.aiSummary}
              </div>
            )}
            <div className="flex flex-col gap-1 font-mono text-[11px]">
              {diffResult.lines.map((l, idx) => (
                <div
                  key={idx}
                  className={`px-1.5 py-0.5 rounded ${
                    l.type === 'added'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : l.type === 'removed'
                        ? 'bg-rose-500/15 text-rose-300 line-through'
                        : 'text-slate-400'
                  }`}
                >
                  {l.type === 'added' ? '+ ' : l.type === 'removed' ? '- ' : '  '}
                  {l.text}
                </div>
              ))}
            </div>
          </div>
        ) : (
          activeSnapshot && (
            <div className="bg-slate-900 border border-slate-800 rounded-lg p-3 text-xs text-slate-300 max-h-[340px] overflow-y-auto leading-relaxed whitespace-pre-wrap">
              {activeSnapshot.textContent}
            </div>
          )
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span className="flex items-center gap-1.5">
          <Archive className="w-3.5 h-3.5 text-amber-400" />
          <span>Permanent Protected Memory ({pages.length})</span>
        </span>
      </div>

      {pages.length === 0 ? (
        <div className="text-center py-8 text-xs text-slate-400 border border-dashed border-slate-800 rounded-lg">
          No starred pages yet. Star any page from Search, History, or the extension popup to
          protect it permanently.
        </div>
      ) : (
        pages.map((page) => (
          <div
            key={page.id}
            className="bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-lg p-3 flex flex-col gap-1.5"
          >
            <div className="flex items-start justify-between gap-2">
              <button
                onClick={() => openSnapshots(page)}
                className="text-left text-sm font-medium text-slate-100 hover:text-indigo-300 line-clamp-1 flex items-center gap-1"
              >
                <span>{page.title}</span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-500" />
              </button>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => handleUnstar(page.id)}
                  title="Unstar page"
                  className="text-amber-400 hover:text-slate-400 transition"
                >
                  <Star className="w-4 h-4 fill-amber-400" />
                </button>
                <button
                  onClick={() => handleDelete(page.id)}
                  title="Delete from memory"
                  className="text-slate-500 hover:text-rose-400 transition"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              <span>{page.domain}</span>
              <span>•</span>
              <span>{page.visitCount} visit(s)</span>
              <span className="ml-auto">
                Starred {page.starredAt ? new Date(page.starredAt).toLocaleDateString() : ''}
              </span>
            </div>
          </div>
        ))
      )}
    </div>
  );
};


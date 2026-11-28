import React, { useEffect, useState } from 'react';
import { Clock, ExternalLink, RefreshCw, Star, Trash2 } from 'lucide-react';
import { deletePage, getAllPages } from '../../db/memoryRepository';
import type { PageRecord } from '../../types/memory';

interface HistoryTabProps {
  onToggleStar: (pageId: string, starred: boolean) => Promise<void>;
}

export const HistoryTab: React.FC<HistoryTabProps> = ({ onToggleStar }) => {
  const [pages, setPages] = useState<PageRecord[]>([]);
  const [loading, setLoading] = useState(false);

  const loadPages = async () => {
    setLoading(true);
    try {
      const list = await getAllPages({ limit: 50 });
      setPages(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPages();
  }, []);

  const handleStar = async (page: PageRecord) => {
    await onToggleStar(page.id, !page.starred);
    await loadPages();
  };

  const handleDelete = async (pageId: string) => {
    await deletePage(pageId);
    await loadPages();
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span className="flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-indigo-400" />
          <span>Recently Indexed Pages ({pages.length})</span>
        </span>
        <button
          onClick={loadPages}
          disabled={loading}
          className="flex items-center gap-1 text-slate-400 hover:text-slate-200 transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {pages.length === 0 ? (
        <div className="text-center py-8 text-xs text-slate-400 border border-dashed border-slate-800 rounded-lg">
          No pages indexed yet. Browse normally or click "Index Current Page" in the popup.
        </div>
      ) : (
        pages.map((page) => (
          <div
            key={page.id}
            className="bg-slate-900 border border-slate-800 rounded-lg p-2.5 flex flex-col gap-1"
          >
            <div className="flex items-start justify-between gap-2">
              <a
                href={page.url}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-medium text-indigo-300 hover:text-indigo-200 line-clamp-1 flex items-center gap-1"
              >
                {page.title}
                <ExternalLink className="w-3 h-3 shrink-0 opacity-70" />
              </a>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => handleStar(page)}
                  title={page.starred ? 'Unstar' : 'Star to protect'}
                  className="text-slate-400 hover:text-amber-400 transition"
                >
                  <Star
                    className={`w-3.5 h-3.5 ${page.starred ? 'fill-amber-400 text-amber-400' : ''}`}
                  />
                </button>
                <button
                  onClick={() => handleDelete(page.id)}
                  title="Delete"
                  className="text-slate-500 hover:text-rose-400 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 text-[10px] text-slate-400">
              <span className="truncate max-w-[140px]">{page.domain}</span>
              <span>•</span>
              <span>{page.category}</span>
              <span className="ml-auto">
                {new Date(page.lastVisitedAt).toLocaleString()}
              </span>
            </div>
          </div>
        ))
      )}
    </div>
  );
};


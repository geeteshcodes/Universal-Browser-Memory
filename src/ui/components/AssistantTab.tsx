import React, { useEffect, useState } from 'react';
import { Bot, ExternalLink, Send, Sparkles } from 'lucide-react';
import { checkOllamaHealth } from '../../ai/ollamaClient';
import { getSettings } from '../../db/memoryRepository';
import type { RagCitation, RagResponse } from '../../types/memory';

interface ChatEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  citations?: RagCitation[];
  modelName?: string;
}

export const AssistantTab: React.FC = () => {
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatEntry[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Ask anything about your browsing memory. I will retrieve relevant pages and cite sources from your local archive.',
    },
  ]);
  const [loading, setLoading] = useState(false);
  const [ollamaOnline, setOllamaOnline] = useState<boolean | null>(null);
  const [ollamaModel, setOllamaModel] = useState('');

  useEffect(() => {
    (async () => {
      const settings = await getSettings();
      setOllamaModel(settings.ollamaModel);
      if (!settings.ollamaEnabled) {
        setOllamaOnline(false);
        return;
      }
      const health = await checkOllamaHealth(settings.ollamaBaseUrl);
      setOllamaOnline(health.available);
    })();
  }, []);

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = input.trim();
    if (!query || loading) return;

    setInput('');
    setMessages((prev) => [
      ...prev,
      { id: `u_${Date.now()}`, role: 'user', text: query },
    ]);
    setLoading(true);

    try {
      const res = await chrome.runtime.sendMessage({
        type: 'ASK_RAG',
        query,
      });

      if (res?.ok && res.rag) {
        const rag = res.rag as RagResponse;
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: 'assistant',
            text: rag.answer,
            citations: rag.citations,
            modelName: rag.modelName,
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: 'assistant',
            text: res?.error || 'Failed to query local memory.',
          },
        ]);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-140px)] min-h-[420px]">
      <div className="flex items-center justify-between px-2 py-1.5 mb-2 rounded-md bg-slate-900 border border-slate-800 text-[11px]">
        <div className="flex items-center gap-1.5 text-slate-300">
          <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
          <span>Local RAG</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span
            className={`w-2 h-2 rounded-full ${
              ollamaOnline ? 'bg-emerald-400' : 'bg-amber-400'
            }`}
          />
          <span className="text-slate-400">
            {ollamaOnline === null
              ? 'Checking Ollama...'
              : ollamaOnline
                ? `Ollama (${ollamaModel})`
                : 'Extractive fallback (Ollama offline)'}
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto flex flex-col gap-3 pr-1">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`rounded-lg p-3 text-xs leading-relaxed ${
              m.role === 'user'
                ? 'bg-indigo-600/20 border border-indigo-500/30 text-slate-100 ml-6'
                : 'bg-slate-900 border border-slate-800 text-slate-200 mr-2'
            }`}
          >
            {m.role === 'assistant' && (
              <div className="flex items-center gap-1.5 text-[11px] text-indigo-300 font-medium mb-1">
                <Bot className="w-3.5 h-3.5" />
                <span>Browser Memory</span>
                {m.modelName && (
                  <span className="ml-auto text-[10px] text-slate-500">{m.modelName}</span>
                )}
              </div>
            )}

            <div className="whitespace-pre-wrap">{m.text}</div>

            {m.citations && m.citations.length > 0 && (
              <div className="mt-2.5 pt-2 border-t border-slate-800 flex flex-col gap-1">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">
                  Sources
                </span>
                {m.citations.map((c) => (
                  <a
                    key={c.pageId}
                    href={c.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200 truncate"
                  >
                    <span className="text-slate-400 font-mono">[{c.index}]</span>
                    <span className="truncate">{c.title}</span>
                    <ExternalLink className="w-3 h-3 shrink-0 opacity-70" />
                  </a>
                ))}
              </div>
            )}
          </div>
        ))}
        {loading && (
          <div className="text-xs text-slate-400 italic px-2">
            Searching archive and generating response...
          </div>
        )}
      </div>

      <form onSubmit={handleAsk} className="mt-2 flex items-center gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask a question about your browsing history..."
          className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white p-2 rounded-lg transition"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};


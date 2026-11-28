import React, { useState } from 'react';
import { Archive, Bot, Brain, Clock, Network, Search, Settings } from 'lucide-react';
import { SearchTab } from '../components/SearchTab';
import { AssistantTab } from '../components/AssistantTab';
import { ArchiveTab } from '../components/ArchiveTab';
import { GraphTab } from '../components/GraphTab';
import { HistoryTab } from '../components/HistoryTab';
import { SettingsTab } from '../components/SettingsTab';

type TabId = 'search' | 'assistant' | 'archive' | 'graph' | 'history' | 'settings';

const TABS: Array<{ id: TabId; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'search', label: 'Search', icon: Search },
  { id: 'assistant', label: 'Ask AI', icon: Bot },
  { id: 'archive', label: 'Archive', icon: Archive },
  { id: 'graph', label: 'Graph', icon: Network },
  { id: 'history', label: 'History', icon: Clock },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const SidePanelApp: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>('search');

  const handleToggleStar = async (pageId: string, starred: boolean) => {
    await chrome.runtime.sendMessage({ type: 'STAR_PAGE', pageId, starred });
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="px-4 py-3 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur sticky top-0 z-10">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center">
            <Brain className="w-4 h-4 text-indigo-400" />
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-slate-100">
              Universal Browser Memory
            </h1>
            <p className="text-[10px] text-slate-400">On-device multimodal web archive</p>
          </div>
        </div>

        <nav className="grid grid-cols-6 gap-1 mt-3 bg-slate-900 p-1 rounded-lg border border-slate-800">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-col items-center gap-0.5 py-1.5 rounded-md text-[10px] font-medium transition ${
                  active
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      <main className="flex-1 p-3.5 overflow-y-auto">
        {activeTab === 'search' && <SearchTab onToggleStar={handleToggleStar} />}
        {activeTab === 'assistant' && <AssistantTab />}
        {activeTab === 'archive' && <ArchiveTab onToggleStar={handleToggleStar} />}
        {activeTab === 'graph' && <GraphTab />}
        {activeTab === 'history' && <HistoryTab onToggleStar={handleToggleStar} />}
        {activeTab === 'settings' && <SettingsTab />}
      </main>
    </div>
  );
};


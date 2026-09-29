/**
 * atCOM shell: the tab bar, the three tab panes (kept mounted, hidden when
 * inactive) and the ActionPanel docked on the right — the same frame as
 * card-trace's App so both tools feel like siblings.
 */
import { useState } from 'react';
import { FileText, ListChecks, Terminal } from 'lucide-react';
import { ActionPanel } from './components/ActionPanel';
import { EmptyState } from './components/EmptyState';

type TabId = 'terminal' | 'sequence' | 'apdu';

const TABS: { id: TabId; label: string; icon: typeof FileText }[] = [
  { id: 'terminal', label: 'Terminal', icon: Terminal },
  { id: 'sequence', label: 'Sequence', icon: ListChecks },
  { id: 'apdu', label: 'APDU exchanges', icon: FileText },
];

function App() {
  const [activeTab, setActiveTab] = useState<TabId>('terminal');

  return (
    <div className="h-screen flex flex-col bg-[#0b0e17] text-[#e4e6ed] overflow-hidden">
      <div className="flex items-end gap-1 px-4 pt-2 bg-[#0d1019] border-b border-[#1e2230] shrink-0">
        {TABS.map(tab => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-t-lg border-b-2 transition-colors ${
                isActive
                  ? 'text-[#e4e6ed] border-[#3b82f6] bg-[#12151f]'
                  : 'text-[#6b7290] border-transparent hover:text-[#c0c4d4] hover:bg-[#10131d]'
              }`}
            >
              <Icon className={`w-4 h-4 ${isActive ? 'text-[#3b82f6]' : ''}`} />
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 flex overflow-hidden">
        <div className={`flex-1 min-w-0 ${activeTab === 'terminal' ? 'flex' : 'hidden'}`}>
          <EmptyState
            icon={Terminal}
            title="No port open"
            hint="Select a COM port and open it to start talking to the modem"
          />
        </div>
        <div className={`flex-1 min-w-0 ${activeTab === 'sequence' ? 'flex' : 'hidden'}`}>
          <EmptyState
            icon={ListChecks}
            title="No sequence loaded"
            hint="Load a QCOM .ini file or pick one from the repository"
          />
        </div>
        <div className={`flex-1 min-w-0 ${activeTab === 'apdu' ? 'flex' : 'hidden'}`}>
          <EmptyState
            icon={FileText}
            title="No AT+CSIM exchange yet"
            hint="AT+CSIM commands and their responses appear here as APDU exchanges"
          />
        </div>
        <ActionPanel />
      </div>
    </div>
  );
}

export default App;

import { useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useApp } from './app/store';
import { HandView } from './ui/HandView';
import { History } from './ui/History';
import { NewSession } from './ui/NewSession';
import { Settings } from './ui/Settings';
import { TableView } from './ui/TableView';

type Tab = 'play' | 'history' | 'settings';

export function App() {
  const [tab, setTab] = useState<Tab>('play');
  const loading = useApp((s) => s.loading);
  const session = useApp((s) => s.session);
  const toast = useApp((s) => s.toast);
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  let screen = null;
  if (loading) screen = <div className="screen" />;
  else if (tab === 'history') screen = <History />;
  else if (tab === 'settings') screen = <Settings />;
  else if (!session) screen = <NewSession />;
  else if (session.current) screen = <HandView key={session.current.id} session={session} />;
  else screen = <TableView session={session} />;

  return (
    <div className="app">
      {needRefresh && (
        <div className="banner">
          <span className="grow">A new version is ready.</span>
          <button className="btn primary" style={{ minHeight: 38 }} onClick={() => void updateServiceWorker(true)}>
            Update
          </button>
        </div>
      )}
      {screen}
      <nav className="tabbar">
        <TabButton tab="play" cur={tab} set={setTab} icon="♠" label="Play" />
        <TabButton tab="history" cur={tab} set={setTab} icon="☰" label="History" />
        <TabButton tab="settings" cur={tab} set={setTab} icon="⚙" label="Settings" />
      </nav>
      {toast && (
        <div key={toast.id} className={`toast ${toast.kind}`} role="status">
          {toast.text}
        </div>
      )}
    </div>
  );
}

function TabButton({ tab, cur, set, icon, label }: { tab: Tab; cur: Tab; set: (t: Tab) => void; icon: string; label: string }) {
  return (
    <button className={cur === tab ? 'on' : ''} onClick={() => set(tab)}>
      <span className="ico">{icon}</span>
      {label}
    </button>
  );
}

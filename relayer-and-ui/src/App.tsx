import { useEffect, useState } from 'react';
import type { CredentialFixtureItem, PublicLedgerSnapshot } from './types';
import { CorporateLanding } from './components/CorporateLanding';
import { MathTerminal } from './components/MathTerminal';
import { fetchJsonSafe } from './lib/api';

type PageRoute = 'home' | 'terminal';

const rawBaseUrl =
  (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
const basePath = rawBaseUrl === '/' ? '' : rawBaseUrl.replace(/\/+$/, '');

function routeFromLocation(): PageRoute {
  if (typeof window === 'undefined') return 'home';
  const path = window.location.pathname.toLowerCase();
  const localPath =
    basePath && path.startsWith(basePath.toLowerCase()) ? path.slice(basePath.length) : path;
  const hash = window.location.hash.toLowerCase();
  if (
    localPath.startsWith('/terminal') ||
    localPath.startsWith('/math') ||
    hash === '#/terminal' ||
    hash === '#/math'
  ) {
    return 'terminal';
  }
  return 'home';
}

export default function App() {
  const [route, setRoute] = useState<PageRoute>(routeFromLocation);
  const [laceStatus, setLaceStatus] = useState<string>('Connect Lace Wallet');
  const [ledgerState, setLedgerState] = useState<PublicLedgerSnapshot | null>(null);
  const [fixtures, setFixtures] = useState<CredentialFixtureItem[]>([]);
  const [merkleRoot, setMerkleRoot] = useState<string>('');
  const [backendOffline, setBackendOffline] = useState<boolean>(false);

  const refreshLedger = async () => {
    const res = await fetchJsonSafe<PublicLedgerSnapshot>('/api/ledger/state');
    if (res.ok && res.data) {
      setLedgerState(res.data);
      setBackendOffline(false);
    } else if (res.isHtmlFallback || res.status === 0 || res.status === 404) {
      setBackendOffline(true);
    }
  };

  useEffect(() => {
    void refreshLedger();
    void fetchJsonSafe<{ fixtures?: CredentialFixtureItem[]; merkleRoot?: string }>(
      '/api/credentials/fixtures'
    ).then((res) => {
      if (res.ok && res.data && Array.isArray(res.data.fixtures)) {
        setFixtures(res.data.fixtures);
        setMerkleRoot(res.data.merkleRoot ?? '');
        setBackendOffline(false);
      } else if (res.isHtmlFallback || res.status === 0 || res.status === 404) {
        setBackendOffline(true);
      }
    });

    const onPop = () => setRoute(routeFromLocation());
    window.addEventListener('popstate', onPop);
    window.addEventListener('hashchange', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('hashchange', onPop);
    };
  }, []);

  const navigateTo = (target: PageRoute) => {
    const nextPath = target === 'terminal' ? `${basePath}/terminal` : `${basePath}/`;
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setRoute(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const connectLace = async () => {
    const lace = window.midnight?.mnLace;
    if (!lace) {
      setLaceStatus('Guest DUST Sponsor Active');
      return;
    }
    try {
      if (lace.connect) {
        await lace.connect('preprod');
      } else if (lace.enable) {
        await lace.enable();
      }
      setLaceStatus('Lace Connected (Preprod)');
    } catch {
      setLaceStatus('Guest DUST Sponsor Active');
    }
  };

  if (route === 'terminal') {
    return (
      <MathTerminal
        ledgerState={ledgerState}
        fixtures={fixtures}
        merkleRoot={merkleRoot}
        backendOffline={backendOffline}
        laceStatus={laceStatus}
        onConnectLace={connectLace}
        onRefreshLedger={refreshLedger}
        onNavigateHome={() => navigateTo('home')}
      />
    );
  }

  return (
    <CorporateLanding
      ledgerState={ledgerState}
      laceStatus={laceStatus}
      onConnectLace={connectLace}
      onNavigateTerminal={() => navigateTo('terminal')}
    />
  );
}

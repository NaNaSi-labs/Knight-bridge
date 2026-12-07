import { useEffect, useState } from 'react';
import type { CredentialFixtureItem, PublicLedgerSnapshot } from './types';
import { CorporateLanding } from './components/CorporateLanding';
import { MathTerminal } from './components/MathTerminal';

type PageRoute = 'home' | 'terminal';

function routeFromLocation(): PageRoute {
  if (typeof window === 'undefined') return 'home';
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  if (path.startsWith('/terminal') || path.startsWith('/math') || hash === '#/terminal') {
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

  const refreshLedger = async () => {
    try {
      const res = await fetch('/api/ledger/state');
      if (res.ok) {
        setLedgerState(await res.json());
      }
    } catch {
      // ignore initial boot polling errors
    }
  };

  useEffect(() => {
    void refreshLedger();
    fetch('/api/credentials/fixtures')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.fixtures)) {
          setFixtures(data.fixtures);
          setMerkleRoot(data.merkleRoot ?? '');
        }
      })
      .catch(() => {});

    const onPop = () => setRoute(routeFromLocation());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigateTo = (target: PageRoute) => {
    const nextPath = target === 'terminal' ? '/terminal' : '/';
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

import { useEffect, useState } from 'react';
import type {
  CredentialFixtureItem,
  PublicLedgerSnapshot,
  VerificationOutcome,
} from './types';

export default function App() {
  const [activeTab, setActiveTab] = useState<'consensus' | 'claim'>('consensus');
  const [laceStatus, setLaceStatus] = useState<string>('Guest Mode (DUST Sponsored)');
  const [ledgerState, setLedgerState] = useState<PublicLedgerSnapshot | null>(null);

  // Tab 1 state
  const [samplePayload, setSamplePayload] = useState<Record<string, unknown> | null>(null);
  const [verifyOutcome, setVerifyOutcome] = useState<VerificationOutcome | null>(null);
  const [relayHeaderTx, setRelayHeaderTx] = useState<{
    txHash: string;
    blockNumber: string;
    stateRoot: string;
    attestationDigest: string;
    mode: string;
  } | null>(null);
  const [tab1Busy, setTab1Busy] = useState(false);
  const [tab1Error, setTab1Error] = useState<string | null>(null);

  // Tab 2 state
  const [fixtures, setFixtures] = useState<CredentialFixtureItem[]>([]);
  const [merkleRoot, setMerkleRoot] = useState<string>('');
  const [selectedIdx, setSelectedIdx] = useState<number>(1);
  const [secretSalt, setSecretSalt] = useState<string>(
    '0xdeadbeefcafebabe0123456789abcdefdeadbeefcafebabe0123456789abcdef'
  );
  const [claimResult, setClaimResult] = useState<{
    txHash: string;
    nullifier: string;
    blockNumber: string;
    verifiedClaimsCount: string;
    mode: string;
  } | null>(null);
  const [tab2Busy, setTab2Busy] = useState(false);
  const [tab2Error, setTab2Error] = useState<string | null>(null);
  const [nullifierQuery, setNullifierQuery] = useState<string>('');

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
          if (data.fixtures[1]) {
            setSecretSalt(data.fixtures[1].defaultSalt);
          }
        }
      })
      .catch(() => {});
  }, []);

  const connectLace = async () => {
    const lace = window.midnight?.mnLace;
    if (!lace) {
      setLaceStatus('Lace Not Detected — Using Guest DUST Sponsor');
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
      setLaceStatus('Lace Cancelled — Guest Mode Active');
    }
  };

  const handleLoadSample = async () => {
    setTab1Error(null);
    setTab1Busy(true);
    try {
      const res = await fetch('/api/benchmarks');
      if (!res.ok) throw new Error(`prover-service returned ${res.status}`);
      const data = await res.json();
      setSamplePayload(data.samplePayload);
    } catch (e: unknown) {
      setTab1Error(
        `Could not reach prover-service (/api/benchmarks). Start prover-service on :3001. (${
          e instanceof Error ? e.message : String(e)
        })`
      );
    } finally {
      setTab1Busy(false);
    }
  };

  const handleVerifyPairing = async () => {
    if (!samplePayload) return;
    setTab1Error(null);
    setTab1Busy(true);
    try {
      const res = await fetch('/api/verify-pairing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(samplePayload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Verification failed');
      setVerifyOutcome(data);
    } catch (e: unknown) {
      setTab1Error(e instanceof Error ? e.message : String(e));
    } finally {
      setTab1Busy(false);
    }
  };

  const handleRelayHeader = async () => {
    if (!verifyOutcome) return;
    setTab1Error(null);
    setTab1Busy(true);
    try {
      const res = await fetch('/api/relay/header', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blockNumber: verifyOutcome.blockNumber,
          stateRoot: verifyOutcome.stateRoot,
          attestationDigest: verifyOutcome.attestationCommitment,
          attesterSignature: verifyOutcome.attesterSignature,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Header relay failed');
      setRelayHeaderTx(data);
      await refreshLedger();
    } catch (e: unknown) {
      setTab1Error(e instanceof Error ? e.message : String(e));
    } finally {
      setTab1Busy(false);
    }
  };

  const handleSubmitClaim = async () => {
    const fixture = fixtures[selectedIdx];
    if (!fixture) return;
    setTab2Error(null);
    setTab2Busy(true);
    try {
      const targetBlock =
        ledgerState?.latestBlockNumber && ledgerState.latestBlockNumber !== '0'
          ? ledgerState.latestBlockNumber
          : '21345678';
      const res = await fetch('/api/relay/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blockNumber: targetBlock,
          secretSalt,
          merkleProofWitness: {
            ethAddress: fixture.ethAddress,
            balanceWei: fixture.balanceWei,
            siblings: fixture.siblings,
            isLeft: fixture.isLeft,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Claim failed');
      setClaimResult(data);
      setNullifierQuery(data.nullifier);
      await refreshLedger();
    } catch (e: unknown) {
      setTab2Error(e instanceof Error ? e.message : String(e));
    } finally {
      setTab2Busy(false);
    }
  };

  const selectedFixture = fixtures[selectedIdx];
  const nullifierIsSpent =
    nullifierQuery && ledgerState
      ? ledgerState.spentNullifiers.includes(nullifierQuery.toLowerCase())
      : false;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/70 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div>
            <div className="flex items-center gap-3">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 font-mono text-sm font-bold text-white">
                KB
              </span>
              <h1 className="text-xl font-bold tracking-tight text-white">knight-bridge</h1>
              <span className="rounded-full border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-0.5 text-xs font-medium text-indigo-300">
                Ethereum -&gt; Midnight Preprod (Ledger 9)
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Witness-assisted Halo2 BN254 pairing consensus relay + unlinkable Compact credential claims
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300">
              Mode: {ledgerState?.mode === 'preprod' ? 'Midnight Preprod' : 'Compact Simulator'}
            </span>
            <button
              onClick={connectLace}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-indigo-500 hover:bg-slate-700"
            >
              {laceStatus}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        <div className="mb-6 flex gap-2 border-b border-slate-800 pb-3">
          <button
            onClick={() => setActiveTab('consensus')}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              activeTab === 'consensus'
                ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/20'
                : 'bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            1. Relay Eth Consensus
          </button>
          <button
            onClick={() => setActiveTab('claim')}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              activeTab === 'claim'
                ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/20'
                : 'bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            2. Private Credential Claim
          </button>
        </div>

        {activeTab === 'consensus' ? (
          <div className="grid gap-6 lg:grid-cols-5">
            <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-3">
              <h2 className="text-lg font-semibold text-white">
                Ethereum Beacon Header + BN254 Pairing Pipeline
              </h2>
              <p className="text-sm text-slate-400">
                Load an Ethereum Beacon state root proof, verify it through{' '}
                <code className="rounded bg-slate-800 px-1.5 py-0.5 text-indigo-300">
                  PairingVerifierBackend
                </code>
                , and sponsor-relay{' '}
                <code className="rounded bg-slate-800 px-1.5 py-0.5 text-indigo-300">
                  updateEthHeader
                </code>{' '}
                onto Midnight without requiring user DUST.
              </p>

              <div className="flex flex-wrap gap-3">
                <button
                  onClick={handleLoadSample}
                  disabled={tab1Busy}
                  className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:opacity-50"
                >
                  Load Sample Ethereum Header Proof
                </button>
                <button
                  onClick={handleVerifyPairing}
                  disabled={!samplePayload || tab1Busy}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-40"
                >
                  Run prover-service Verification
                </button>
                <button
                  onClick={handleRelayHeader}
                  disabled={!verifyOutcome || tab1Busy}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-40"
                >
                  Relay updateEthHeader to Midnight
                </button>
              </div>

              {tab1Error && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
                  {tab1Error}
                </div>
              )}

              {samplePayload && (
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-4">
                  <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
                    <span>Loaded Header Proof Fixture</span>
                    <span className="font-mono text-indigo-300">
                      Block #{String(samplePayload.blockNumber)}
                    </span>
                  </div>
                  <pre className="max-h-48 overflow-auto font-mono text-xs text-slate-300">
                    {JSON.stringify(
                      {
                        blockNumber: samplePayload.blockNumber,
                        stateRoot: samplePayload.stateRoot,
                        publicInputs: samplePayload.publicInputs,
                        proofPiA: (samplePayload.proof as { pi_a?: unknown })?.pi_a,
                      },
                      null,
                      2
                    )}
                  </pre>
                </div>
              )}

              {verifyOutcome && (
                <div className="space-y-2 rounded-lg border border-indigo-500/30 bg-indigo-950/30 p-4 text-xs">
                  <div className="font-semibold text-indigo-200">
                    Halo2 Groth16 Pairing Verified + Secp256k1 Attestation Signed (
                    {verifyOutcome.verificationTimeMs.toFixed(2)} ms)
                  </div>
                  <div className="font-mono text-slate-300 break-all">
                    attestationDigest: {verifyOutcome.attestationCommitment}
                  </div>
                  <div className="font-mono text-slate-400 break-all">
                    sig.r: {verifyOutcome.attesterSignature.r}
                  </div>
                  {verifyOutcome.circuitMeasurement && (
                    <div className="font-mono text-emerald-300">
                      Live Halo2 Circuit ({verifyOutcome.circuitMeasurement.mode}, k=
                      {verifyOutcome.circuitMeasurement.degreeK}):{' '}
                      {verifyOutcome.circuitMeasurement.totalCells.toLocaleString()} total cells
                    </div>
                  )}
                  <div className="font-mono text-slate-400 break-all">
                    vkHash: {verifyOutcome.vkHash}
                  </div>
                </div>
              )}

              {relayHeaderTx && (
                <div className="space-y-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/30 p-4 text-xs">
                  <div className="font-semibold text-emerald-300">
                    Anchored on Midnight ({relayHeaderTx.mode}) — DUST Paid by Sponsor Relayer
                  </div>
                  <div className="font-mono text-slate-200 break-all">
                    txHash: {relayHeaderTx.txHash}
                  </div>
                  <div className="font-mono text-slate-400">
                    blockNumber: {relayHeaderTx.blockNumber}
                  </div>
                </div>
              )}
            </section>

            <aside className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">Halo2 Cell &amp; Speedup Badge</h3>
                <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-bold text-emerald-300">
                  {verifyOutcome
                    ? `${verifyOutcome.metrics.fixedVsNaiveCellReduction.toFixed(2)}x Fewer Cells`
                    : '5.74x Fewer Cells'}
                </span>
              </div>

              <div className="space-y-3 text-xs">
                <div className="rounded-lg border border-emerald-500/30 bg-slate-950 p-3">
                  <div className="font-semibold text-emerald-300">Fixed-G2 Witness-Assisted (k=16)</div>
                  <div className="mt-1 text-slate-300">
                    831,918 advice + 164,453 lookup = <span className="font-bold">996,371</span> cells
                  </div>
                  <div className="text-slate-400">SHPLONK: 28.92s prove · 12.86ms verify · 6,240B</div>
                </div>

                <div className="rounded-lg border border-indigo-500/30 bg-slate-950 p-3">
                  <div className="font-semibold text-indigo-300">Dynamic-G2 Witness-Assisted (k=17)</div>
                  <div className="mt-1 text-slate-300">
                    2,252,058 advice + 413,741 lookup = <span className="font-bold">2,665,799</span> cells
                  </div>
                  <div className="text-slate-400">SHPLONK: 86.11s prove · 11.39ms verify · 7,392B (1.91x faster)</div>
                </div>

                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                  <div className="font-semibold text-slate-400">Naive Non-Native PairingChip (k=17)</div>
                  <div className="mt-1 text-slate-400">
                    5,030,394 advice + 685,708 lookup = 5,716,102 cells
                  </div>
                  <div className="text-slate-500">SHPLONK: 164.05s prove · 20.74ms verify · 15,264B</div>
                </div>
              </div>
            </aside>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-5">
            <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-3">
              <h2 className="text-lg font-semibold text-white">
                Private Ethereum Balance Credential Claim
              </h2>
              <p className="text-sm text-slate-400">
                Prove off-chain that a hidden Ethereum address belongs to the anchored state root (
                <code className="font-mono text-xs text-indigo-300">{merkleRoot || 'loading...'}</code>
                ). Only an unlinkable nullifier reaches Midnight.
              </p>

              <div className="space-y-3">
                <label className="block text-xs font-medium text-slate-300">
                  Private Ethereum Credential Fixture (stays strictly off-chain)
                </label>
                <div className="grid gap-2">
                  {fixtures.map((f, idx) => (
                    <button
                      key={f.id}
                      onClick={() => {
                        setSelectedIdx(idx);
                        setSecretSalt(f.defaultSalt);
                      }}
                      className={`flex items-center justify-between rounded-lg border px-4 py-3 text-left text-xs transition ${
                        selectedIdx === idx
                          ? 'border-indigo-500 bg-indigo-500/10 text-white'
                          : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <div>
                        <div className="font-semibold">{f.label}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                          Private Address: {f.ethAddress}
                        </div>
                      </div>
                      <span className="rounded bg-slate-800 px-2 py-1 font-mono text-indigo-300">
                        {f.balanceEthDisplay}
                      </span>
                    </button>
                  ))}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Private Secret Salt (32-byte witness for unlinkable nullifier)
                  </label>
                  <input
                    type="text"
                    value={secretSalt}
                    onChange={(e) => setSecretSalt(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <button
                  onClick={handleSubmitClaim}
                  disabled={!selectedFixture || tab2Busy}
                  className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-40"
                >
                  Generate Private Merkle Proof &amp; Submit claimPrivateCredential
                </button>
              </div>

              {tab2Error && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
                  {tab2Error}
                </div>
              )}

              {claimResult && (
                <div className="space-y-2 rounded-lg border border-emerald-500/40 bg-emerald-950/30 p-4 text-xs">
                  <div className="font-semibold text-emerald-300">
                    Credential Claim Accepted ({claimResult.mode}) — Zero Ethereum Address Data Published On-Chain
                  </div>
                  <div className="font-mono text-slate-200 break-all">txHash: {claimResult.txHash}</div>
                  <div className="font-mono text-indigo-300 break-all">
                    unlinkableNullifier: {claimResult.nullifier}
                  </div>
                  <div className="text-slate-400">
                    Public verifiedClaimsCount incremented to{' '}
                    <span className="font-bold text-white">{claimResult.verifiedClaimsCount}</span>
                  </div>
                </div>
              )}
            </section>

            <aside className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">Public Verify Ledger Inspector</h3>
                <button
                  onClick={() => void refreshLedger()}
                  className="rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
                >
                  Refresh
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                    <div className="text-slate-400">Latest Anchored Block</div>
                    <div className="mt-1 font-mono text-base font-bold text-white">
                      {ledgerState?.latestBlockNumber ?? '0'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                    <div className="text-slate-400">Verified Claims</div>
                    <div className="mt-1 font-mono text-base font-bold text-emerald-300">
                      {ledgerState?.verifiedClaimsCount ?? '0'}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-slate-400">Check Nullifier Status (isNullifierSpent)</label>
                  <div className="mt-1 flex gap-2">
                    <input
                      type="text"
                      placeholder="0x... nullifier"
                      value={nullifierQuery}
                      onChange={(e) => setNullifierQuery(e.target.value)}
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-[11px] text-slate-200"
                    />
                    <span
                      className={`inline-flex items-center rounded px-2.5 font-semibold ${
                        nullifierIsSpent
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {nullifierIsSpent ? 'SPENT' : 'UNSPENT'}
                    </span>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                  <div className="mb-1.5 font-semibold text-slate-300">
                    Raw Public Ledger State (Zero Private Eth Addresses)
                  </div>
                  <pre className="max-h-56 overflow-auto font-mono text-[11px] text-slate-400">
                    {JSON.stringify(ledgerState, null, 2)}
                  </pre>
                </div>
              </div>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}

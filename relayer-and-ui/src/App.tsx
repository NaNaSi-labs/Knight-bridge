import { useEffect, useState } from 'react';
import type {
  CredentialFixtureItem,
  PublicLedgerSnapshot,
  VerificationOutcome,
} from './types';

function KnightEmblem() {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      className="h-9 w-9 shrink-0"
      aria-hidden="true"
    >
      <rect
        x="1"
        y="1"
        width="34"
        height="34"
        rx="8"
        fill="#0B1222"
        stroke="#D4AF37"
        strokeOpacity="0.45"
        strokeWidth="1.25"
      />
      <path
        d="M11 25V11H15.5V16.8L21.2 11H26L19.4 17.6L26.2 25H21.2L15.5 18.8V25H11Z"
        fill="#F8FAFC"
      />
      <circle cx="25.5" cy="10.5" r="2.2" fill="#10B981" />
    </svg>
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState<'consensus' | 'claim'>('consensus');
  const [laceStatus, setLaceStatus] = useState<string>('Connect Lace Wallet');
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

  const currentStep1 = !samplePayload ? 1 : !verifyOutcome ? 2 : !relayHeaderTx ? 3 : 4;

  return (
    <div className="min-h-screen bg-[#050811] text-slate-100">
      {/* Top Official Corporate Header */}
      <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#050811]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <a href="#overview" className="flex items-center gap-3">
            <KnightEmblem />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-white">KNIGHT BRIDGE</span>
                <span className="rounded border border-amber-400/30 bg-amber-400/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-amber-300">
                  Preprod L9
                </span>
              </div>
              <div className="text-[11px] font-medium tracking-wide text-slate-400">
                Institutional ZK Consensus &amp; Credential Infrastructure
              </div>
            </div>
          </a>

          <nav className="hidden items-center gap-7 text-xs font-medium tracking-wide text-slate-300 md:flex">
            <a href="#overview" className="transition hover:text-white">
              Overview
            </a>
            <a href="#console" className="transition hover:text-white">
              Bridge Terminal
            </a>
            <a href="#benchmarks" className="transition hover:text-white">
              Benchmarks
            </a>
            <a href="#architecture" className="transition hover:text-white">
              Architecture
            </a>
            <a href="#security" className="transition hover:text-white">
              Trust Boundary
            </a>
          </nav>

          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {ledgerState?.mode === 'preprod' ? 'Midnight Preprod' : 'Compact Simulator'}
            </span>
            <button
              onClick={connectLace}
              className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-4 py-1.5 text-xs font-semibold text-amber-200 transition hover:border-amber-300 hover:bg-amber-400/20"
            >
              {laceStatus}
            </button>
          </div>
        </div>
      </header>

      {/* Executive Hero Section */}
      <section
        id="overview"
        className="corporate-grid-bg relative overflow-hidden border-b border-slate-800/80"
      >
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 70% 55% at 50% 0%, rgba(212, 175, 55, 0.08), transparent 70%)',
          }}
        />
        <div className="relative mx-auto grid max-w-7xl gap-10 px-6 py-16 lg:grid-cols-12 lg:items-center lg:py-20">
          <div className="space-y-6 lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-slate-700/80 bg-[#0B1120] px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-300">
              Midnight Network Ledger 9 · Compact 0.37.0 · Halo2-ECC
            </div>

            <h1 className="text-4xl font-bold leading-[1.12] tracking-tight text-white sm:text-5xl">
              Verifiable Cross-Chain State Settlement Without Exposing Identity.
            </h1>

            <p className="max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
              Knight Bridge anchors Ethereum consensus roots onto the Midnight Network using a
              witness-assisted BN254 Halo2 pairing verifier, secp256k1 on-chain attestation
              guards, and unlinkable zero-knowledge credential claims settled via sponsored DUST
              execution.
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-2">
              <a
                href="#console"
                className="rounded-lg bg-amber-400 px-6 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-amber-400/15 transition hover:bg-amber-300"
              >
                Open Bridge Terminal
              </a>
              <a
                href="#benchmarks"
                className="rounded-lg border border-slate-700 bg-[#0B1120] px-6 py-3 text-sm font-semibold text-slate-200 transition hover:border-slate-500 hover:bg-slate-900"
              >
                Review Pairing Telemetry
              </a>
            </div>
          </div>

          {/* Executive Live Protocol Card */}
          <div className="rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-6 shadow-2xl lg:col-span-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">
                  Live Settlement Snapshot
                </div>
                <div className="mt-1 text-sm font-semibold text-white">
                  eth_bridge.compact (Ledger 9)
                </div>
              </div>
              <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-300">
                5.74x Cell Reduction
              </span>
            </div>

            <dl className="mt-5 grid grid-cols-2 gap-4 text-xs">
              <div className="rounded-xl border border-slate-800/90 bg-[#070B16] p-3.5">
                <dt className="text-slate-400">Anchored Block</dt>
                <dd className="mt-1.5 font-mono text-lg font-bold text-white">
                  {ledgerState?.latestBlockNumber ?? '0'}
                </dd>
              </div>
              <div className="rounded-xl border border-slate-800/90 bg-[#070B16] p-3.5">
                <dt className="text-slate-400">Verified Claims</dt>
                <dd className="mt-1.5 font-mono text-lg font-bold text-emerald-300">
                  {ledgerState?.verifiedClaimsCount ?? '0'}
                </dd>
              </div>
              <div className="col-span-2 rounded-xl border border-slate-800/90 bg-[#070B16] p-3.5">
                <dt className="text-slate-400">Active Contract Address</dt>
                <dd className="mt-1 break-all font-mono text-[11px] text-amber-200">
                  {ledgerState?.contractAddress || 'Initializing Compact simulator...'}
                </dd>
              </div>
              <div className="col-span-2 flex items-center justify-between rounded-xl border border-slate-800/90 bg-[#070B16] px-3.5 py-2.5">
                <span className="text-slate-400">Attestation Enforcement</span>
                <span className="font-mono text-[11px] font-semibold text-slate-200">
                  secp256k1EcdsaVerify + Keccak-256
                </span>
              </div>
            </dl>
          </div>
        </div>
      </section>

      {/* Executive KPI Strip */}
      <section className="border-b border-slate-800/80 bg-[#080D1A]">
        <div className="mx-auto grid max-w-7xl divide-y divide-slate-800/80 sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
          <div className="px-6 py-6">
            <div className="text-[11px] font-semibold uppercase tracking-widest text-amber-300">
              Witness-Assisted BN254
            </div>
            <div className="mt-1.5 text-2xl font-bold text-white">2,609,931 Cells</div>
            <p className="mt-1 text-xs text-slate-400">
              Full 4-pair Groth16 Halo2 circuit verified at k=17 with G2[r] subgroup enforcement.
            </p>
          </div>
          <div className="px-6 py-6">
            <div className="text-[11px] font-semibold uppercase tracking-widest text-amber-300">
              Sealed Attester Boundary
            </div>
            <div className="mt-1.5 text-2xl font-bold text-white">On-Chain ECDSA</div>
            <p className="mt-1 text-xs text-slate-400">
              Compact rejects any state root not cryptographically signed by proverAttesterPublicKey.
            </p>
          </div>
          <div className="px-6 py-6">
            <div className="text-[11px] font-semibold uppercase tracking-widest text-amber-300">
              Shielded Credentials
            </div>
            <div className="mt-1.5 text-2xl font-bold text-white">Zero Eth Exposure</div>
            <p className="mt-1 text-xs text-slate-400">
              Depth-4 persistentHash Merkle proofs expose only an unlinkable block-scoped nullifier.
            </p>
          </div>
          <div className="px-6 py-6">
            <div className="text-[11px] font-semibold uppercase tracking-widest text-amber-300">
              Sponsored Settlement
            </div>
            <div className="mt-1.5 text-2xl font-bold text-white">DUST Relayer Ready</div>
            <p className="mt-1 text-xs text-slate-400">
              Guest users submit Midnight transactions with fees sponsored from a relayer seed.
            </p>
          </div>
        </div>
      </section>

      {/* Main Interactive Protocol Terminal */}
      <main id="console" className="mx-auto max-w-7xl px-6 py-14">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">
              Interactive Settlement Terminal
            </div>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Execute Consensus Relay &amp; Shielded Claim Workflows
            </h2>
          </div>

          <div className="inline-flex rounded-xl border border-slate-800 bg-[#0B1120] p-1">
            <button
              onClick={() => setActiveTab('consensus')}
              className={`rounded-lg px-4 py-2 text-xs font-semibold tracking-wide transition sm:text-sm ${
                activeTab === 'consensus'
                  ? 'bg-amber-400 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              1. Relay Eth Consensus
            </button>
            <button
              onClick={() => setActiveTab('claim')}
              className={`rounded-lg px-4 py-2 text-xs font-semibold tracking-wide transition sm:text-sm ${
                activeTab === 'claim'
                  ? 'bg-amber-400 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              2. Private Credential Claim
            </button>
          </div>
        </div>

        {activeTab === 'consensus' ? (
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="space-y-6 rounded-2xl border border-slate-800 bg-[#0B1120] p-6 sm:p-8 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-5">
                <div>
                  <h3 className="text-lg font-semibold text-white">
                    Stage I — Ethereum Beacon Header Verification &amp; Midnight Anchoring
                  </h3>
                  <p className="mt-1 text-sm text-slate-400">
                    Load an Ethereum header Groth16 proof, run live witness-assisted Halo2 pairing
                    verification, and anchor the signed state root via DUST-sponsored execution.
                  </p>
                </div>
                <span className="rounded-full border border-slate-700 bg-[#070B16] px-3 py-1 font-mono text-xs text-slate-300">
                  Step {Math.min(currentStep1, 3)} / 3
                </span>
              </div>

              {/* 3-Step Action Pipeline */}
              <div className="grid gap-3 sm:grid-cols-3">
                <button
                  onClick={handleLoadSample}
                  disabled={tab1Busy}
                  className="flex flex-col items-start rounded-xl border border-slate-700 bg-[#070B16] p-4 text-left transition hover:border-amber-400/60 disabled:opacity-50"
                >
                  <span className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
                    Step 01
                  </span>
                  <span className="mt-1 text-sm font-semibold text-white">
                    Load Sample Ethereum Header Proof
                  </span>
                </button>

                <button
                  onClick={handleVerifyPairing}
                  disabled={!samplePayload || tab1Busy}
                  className="flex flex-col items-start rounded-xl border border-indigo-500/40 bg-indigo-950/30 p-4 text-left transition hover:border-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span className="text-[10px] font-bold uppercase tracking-widest text-indigo-300">
                    Step 02
                  </span>
                  <span className="mt-1 text-sm font-semibold text-white">
                    Run prover-service Verification
                  </span>
                </button>

                <button
                  onClick={handleRelayHeader}
                  disabled={!verifyOutcome || tab1Busy}
                  className="flex flex-col items-start rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-4 text-left transition hover:border-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-300">
                    Step 03
                  </span>
                  <span className="mt-1 text-sm font-semibold text-white">
                    Relay updateEthHeader to Midnight
                  </span>
                </button>
              </div>

              {tab1Busy && (
                <div className="rounded-xl border border-amber-400/30 bg-amber-400/5 px-4 py-3 text-xs font-medium text-amber-200">
                  Executing cryptographic pipeline — running 4-pair Halo2 MockProver &amp; signing
                  secp256k1 attestation...
                </div>
              )}

              {tab1Error && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-300">
                  {tab1Error}
                </div>
              )}

              {samplePayload && (
                <div className="rounded-xl border border-slate-800 bg-[#070B16] p-4">
                  <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
                    <span className="font-semibold uppercase tracking-wider text-slate-300">
                      Loaded Header Proof Fixture
                    </span>
                    <span className="font-mono text-amber-300">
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
                <div className="space-y-2.5 rounded-xl border border-indigo-500/30 bg-indigo-950/25 p-5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-indigo-200">
                      Halo2 Groth16 Pairing Verified + Secp256k1 Attestation Signed (
                      {verifyOutcome.verificationTimeMs.toFixed(2)} ms)
                    </span>
                    {verifyOutcome.circuitMeasurement && (
                      <span className="rounded bg-emerald-500/15 px-2.5 py-0.5 font-mono text-emerald-300">
                        Live Halo2 Circuit ({verifyOutcome.circuitMeasurement.mode}, k=
                        {verifyOutcome.circuitMeasurement.degreeK}):{' '}
                        {verifyOutcome.circuitMeasurement.totalCells.toLocaleString()} total cells
                      </span>
                    )}
                  </div>
                  <div className="break-all font-mono text-slate-300">
                    attestationDigest: {verifyOutcome.attestationCommitment}
                  </div>
                  <div className="break-all font-mono text-slate-400">
                    sig.r: {verifyOutcome.attesterSignature.r}
                  </div>
                  <div className="break-all font-mono text-slate-400">
                    vkHash: {verifyOutcome.vkHash}
                  </div>
                </div>
              )}

              {relayHeaderTx && (
                <div className="space-y-1.5 rounded-xl border border-emerald-500/40 bg-emerald-950/25 p-5 text-xs">
                  <div className="font-semibold text-emerald-300">
                    Anchored on Midnight ({relayHeaderTx.mode}) — DUST Paid by Sponsor Relayer
                  </div>
                  <div className="break-all font-mono text-slate-100">
                    txHash: {relayHeaderTx.txHash}
                  </div>
                  <div className="font-mono text-slate-400">
                    blockNumber: {relayHeaderTx.blockNumber}
                  </div>
                </div>
              )}
            </section>

            {/* Right Telemetry Panel */}
            <aside className="space-y-4 rounded-2xl border border-slate-800 bg-[#0B1120] p-6 lg:col-span-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">
                    Circuit Telemetry
                  </div>
                  <h3 className="mt-0.5 text-sm font-semibold text-white">
                    Halo2 Cell &amp; Speedup Badge
                  </h3>
                </div>
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-300">
                  {verifyOutcome
                    ? `${verifyOutcome.metrics.fixedVsNaiveCellReduction.toFixed(2)}x Fewer Cells`
                    : '5.74x Fewer Cells'}
                </span>
              </div>

              <div className="space-y-3 text-xs">
                <div className="rounded-xl border border-emerald-500/30 bg-[#070B16] p-4">
                  <div className="font-semibold text-emerald-300">
                    Fixed-G2 Witness-Assisted (k=16)
                  </div>
                  <div className="mt-1 text-slate-300">
                    831,918 advice + 164,453 lookup = <span className="font-bold">996,371</span>{' '}
                    cells
                  </div>
                  <div className="mt-1 text-slate-400">
                    SHPLONK: 28.92s prove · 12.86ms verify · 6,240B
                  </div>
                </div>

                <div className="rounded-xl border border-indigo-500/30 bg-[#070B16] p-4">
                  <div className="font-semibold text-indigo-300">
                    Dynamic-G2 Witness-Assisted (k=17)
                  </div>
                  <div className="mt-1 text-slate-300">
                    2,252,058 advice + 413,741 lookup ={' '}
                    <span className="font-bold">2,665,799</span> cells
                  </div>
                  <div className="mt-1 text-slate-400">
                    SHPLONK: 86.11s prove · 11.39ms verify · 7,392B (1.91x faster)
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#070B16] p-4">
                  <div className="font-semibold text-slate-300">
                    Naive Non-Native PairingChip (k=17)
                  </div>
                  <div className="mt-1 text-slate-400">
                    5,030,394 advice + 685,708 lookup = 5,716,102 cells
                  </div>
                  <div className="mt-1 text-slate-500">
                    SHPLONK: 164.05s prove · 20.74ms verify · 15,264B
                  </div>
                </div>
              </div>
            </aside>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="space-y-6 rounded-2xl border border-slate-800 bg-[#0B1120] p-6 sm:p-8 lg:col-span-7">
              <div className="border-b border-slate-800 pb-5">
                <h3 className="text-lg font-semibold text-white">
                  Stage II — Private Ethereum Balance Credential Claim
                </h3>
                <p className="mt-1 text-sm text-slate-400">
                  Prove off-chain that a hidden Ethereum address belongs to the anchored state root (
                  <code className="font-mono text-xs text-amber-300">
                    {merkleRoot || 'loading...'}
                  </code>
                  ). Only an unlinkable nullifier reaches Midnight.
                </p>
              </div>

              <div className="space-y-3">
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Private Ethereum Credential Fixture (stays strictly off-chain)
                </label>
                <div className="grid gap-2.5">
                  {fixtures.map((f, idx) => (
                    <button
                      key={f.id}
                      onClick={() => {
                        setSelectedIdx(idx);
                        setSecretSalt(f.defaultSalt);
                      }}
                      className={`flex items-center justify-between rounded-xl border px-4 py-3.5 text-left text-xs transition ${
                        selectedIdx === idx
                          ? 'border-amber-400 bg-amber-400/10 text-white'
                          : 'border-slate-800 bg-[#070B16] text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <div>
                        <div className="font-semibold text-white">{f.label}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                          Private Address: {f.ethAddress}
                        </div>
                      </div>
                      <span className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-amber-200">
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
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-[#070B16] px-3.5 py-2.5 font-mono text-xs text-slate-200 focus:border-amber-400 focus:outline-none"
                  />
                </div>

                <button
                  onClick={handleSubmitClaim}
                  disabled={!selectedFixture || tab2Busy}
                  className="w-full rounded-xl bg-amber-400 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-amber-300 disabled:opacity-40 sm:w-auto"
                >
                  Generate Private Merkle Proof &amp; Submit claimPrivateCredential
                </button>
              </div>

              {tab2Error && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-300">
                  {tab2Error}
                </div>
              )}

              {claimResult && (
                <div className="space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-950/25 p-5 text-xs">
                  <div className="font-semibold text-emerald-300">
                    Credential Claim Accepted ({claimResult.mode}) — Zero Ethereum Address Data
                    Published On-Chain
                  </div>
                  <div className="break-all font-mono text-slate-100">
                    txHash: {claimResult.txHash}
                  </div>
                  <div className="break-all font-mono text-amber-200">
                    unlinkableNullifier: {claimResult.nullifier}
                  </div>
                  <div className="text-slate-300">
                    Public verifiedClaimsCount incremented to{' '}
                    <span className="font-bold text-white">{claimResult.verifiedClaimsCount}</span>
                  </div>
                </div>
              )}
            </section>

            {/* Right Public Verify Inspector */}
            <aside className="space-y-4 rounded-2xl border border-slate-800 bg-[#0B1120] p-6 lg:col-span-5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">
                    On-Chain Audit View
                  </div>
                  <h3 className="mt-0.5 text-sm font-semibold text-white">
                    Public Verify Ledger Inspector
                  </h3>
                </div>
                <button
                  onClick={() => void refreshLedger()}
                  className="rounded-lg border border-slate-700 bg-[#070B16] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500"
                >
                  Refresh
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-slate-800 bg-[#070B16] p-3.5">
                    <div className="text-slate-400">Latest Anchored Block</div>
                    <div className="mt-1 font-mono text-lg font-bold text-white">
                      {ledgerState?.latestBlockNumber ?? '0'}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-[#070B16] p-3.5">
                    <div className="text-slate-400">Verified Claims</div>
                    <div className="mt-1 font-mono text-lg font-bold text-emerald-300">
                      {ledgerState?.verifiedClaimsCount ?? '0'}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-slate-400">
                    Check Nullifier Status (isNullifierSpent)
                  </label>
                  <div className="mt-1.5 flex gap-2">
                    <input
                      type="text"
                      placeholder="0x... nullifier"
                      value={nullifierQuery}
                      onChange={(e) => setNullifierQuery(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-[#070B16] px-3 py-2 font-mono text-[11px] text-slate-200 focus:border-amber-400 focus:outline-none"
                    />
                    <span
                      className={`inline-flex items-center rounded-lg px-3 font-semibold ${
                        nullifierIsSpent
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {nullifierIsSpent ? 'SPENT' : 'UNSPENT'}
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#070B16] p-4">
                  <div className="mb-2 font-semibold text-slate-300">
                    Raw Public Ledger State (Zero Private Eth Addresses)
                  </div>
                  <pre className="max-h-64 overflow-auto font-mono text-[11px] text-slate-400">
                    {JSON.stringify(ledgerState, null, 2)}
                  </pre>
                </div>
              </div>
            </aside>
          </div>
        )}
      </main>

      {/* Benchmarks Section */}
      <section id="benchmarks" className="border-t border-slate-800/80 bg-[#080D1A] py-14">
        <div className="mx-auto max-w-7xl px-6">
          <div className="mb-8 max-w-2xl">
            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">
              Cryptographic Performance Matrix
            </div>
            <h2 className="mt-1 text-2xl font-bold text-white sm:text-3xl">
              Witness-Assisted BN254 Pairing vs. Naive Non-Native Verification
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Measured across 88x3 CRT limbs with lookup_bits = 14 on halo2-ecc. Replacing
              in-circuit final exponentiation with polynomial division checks mod M(z) reduces
              constraint cells up to 5.74x.
            </p>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#0B1120]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-[#070B16] text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-5 py-4">Verification Architecture</th>
                  <th className="px-5 py-4">Domain (k)</th>
                  <th className="px-5 py-4">Advice Cells</th>
                  <th className="px-5 py-4">Lookup Cells</th>
                  <th className="px-5 py-4">Total Cells</th>
                  <th className="px-5 py-4">Prover Efficiency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-slate-200">
                <tr>
                  <td className="px-5 py-4 font-semibold text-emerald-300">
                    Witness-Assisted Fixed-G2 (2-Pair)
                  </td>
                  <td className="px-5 py-4 font-mono">k = 16</td>
                  <td className="px-5 py-4 font-mono">831,918</td>
                  <td className="px-5 py-4 font-mono">164,453</td>
                  <td className="px-5 py-4 font-mono font-bold">996,371</td>
                  <td className="px-5 py-4">5.74x cell reduction · 28.92s SHPLONK</td>
                </tr>
                <tr>
                  <td className="px-5 py-4 font-semibold text-amber-200">
                    Hybrid 4-Pair Groth16 (Live in prover-service)
                  </td>
                  <td className="px-5 py-4 font-mono">k = 17</td>
                  <td className="px-5 py-4 font-mono">2,192,773</td>
                  <td className="px-5 py-4 font-mono">417,158</td>
                  <td className="px-5 py-4 font-mono font-bold">2,609,931</td>
                  <td className="px-5 py-4">Verifies 1 dynamic pi_b + 3 fixed VK pairs</td>
                </tr>
                <tr>
                  <td className="px-5 py-4 font-semibold text-indigo-300">
                    Witness-Assisted Dynamic-G2 (2-Pair)
                  </td>
                  <td className="px-5 py-4 font-mono">k = 17</td>
                  <td className="px-5 py-4 font-mono">2,252,058</td>
                  <td className="px-5 py-4 font-mono">413,741</td>
                  <td className="px-5 py-4 font-mono font-bold">2,665,799</td>
                  <td className="px-5 py-4">2.14x cell reduction · 86.11s SHPLONK</td>
                </tr>
                <tr className="text-slate-400">
                  <td className="px-5 py-4 font-medium">
                    Naive Standard Non-Native PairingChip (Baseline)
                  </td>
                  <td className="px-5 py-4 font-mono">k = 17</td>
                  <td className="px-5 py-4 font-mono">5,030,394</td>
                  <td className="px-5 py-4 font-mono">685,708</td>
                  <td className="px-5 py-4 font-mono">5,716,102</td>
                  <td className="px-5 py-4">1.00x baseline · 164.05s SHPLONK</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Architecture & Security Trust Boundary */}
      <section id="architecture" className="border-t border-slate-800/80 py-14">
        <div className="mx-auto max-w-7xl px-6">
          <div className="mb-8">
            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">
              End-to-End Protocol Pipeline
            </div>
            <h2 className="mt-1 text-2xl font-bold text-white sm:text-3xl">
              Three-Stage Verification &amp; Privacy Architecture
            </h2>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            <div className="rounded-2xl border border-slate-800 bg-[#0B1120] p-6">
              <div className="font-mono text-xs font-bold text-amber-300">
                01 / OFF-CHAIN PROVER SERVICE
              </div>
              <h3 className="mt-2 text-lg font-semibold text-white">
                Halo2 BN254 Pairing Engine
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                Validates Ethereum header Groth16 proofs across all 4 pairings inside our modified
                halo2-ecc chip, enforces G2[r] subgroup membership, and signs the Keccak-256 header
                commitment with a dedicated secp256k1 attester key.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#0B1120] p-6">
              <div className="font-mono text-xs font-bold text-amber-300">
                02 / MIDNIGHT COMPACT CIRCUIT
              </div>
              <h3 className="mt-2 text-lg font-semibold text-white">
                Sealed Attester Enforcement
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                Deployment seals proverAttesterPublicKey on-chain. Every updateEthHeader call
                verifies secp256k1EcdsaVerify over keccak256(HeaderAttestationMessage) before
                accepting a state root and enforces strictly increasing blocks.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#0B1120] p-6">
              <div className="font-mono text-xs font-bold text-amber-300">
                03 / SHIELDED CLAIM &amp; RELAYER
              </div>
              <h3 className="mt-2 text-lg font-semibold text-white">
                Unlinkable Claims &amp; DUST Sponsor
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                Users prove membership in the anchored Merkle root in private witness state, emit a
                one-time persistentHash nullifier to stop replay attacks, and settle via the DUST
                sponsor relayer without holding NIGHT/DUST beforehand.
              </p>
            </div>
          </div>

          <div
            id="security"
            className="mt-8 rounded-2xl border border-amber-400/25 bg-[#0B1120] p-6 sm:p-8"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-semibold text-amber-200">
                Honest Limits &amp; Cryptographic Trust Boundary Disclosure
              </h3>
              <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-0.5 text-[11px] font-semibold text-amber-200">
                Q1 2027 Native Recursion Roadmap
              </span>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              In the current Ledger 9 release,{' '}
              <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-amber-200">
                eth_bridge.compact
              </code>{' '}
              verifies a cryptographic secp256k1 ECDSA attestation signed by the Halo2{' '}
              <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-amber-200">
                prover-service
              </code>{' '}
              rather than verifying an outer BN254 Halo2 SHPLONK proof natively inside Compact.
              This prevents arbitrary relayers from forging Ethereum state roots while native
              in-circuit recursive Halo2 proof verification inside Compact is targeted for Q1 2027.
            </p>
          </div>
        </div>
      </section>

      {/* Official Corporate Footer */}
      <footer className="border-t border-slate-800/80 bg-[#04060D] py-10">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-6 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <KnightEmblem />
            <div>
              <div className="text-sm font-bold tracking-wide text-white">KNIGHT BRIDGE</div>
              <div className="text-xs text-slate-400">
                Witness-Assisted Halo2 BN254 Pairing Bridge for Midnight Network (Ledger 9)
              </div>
            </div>
          </div>
          <div className="text-xs text-slate-500">
            Halo2-ECC · Compact 0.37.0 · secp256k1EcdsaVerify · Express DUST Sponsor Relayer
          </div>
        </div>
      </footer>
    </div>
  );
}

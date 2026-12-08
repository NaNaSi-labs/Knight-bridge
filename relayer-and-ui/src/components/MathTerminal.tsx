import { useEffect, useState } from 'react';
import type {
  CredentialFixtureItem,
  PublicLedgerSnapshot,
  VerificationOutcome,
} from '../types';
import { KnightEmblem } from './KnightEmblem';
import { fetchJsonSafe } from '../lib/api';

interface MathTerminalProps {
  ledgerState: PublicLedgerSnapshot | null;
  fixtures: CredentialFixtureItem[];
  merkleRoot: string;
  backendOffline?: boolean;
  laceStatus: string;
  onConnectLace: () => void;
  onRefreshLedger: () => Promise<void>;
  onNavigateHome: () => void;
}

export function MathTerminal({
  ledgerState,
  fixtures,
  merkleRoot,
  backendOffline = false,
  laceStatus,
  onConnectLace,
  onRefreshLedger,
  onNavigateHome,
}: MathTerminalProps) {
  const [activeTab, setActiveTab] = useState<'consensus' | 'claim'>('consensus');
  const [morphToK, setMorphToK] = useState<boolean>(false);

  useEffect(() => {
    const id = window.setInterval(() => {
      setMorphToK((prev) => !prev);
    }, 7000);
    return () => window.clearInterval(id);
  }, []);

  // Tab 1 state
  const [samplePayload, setSamplePayload] = useState<Record<string, unknown> | null>(null);
  const [payloadSourceLabel, setPayloadSourceLabel] = useState<string>('');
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
  const [selectedIdx, setSelectedIdx] = useState<number>(1);
  const [secretSalt, setSecretSalt] = useState<string>(
    fixtures[1]?.defaultSalt ??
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

  const handleFetchLiveHeaderProof = async () => {
    setTab1Error(null);
    setTab1Busy(true);
    setVerifyOutcome(null);
    setRelayHeaderTx(null);
    try {
      let liveBlock: {
        blockNumber: number;
        stateRoot: string;
        syncCommitteeSlot?: number;
        bls12381SyncCommitteeRoot?: string;
        source: string;
      } | null = null;

      // 1. Try relayer backend live Ethereum RPC fetch
      const relayerLive = await fetchJsonSafe<{
        blockNumber: number;
        stateRoot: string;
        syncCommitteeSlot?: number;
        bls12381SyncCommitteeRoot?: string;
        source: string;
      }>('/api/live-eth-header');
      if (relayerLive.ok && relayerLive.data) {
        liveBlock = relayerLive.data;
      }

      // 2. Fallback: try direct browser JSON-RPC against publicnode (works on GitHub Pages too)
      if (!liveBlock) {
        const rpcRes = await fetchJsonSafe<{
          result?: { number: string; stateRoot: string };
        }>('https://ethereum-rpc.publicnode.com', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(4500),
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'eth_getBlockByNumber',
            params: ['finalized', false],
          }),
        });
        if (rpcRes.ok && rpcRes.data?.result?.number && rpcRes.data.result.stateRoot) {
          liveBlock = {
            blockNumber: Number(BigInt(rpcRes.data.result.number)),
            stateRoot: rpcRes.data.result.stateRoot,
            source: 'live-ethereum-browser-rpc',
          };
        }
      }

      if (!liveBlock) {
        throw new Error(
          'Live Ethereum RPC unreachable in current network/sandbox. Click "Generate Fresh Credential Snapshot Proof" for a dynamic non-constant proof.'
        );
      }

      // Guard against duplicate block if already anchored on Midnight
      const latestAnchored = Number(ledgerState?.latestBlockNumber ?? '0');
      if (liveBlock.blockNumber <= latestAnchored) {
        throw new Error(
          `Live finalized block #${liveBlock.blockNumber} is already anchored (<= #${latestAnchored}). Wait ~12s for next finalized Ethereum block or generate a fresh Credential Snapshot.`
        );
      }

      const proofRes = await fetchJsonSafe<Record<string, unknown>>('/api/generate-header-proof', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blockNumber: liveBlock.blockNumber,
          stateRoot: liveBlock.stateRoot,
          syncCommitteeSlot: liveBlock.syncCommitteeSlot,
          bls12381SyncCommitteeRoot: liveBlock.bls12381SyncCommitteeRoot,
        }),
      });
      if (!proofRes.ok || !proofRes.data) {
        if (proofRes.isHtmlFallback || proofRes.status === 0) {
          // On static GitHub Pages we still show the live Ethereum mainnet block fetched in-browser
          setSamplePayload({
            blockNumber: liveBlock.blockNumber,
            stateRoot: liveBlock.stateRoot,
            publicInputs: ['prover-service (:3001) offline — run scripts/dev.mjs locally'],
          });
          setPayloadSourceLabel(`Live Ethereum Finalized Header (${liveBlock.source} · Prover Offline)`);
          throw new Error(
            `Fetched live Ethereum finalized block #${liveBlock.blockNumber} (${liveBlock.source}), but Rust prover-service (:3001) is not running on static GitHub Pages. Run \`node scripts/dev.mjs\` locally to synthesize and verify the Halo2 BN254 Groth16 proof.`
          );
        }
        throw new Error(proofRes.error ?? 'Failed to synthesize Groth16 proof');
      }

      setSamplePayload(proofRes.data);
      setPayloadSourceLabel(`Live Ethereum Finalized Header (${liveBlock.source})`);
    } catch (e: unknown) {
      setTab1Error(e instanceof Error ? e.message : String(e));
    } finally {
      setTab1Busy(false);
    }
  };

  const handleLoadDynamicSnapshot = async () => {
    setTab1Error(null);
    setTab1Busy(true);
    setVerifyOutcome(null);
    setRelayHeaderTx(null);
    try {
      const latestAnchored = Number(ledgerState?.latestBlockNumber ?? '0');
      const nextBlock = Math.max(21_345_678, latestAnchored + 1);
      const targetRoot =
        merkleRoot || '0x198a99904b8b85cc99edffc680a7f70fda81729ea136cceecd24297f0c5874e2';

      const proofRes = await fetchJsonSafe<Record<string, unknown>>('/api/generate-header-proof', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blockNumber: nextBlock,
          stateRoot: targetRoot,
        }),
      });
      if (!proofRes.ok || !proofRes.data) {
        if (proofRes.isHtmlFallback || proofRes.status === 0) {
          throw new Error(
            'Rust prover-service (:3001) is not connected on static GitHub Pages. Run `node scripts/dev.mjs` locally (`http://localhost:5173/terminal`) to generate and verify live Halo2 BN254 proofs.'
          );
        }
        // Fallback to static sample if prover endpoint returned an application error
        const benchRes = await fetchJsonSafe<{ samplePayload: Record<string, unknown> }>(
          '/api/benchmarks'
        );
        if (!benchRes.ok || !benchRes.data?.samplePayload) {
          throw new Error(proofRes.error ?? benchRes.error ?? 'prover-service unavailable');
        }
        setSamplePayload(benchRes.data.samplePayload);
        setPayloadSourceLabel('Static sample.json fallback');
        return;
      }
      setSamplePayload(proofRes.data);
      setPayloadSourceLabel(`Fresh Randomized Groth16 Proof (Tab-2 Merkle Root · Block #${nextBlock})`);
    } catch (e: unknown) {
      setTab1Error(e instanceof Error ? e.message : String(e));
    } finally {
      setTab1Busy(false);
    }
  };

  const handleVerifyPairing = async () => {
    if (!samplePayload || !('proof' in samplePayload)) return;
    setTab1Error(null);
    setTab1Busy(true);
    try {
      const res = await fetchJsonSafe<VerificationOutcome>('/api/verify-pairing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(samplePayload),
      });
      if (!res.ok || !res.data) throw new Error(res.error ?? 'Verification failed');
      setVerifyOutcome(res.data);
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
      const res = await fetchJsonSafe<{
        txHash: string;
        blockNumber: string;
        stateRoot: string;
        attestationDigest: string;
        mode: string;
      }>('/api/relay/header', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blockNumber: verifyOutcome.blockNumber,
          stateRoot: verifyOutcome.stateRoot,
          attestationDigest: verifyOutcome.attestationCommitment,
          attesterSignature: verifyOutcome.attesterSignature,
        }),
      });
      if (!res.ok || !res.data) throw new Error(res.error ?? 'Header relay failed');
      setRelayHeaderTx(res.data);
      await onRefreshLedger();
    } catch (e: unknown) {
      setTab1Error(e instanceof Error ? e.message : String(e));
    } finally {
      setTab1Busy(false);
    }
  };

  const matchingCredentialBlock =
    ledgerState?.anchoredHeaders?.find(
      (h) => merkleRoot && h.stateRoot.toLowerCase() === merkleRoot.toLowerCase()
    )?.blockNumber ?? null;

  const handleSubmitClaim = async () => {
    const fixture = fixtures[selectedIdx];
    if (!fixture) return;
    setTab2Error(null);
    setTab2Busy(true);
    try {
      const targetBlock =
        matchingCredentialBlock ??
        (ledgerState?.latestBlockNumber && ledgerState.latestBlockNumber !== '0'
          ? ledgerState.latestBlockNumber
          : '21345678');
      const res = await fetchJsonSafe<{
        txHash: string;
        nullifier: string;
        blockNumber: string;
        verifiedClaimsCount: string;
        mode: string;
      }>('/api/relay/claim', {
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
      if (!res.ok || !res.data) throw new Error(res.error ?? 'Claim failed');
      setClaimResult(res.data);
      setNullifierQuery(res.data.nullifier);
      await onRefreshLedger();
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
      {/* Technical Console Top Bar */}
      <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#050811]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-4">
            <button
              onClick={onNavigateHome}
              className="rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-amber-400/50 hover:text-amber-200"
            >
              &lt;- Corporate Overview
            </button>
            <div className="flex items-center gap-2.5">
              <KnightEmblem className="h-8 w-8" />
              <div>
                <div className="text-sm font-bold tracking-tight text-white">
                  KNIGHT BRIDGE · ZK MATH &amp; PROVER TERMINAL
                </div>
                <div className="text-[11px] text-slate-400">
                  Halo2-ECC BN254 Pairing Verifier · Compact secp256k1 Attestation · Ledger 9
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {ledgerState?.mode === 'preprod' ? 'Midnight Preprod' : 'Compact Simulator'}
            </span>
            <button
              onClick={onConnectLace}
              className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-3.5 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-400/20"
            >
              {laceStatus}
            </button>
          </div>
        </div>
      </header>

      {/* Main Math & Circuit Console */}
      <main className="mx-auto max-w-7xl px-6 py-10">
        {/* Opening Mathematical Equation & Techniques Section (Math Console Only) */}
        <section className="mb-12 rounded-2xl border border-amber-400/25 bg-[#080D1A] p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-5">
            <div>
              <div className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-300">
                Mathematical Architecture · Groth16 on BN254 via Halo2
              </div>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">
                Official Pairing Equation &amp; Witness-Assisted Optimization
              </h1>
            </div>
            <button
              type="button"
              onClick={() => setMorphToK((v) => !v)}
              className="inline-flex items-center gap-2 rounded-full border border-amber-400/35 bg-amber-400/10 px-3.5 py-1.5 font-mono text-[11px] font-semibold text-amber-200 transition hover:bg-amber-400/20"
            >
              <span
                className={`h-2 w-2 rounded-full transition-colors duration-500 ${
                  morphToK ? 'bg-amber-400' : 'bg-indigo-400'
                }`}
              />
              {morphToK ? 'Mode: Precomputed Constant K' : 'Mode: Full Pairing e(−α, β)'} · 7s cycle
            </button>
          </div>

          {/* Interactive Official Groth16 Pairing Equation with 7s e(-alpha, beta) <-> Giant K Morph */}
          <div className="mt-6 rounded-2xl border border-slate-800 bg-[#04060D] px-5 py-8 text-center">
            <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
              BN254 Multi-Pairing Groth16 Verification Check (Fused Into One Shared Final Exp)
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-4 font-serif text-xl text-white sm:text-2xl lg:text-3xl">
              <span className="rounded-lg border border-indigo-500/30 bg-indigo-950/30 px-3 py-1.5">
                <span className="italic text-indigo-300">e</span>(π
                <sub className="text-sm text-slate-300">A</sub>, π
                <sub className="text-sm text-slate-300">B</sub>)
              </span>

              <span className="text-slate-500">·</span>

              {/* Morphing Term: e(-alpha, beta) <-> Giant K every 7 seconds */}
              <span
                className={`relative inline-flex min-w-[168px] items-center justify-center rounded-xl border px-4 py-1.5 transition-all duration-700 ${
                  morphToK
                    ? 'scale-110 border-amber-400/70 bg-amber-400/15 shadow-lg shadow-amber-400/20'
                    : 'scale-100 border-slate-700 bg-slate-900/70'
                }`}
                title="VK constant pairing e(-α, β) precomputed offline as K"
              >
                {morphToK ? (
                  <span className="flex items-baseline gap-2">
                    <span className="font-serif text-4xl font-bold tracking-tight text-amber-300 sm:text-5xl">
                      K
                    </span>
                    <span className="font-mono text-[10px] uppercase tracking-widest text-amber-200/80">
                      const
                    </span>
                  </span>
                ) : (
                  <span>
                    <span className="italic text-amber-300">e</span>(−α, β)
                  </span>
                )}
              </span>

              <span className="text-slate-500">·</span>

              <span className="rounded-lg border border-emerald-500/30 bg-emerald-950/25 px-3 py-1.5">
                <span className="italic text-emerald-300">e</span>(−vk
                <sub className="text-sm text-slate-300">x</sub>, γ)
              </span>

              <span className="text-slate-500">·</span>

              <span className="rounded-lg border border-emerald-500/30 bg-emerald-950/25 px-3 py-1.5">
                <span className="italic text-emerald-300">e</span>(−π
                <sub className="text-sm text-slate-300">C</sub>, δ)
              </span>

              <span className="px-1 text-slate-300">=</span>

              <span className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-1.5 font-mono text-emerald-300">
                1 ∈ G<sub className="text-sm">T</sub>
              </span>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-slate-400">
              <span>
                <span className="font-mono text-indigo-300">e(π_A, π_B)</span>: 1 dynamic G₂ pair
                (with G₂[r] subgroup check)
              </span>
              <span>
                <span className="font-mono text-amber-300">e(−α, β) ↔ K</span>: pure VK constant
                precomputed offline in F_p¹²
              </span>
              <span>
                <span className="font-mono text-emerald-300">e(−vk_x, γ), e(−π_C, δ)</span>:
                precomputed fixed-G₂ lines (0 G₂ ops)
              </span>
            </div>
          </div>

          {/* Four Engineering Techniques Cards */}
          <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5">
              <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                Technique 01 · 1 Final Exp
              </div>
              <div className="mt-1.5 text-sm font-semibold text-white">
                Avoid 4 Separate Final Exps
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                All Miller loops share one accumulator <span className="font-mono">c⁻¹</span> and
                verify a single witness equation{' '}
                <span className="font-mono text-slate-200">f · w = c^λ_s</span> via one Frobenius
                tail instead of 4× in-circuit final exponentiations.
              </p>
            </div>

            <div className="rounded-xl border border-amber-400/25 bg-[#0B1120] p-5">
              <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-amber-300">
                Technique 02 · Precompute K
              </div>
              <div className="mt-1.5 text-sm font-semibold text-white">
                Eliminate e(−α, β) Miller Loop
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                Precomputing <span className="font-mono">K = f(−α, β)</span> and fusing all 5
                step factors cut{' '}
                <span className="font-mono text-amber-200">473,214</span> cells (
                <span className="font-mono">2.61M -&gt; 2.14M</span>,{' '}
                <span className="font-mono">4.08x</span> fewer than regular 4-pair PairingChip).
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5">
              <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-indigo-300">
                Technique 03 · Poly mod M(z)
              </div>
              <div className="mt-1.5 text-sm font-semibold text-white">
                Schwartz-Zippel in F_p
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                Represents F_p¹² via{' '}
                <span className="font-mono text-slate-200">M(X) = X¹² − 18X⁶ + 82</span> and checks
                step quotients <span className="font-mono">Q(z)·M(z)</span> at one bound SecondPhase
                challenge <span className="font-mono">z</span>.
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5">
              <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-300">
                Technique 04 · Fixed &amp; Safe G₂
              </div>
              <div className="mt-1.5 text-sm font-semibold text-white">
                0 Fixed-G₂ Ops + G₂[r] Guard
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                VK points γ, δ use precomputed lines while dynamic π_B passes the Lean-verified
                63-bit endomorphism subgroup check in Phase 0.
              </p>
            </div>
          </div>
        </section>

        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">
              Cryptographic Verification Console
            </div>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Live Halo2 Pairing Prover, Relay &amp; Compact Ledger Inspector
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

        {backendOffline && (
          <div className="mb-6 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-xs text-amber-200">
            <span className="font-semibold">Static Frontend Preview (GitHub Pages):</span>{' '}
            Mathematical walkthrough, 7s <span className="font-mono">e(−α, β) ↦ K</span> toggle,
            and direct Ethereum JSON-RPC block lookup run in-browser. Full Halo2 proving (
            <span className="font-mono">:3001</span>) and Midnight DUST relay (
            <span className="font-mono">:3002</span>) require running{' '}
            <span className="font-mono">node scripts/dev.mjs</span> locally.
          </div>
        )}

        {activeTab === 'consensus' ? (
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="space-y-6 rounded-2xl border border-slate-800 bg-[#0B1120] p-6 sm:p-8 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-5">
                <div>
                  <h2 className="text-lg font-semibold text-white">
                    Ethereum Beacon Header + BN254 4-Pair Groth16 Pipeline
                  </h2>
                  <p className="mt-1 text-sm text-slate-400">
                    Load a BN254 Groth16 proof, execute witness-assisted Halo2 verification mod M(z),
                    sign the Keccak-256 commitment, and anchor onto Midnight.
                  </p>
                </div>
                <span className="rounded-full border border-slate-700 bg-[#070B16] px-3 py-1 font-mono text-xs text-slate-300">
                  Step {Math.min(currentStep1, 3)} / 3
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="flex flex-col gap-2 rounded-xl border border-slate-700 bg-[#070B16] p-3.5">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
                    Step 01 · Fresh Header Proof
                  </span>
                  <button
                    onClick={handleFetchLiveHeaderProof}
                    disabled={tab1Busy}
                    className="rounded-lg bg-amber-400 px-3 py-2 text-left text-xs font-semibold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
                  >
                    Fetch Live Ethereum Header + Proof
                  </button>
                  <button
                    onClick={handleLoadDynamicSnapshot}
                    disabled={tab1Busy}
                    className="rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-1.5 text-left text-[11px] font-medium text-slate-300 transition hover:border-slate-500 disabled:opacity-50"
                  >
                    Generate Fresh Credential Snapshot Proof
                  </button>
                </div>

                <button
                  onClick={handleVerifyPairing}
                  disabled={!samplePayload || !('proof' in samplePayload) || tab1Busy}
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
                  Running 4-pair Halo2 MockProver &amp; signing secp256k1 attestation...
                </div>
              )}

              {tab1Error && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-300">
                  {tab1Error}
                </div>
              )}

              {samplePayload && (
                <div className="rounded-xl border border-slate-800 bg-[#070B16] p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                    <span className="font-semibold uppercase tracking-wider text-slate-300">
                      {payloadSourceLabel || 'Loaded Header Proof'}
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
                <h2 className="text-lg font-semibold text-white">
                  Private Ethereum Balance Credential Claim
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  Prove off-chain that a hidden Ethereum address belongs to the anchored state root (
                  <code className="font-mono text-xs text-amber-300">
                    {merkleRoot ||
                      (backendOffline
                        ? 'offline on static GitHub Pages — run local relayer (:3002)'
                        : 'loading...')}
                  </code>
                  ). Only an unlinkable nullifier reaches Midnight.
                </p>
                {ledgerState &&
                  Number(ledgerState.latestBlockNumber) > 0 &&
                  !matchingCredentialBlock && (
                    <div className="mt-3 rounded-lg border border-amber-400/30 bg-amber-400/10 p-3 text-xs text-amber-200">
                      The latest anchored block (#{ledgerState.latestBlockNumber}) uses a live
                      Ethereum Mainnet MPT stateRoot. Because the 3 credential fixtures below belong
                      to the Compact depth-4 tree, use &quot;Generate Fresh Credential Snapshot
                      Proof&quot; in Tab 1 to anchor a matching state root before claiming.
                    </div>
                  )}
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
                  onClick={() => void onRefreshLedger()}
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

        {/* Mathematical Benchmark Matrix */}
        <section className="mt-14 space-y-6">
          <div className="max-w-2xl">
            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">
              Mathematical Benchmarks (88x3 CRT Limbs · lookup_bits = 14)
            </div>
            <h2 className="mt-1 text-2xl font-bold text-white">
              Witness-Assisted BN254 Pairing vs. Naive PairingChip
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              In-circuit final exponentiation is replaced by hinted polynomial division checks mod
              M(z) = z^12 - 18z^6 + 82 evaluated at a bound SecondPhase Fiat-Shamir challenge z.
            </p>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#0B1120]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-[#070B16] text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-5 py-4">Verification Circuit</th>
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
                    Single-Step 4-Pair Groth16 (Active in prover-service)
                  </td>
                  <td className="px-5 py-4 font-mono">k = 17</td>
                  <td className="px-5 py-4 font-mono">1,797,412</td>
                  <td className="px-5 py-4 font-mono">339,305</td>
                  <td className="px-5 py-4 font-mono font-bold">2,136,717</td>
                  <td className="px-5 py-4">
                    4.08x cell reduction vs. regular 4-pair PairingChip (1.98x MockProver speedup)
                  </td>
                </tr>
                <tr className="text-slate-400">
                  <td className="px-5 py-4 font-medium">
                    Regular 4-Pair Groth16 PairingChip Baseline
                  </td>
                  <td className="px-5 py-4 font-mono">k = 18</td>
                  <td className="px-5 py-4 font-mono">7,633,192</td>
                  <td className="px-5 py-4 font-mono">1,089,244</td>
                  <td className="px-5 py-4 font-mono">8,722,436</td>
                  <td className="px-5 py-4">1.00x baseline · 28.86s MockProver (k=18 domain)</td>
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

          <div className="rounded-2xl border border-amber-400/25 bg-[#0B1120] p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-amber-200">
                Honest Limits &amp; Trust Boundary
              </h3>
              <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-0.5 text-[11px] font-semibold text-amber-200">
                Q1 2027 Native Recursion Roadmap
              </span>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-slate-300">
              `prover-service` verifies the 4-pair BN254 Groth16 pairing inside our modified
              `halo2-ecc` circuit off-chain and signs `keccak256(HeaderAttestationMessage)`.
              `eth_bridge.compact` pins `sealed ledger proverAttesterPublicKey` at deployment and
              checks `secp256k1EcdsaVerify` inside Compact so forged headers are rejected on-chain
              while native recursive Halo2 verification in Compact is targeted for Q1 2027.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}

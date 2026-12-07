import type { PublicLedgerSnapshot } from '../types';
import { KnightEmblem } from './KnightEmblem';

interface CorporateLandingProps {
  ledgerState: PublicLedgerSnapshot | null;
  laceStatus: string;
  onConnectLace: () => void;
  onNavigateTerminal: () => void;
}

export function CorporateLanding({
  ledgerState,
  laceStatus,
  onConnectLace,
  onNavigateTerminal,
}: CorporateLandingProps) {
  return (
    <div className="min-h-screen bg-[#050811] text-slate-100">
      {/* Corporate Top Navbar */}
      <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#050811]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <a href="#top" className="flex items-center gap-3">
            <KnightEmblem />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-white">KNIGHT BRIDGE</span>
                <span className="rounded border border-amber-400/30 bg-amber-400/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-amber-300">
                  Institutional
                </span>
              </div>
              <div className="text-[11px] font-medium tracking-wide text-slate-400">
                Ethereum &amp; Midnight Network Infrastructure
              </div>
            </div>
          </a>

          <nav className="hidden items-center gap-8 text-xs font-medium tracking-wide text-slate-300 md:flex">
            <a href="#mandate" className="transition hover:text-white">
              Mandate
            </a>
            <a href="#solutions" className="transition hover:text-white">
              Capabilities
            </a>
            <a href="#governance" className="transition hover:text-white">
              Governance
            </a>
            <button
              onClick={onNavigateTerminal}
              className="text-amber-300 transition hover:text-amber-200"
            >
              Math &amp; ZK Console -&gt;
            </button>
          </nav>

          <div className="flex items-center gap-3">
            <button
              onClick={onConnectLace}
              className="hidden rounded-lg border border-slate-700 bg-[#0B1120] px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-500 sm:inline-flex"
            >
              {laceStatus}
            </button>
            <button
              onClick={onNavigateTerminal}
              className="rounded-lg bg-amber-400 px-4 py-2 text-xs font-semibold text-slate-950 shadow-lg shadow-amber-400/15 transition hover:bg-amber-300"
            >
              Open ZK Math Console
            </button>
          </div>
        </div>
      </header>

      {/* Executive Hero */}
      <section
        id="top"
        className="corporate-grid-bg relative overflow-hidden border-b border-slate-800/80"
      >
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 70% 55% at 50% 0%, rgba(212, 175, 55, 0.08), transparent 70%)',
          }}
        />
        <div className="relative mx-auto grid max-w-7xl gap-12 px-6 py-20 lg:grid-cols-12 lg:items-center lg:py-24">
          <div className="space-y-7 lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-slate-700/80 bg-[#0B1120] px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-300">
              Cross-Chain Privacy &amp; Verifiable Settlement
            </div>

            <h1 className="text-4xl font-bold leading-[1.1] tracking-tight text-white sm:text-5xl lg:text-[3.35rem]">
              Institutional Bridge Infrastructure Between Ethereum and Midnight.
            </h1>

            <p className="max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
              Knight Bridge enables enterprises, funds, and regulated participants to verify
              Ethereum state on the Midnight Network while keeping counterparty addresses,
              balances, and treasury positions strictly confidential.
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-2">
              <button
                onClick={onNavigateTerminal}
                className="rounded-lg bg-amber-400 px-6 py-3.5 text-sm font-semibold text-slate-950 shadow-lg shadow-amber-400/20 transition hover:bg-amber-300"
              >
                Launch ZK Math &amp; Prover Console -&gt;
              </button>
              <a
                href="#solutions"
                className="rounded-lg border border-slate-700 bg-[#0B1120] px-6 py-3.5 text-sm font-semibold text-slate-200 transition hover:border-slate-500 hover:bg-slate-900"
              >
                Institutional Overview
              </a>
            </div>
          </div>

          {/* Executive Status Summary Card */}
          <div className="rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-7 shadow-2xl lg:col-span-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">
                  Network Readiness
                </div>
                <div className="mt-1 text-base font-semibold text-white">
                  Midnight Preprod (Ledger 9)
                </div>
              </div>
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                Operational
              </span>
            </div>

            <div className="mt-6 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800/70 pb-3.5 text-sm">
                <span className="text-slate-400">Verification Architecture</span>
                <span className="font-semibold text-white">Witness-Assisted Halo2</span>
              </div>
              <div className="flex items-center justify-between border-b border-slate-800/70 pb-3.5 text-sm">
                <span className="text-slate-400">Constraint Efficiency</span>
                <span className="font-semibold text-emerald-300">Up to 5.74x Lower Cost</span>
              </div>
              <div className="flex items-center justify-between border-b border-slate-800/70 pb-3.5 text-sm">
                <span className="text-slate-400">Counterparty Privacy</span>
                <span className="font-semibold text-white">Zero On-Chain Address Leak</span>
              </div>
              <div className="flex items-center justify-between pb-1 text-sm">
                <span className="text-slate-400">Anchored Block / Claims</span>
                <span className="font-mono font-semibold text-amber-200">
                  #{ledgerState?.latestBlockNumber ?? '0'} ·{' '}
                  {ledgerState?.verifiedClaimsCount ?? '0'} claims
                </span>
              </div>
            </div>

            <button
              onClick={onNavigateTerminal}
              className="mt-6 w-full rounded-xl border border-amber-400/35 bg-amber-400/10 py-3 text-xs font-semibold uppercase tracking-wider text-amber-200 transition hover:bg-amber-400/20"
            >
              Inspect Live Math, Proofs &amp; Ledger -&gt;
            </button>
          </div>
        </div>
      </section>

      {/* Executive Mandate Strip */}
      <section id="mandate" className="border-b border-slate-800/80 bg-[#080D1A]">
        <div className="mx-auto grid max-w-7xl divide-y divide-slate-800/80 sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
          <div className="px-6 py-7">
            <div className="text-2xl font-bold text-white">5.74x</div>
            <div className="mt-1 text-xs font-semibold uppercase tracking-wider text-amber-300">
              Prover Footprint Reduction
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              Lower verification overhead makes frequent cross-chain Ethereum consensus anchoring
              economically viable.
            </p>
          </div>
          <div className="px-6 py-7">
            <div className="text-2xl font-bold text-white">100% Shielded</div>
            <div className="mt-1 text-xs font-semibold uppercase tracking-wider text-amber-300">
              Identity Confidentiality
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              Ethereum wallet addresses and balance tiers remain strictly off-chain during credential
              claims.
            </p>
          </div>
          <div className="px-6 py-7">
            <div className="text-2xl font-bold text-white">Tamper-Proof</div>
            <div className="mt-1 text-xs font-semibold uppercase tracking-wider text-amber-300">
              Cryptographic Attestation
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              Compact smart contracts reject any state update without a sealed secp256k1 prover
              signature.
            </p>
          </div>
          <div className="px-6 py-7">
            <div className="text-2xl font-bold text-white">Gasless UX</div>
            <div className="mt-1 text-xs font-semibold uppercase tracking-wider text-amber-300">
              DUST Sponsor Relayer
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              Institutional users can settle Midnight proofs without pre-funding NIGHT or DUST
              balances.
            </p>
          </div>
        </div>
      </section>

      {/* Core Institutional Capabilities */}
      <section id="solutions" className="mx-auto max-w-7xl px-6 py-16">
        <div className="mb-10 max-w-2xl">
          <div className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">
            Platform Capabilities
          </div>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-white">
            Designed for Institutional Digital Asset Operations
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-400">
            Knight Bridge separates executive settlement workflows from underlying zero-knowledge
            cryptography while maintaining full mathematical auditability.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-800 bg-[#0B1120] p-7">
            <div className="text-xs font-bold uppercase tracking-widest text-amber-300">
              01 · Consensus Anchoring
            </div>
            <h3 className="mt-3 text-lg font-semibold text-white">
              Verified Ethereum State Roots
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              Every Ethereum block root is verified off-chain through our custom Halo2 pairing backend
              and cryptographically authenticated before reaching Midnight ledger state.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#0B1120] p-7">
            <div className="text-xs font-bold uppercase tracking-widest text-amber-300">
              02 · Confidential Credentials
            </div>
            <h3 className="mt-3 text-lg font-semibold text-white">
              Selective Proof of Treasury
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              Institutions prove Ethereum balance tiers or governance membership on Midnight using
              single-use unlinkable nullifiers that prevent replay and wallet correlation.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#0B1120] p-7">
            <div className="text-xs font-bold uppercase tracking-widest text-amber-300">
              03 · Sponsored Execution
            </div>
            <h3 className="mt-3 text-lg font-semibold text-white">
              Enterprise Relayer &amp; Lace Support
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              Supports seamless DUST fee sponsorship for guest onboarding alongside native Midnight
              Lace wallet connectivity for self-custodied institutional accounts.
            </p>
          </div>
        </div>
      </section>

      {/* Governance & Technical Handoff Banner */}
      <section id="governance" className="border-t border-slate-800/80 bg-[#080D1A] py-16">
        <div className="mx-auto max-w-7xl px-6">
          <div className="flex flex-col justify-between gap-8 rounded-2xl border border-amber-400/25 bg-[#0B1120] p-8 lg:flex-row lg:items-center lg:p-10">
            <div className="max-w-2xl space-y-3">
              <div className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">
                Engineering &amp; Cryptographic Verification Suite
              </div>
              <h2 className="text-2xl font-bold text-white sm:text-3xl">
                Ready to Inspect the Pairing Math, Circuits &amp; Live Ledger?
              </h2>
              <p className="text-sm leading-relaxed text-slate-300">
                Access the dedicated protocol terminal to execute live BN254 Groth16 Halo2 pairing
                checks, submit DUST-sponsored transactions, inspect Compact nullifier states, and
                review full cell-count benchmarks.
              </p>
            </div>

            <div className="shrink-0">
              <button
                onClick={onNavigateTerminal}
                className="rounded-xl bg-amber-400 px-7 py-4 text-sm font-semibold text-slate-950 shadow-lg shadow-amber-400/20 transition hover:bg-amber-300"
              >
                Go to ZK Math &amp; Protocol Console -&gt;
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Corporate Footer */}
      <footer className="border-t border-slate-800/80 bg-[#04060D] py-10">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-6 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <KnightEmblem className="h-8 w-8" />
            <div>
              <div className="text-sm font-bold tracking-wide text-white">KNIGHT BRIDGE</div>
              <div className="text-xs text-slate-400">
                Institutional Cross-Chain Settlement Infrastructure for Midnight Network
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-slate-400">
            <button onClick={onNavigateTerminal} className="text-amber-300 hover:underline">
              ZK Math Console
            </button>
            <span>Midnight Preprod · Ledger 9 · Compact 0.37.0</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

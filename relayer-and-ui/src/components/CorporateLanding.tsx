import type { PublicLedgerSnapshot } from '../types';
import { KnightEmblem } from './KnightEmblem';

interface CorporateLandingProps {
  ledgerState: PublicLedgerSnapshot | null;
  laceStatus: string;
  onConnectLace: () => void;
  onNavigateTerminal: () => void;
}

export function CorporateLanding({
  laceStatus,
  onConnectLace,
  onNavigateTerminal,
}: CorporateLandingProps) {
  return (
    <div className="min-h-screen bg-[#04060D] text-slate-100">
      {/* Ultra-minimal Corporate Navigation */}
      <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-[#04060D]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <a href="#hero" className="flex items-center gap-3">
            <KnightEmblem className="h-9 w-9" />
            <span className="text-sm font-semibold tracking-[0.16em] text-white">
              KNIGHT BRIDGE
            </span>
          </a>

          <nav className="hidden items-center gap-9 text-xs font-medium tracking-wide text-slate-400 md:flex">
            <a href="#groth16" className="transition hover:text-white">
              BN254 Groth16
            </a>
            <a href="#foreign-ecc" className="transition hover:text-white">
              Foreign ECC Comparison
            </a>
            <a href="#formal-verification" className="transition hover:text-white">
              Formal Verification
            </a>
          </nav>

          <div className="flex items-center gap-3">
            <button
              onClick={onConnectLace}
              className="hidden text-xs font-medium text-slate-400 transition hover:text-white sm:inline-flex"
            >
              {laceStatus}
            </button>
            <button
              onClick={onNavigateTerminal}
              className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-4 py-2 text-xs font-semibold tracking-wide text-amber-200 transition hover:border-amber-300 hover:bg-amber-400/20"
            >
              ZK Math Console -&gt;
            </button>
          </div>
        </div>
      </header>

      {/* Luxury Minimal Hero — Knight + Chessboard + Generous Corporate Space */}
      <section
        id="hero"
        className="relative flex min-h-[86vh] flex-col items-center justify-center overflow-hidden border-b border-white/[0.06] px-6 py-24 text-center"
      >
        {/* Faint executive chessboard backdrop */}
        <div
          className="pointer-events-none absolute inset-0 opacity-30"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)',
            backgroundSize: '72px 72px',
          }}
        />
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 50% 42%, rgba(212, 175, 55, 0.08), transparent 58%)',
          }}
        />

        <div className="relative mx-auto flex max-w-3xl flex-col items-center">
          <div className="mb-10 rounded-full border border-amber-400/30 bg-[#0A0F1D] px-5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.24em] text-amber-300">
            MIDNIGHT NETWORK
          </div>

          {/* Sculpted Chess Knight & Board Centerpiece */}
          <div className="mb-10 flex items-center justify-center rounded-3xl border border-white/10 bg-[#080D1A]/80 p-5 shadow-2xl shadow-black/60">
            <KnightEmblem className="h-24 w-24" />
          </div>

          <h1 className="text-5xl font-semibold tracking-tight text-white sm:text-6xl">
            Knight Bridge
          </h1>

          <p className="mt-6 max-w-xl text-base leading-relaxed text-slate-400 sm:text-lg">
            Institutional zero-knowledge state settlement between Ethereum and Midnight.
          </p>

          <div className="mt-12 flex flex-wrap items-center justify-center gap-5">
            <button
              onClick={onNavigateTerminal}
              className="rounded-lg bg-amber-400 px-7 py-3.5 text-sm font-semibold text-slate-950 transition hover:bg-amber-300"
            >
              Open ZK Math &amp; Prover Console -&gt;
            </button>
            <a
              href="#groth16"
              className="rounded-lg border border-slate-800 bg-[#0A0F1D] px-7 py-3.5 text-sm font-medium text-slate-300 transition hover:border-slate-600 hover:text-white"
            >
              Technical Overview
            </a>
          </div>
        </div>
      </section>

      {/* Section 1: Faster Groth16 on BN254 from Halo2 Proofs */}
      <section id="groth16" className="border-b border-white/[0.06] py-28">
        <div className="mx-auto max-w-6xl px-6">
          <div className="grid gap-14 lg:grid-cols-12 lg:items-center">
            <div className="space-y-6 lg:col-span-6">
              <div className="text-xs font-semibold uppercase tracking-[0.22em] text-amber-300">
                01 · Accelerated BN254 Verification
              </div>
              <h2 className="text-3xl font-semibold leading-tight tracking-tight text-white sm:text-4xl">
                Faster Groth16 on BN254 Inside Halo2 Proofs.
              </h2>
              <p className="text-base leading-relaxed text-slate-400">
                Verifying Ethereum consensus Groth16 proofs naively inside Halo2 requires costly
                in-circuit G2 curve arithmetic and a 1.67M-cell final exponentiation. Knight Bridge
                replaces both with a 1-challenge witness-assisted polynomial check modulo{' '}
                <span className="font-mono text-slate-200">M(z) = z^12 - 18z^6 + 82</span>.
              </p>
              <div className="pt-2">
                <button
                  onClick={onNavigateTerminal}
                  className="text-sm font-semibold text-amber-300 transition hover:text-amber-200"
                >
                  Run live Halo2 pairing prover on sample Groth16 proof -&gt;
                </button>
              </div>
            </div>

            <div className="grid gap-5 sm:grid-cols-2 lg:col-span-6">
              <div className="rounded-2xl border border-white/10 bg-[#080D1A] p-7">
                <div className="text-[11px] font-semibold uppercase tracking-widest text-emerald-300">
                  Fixed-G2 (k = 16)
                </div>
                <div className="mt-3 text-4xl font-semibold text-white">5.67x</div>
                <div className="mt-1 text-sm text-slate-400">Faster SHPLONK proving (28.92s)</div>
                <div className="mt-5 border-t border-white/[0.06] pt-4 font-mono text-xs text-slate-300">
                  996,371 total cells · 6,240 B proof
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#080D1A] p-7">
                <div className="text-[11px] font-semibold uppercase tracking-widest text-amber-300">
                  4-Pair Groth16 (k = 17 vs k = 18)
                </div>
                <div className="mt-3 text-4xl font-semibold text-white">4.08x</div>
                <div className="mt-1 text-sm text-slate-400">
                  Fewer cells than regular PairingChip Groth16 (8.72M -&gt; 2.14M)
                </div>
                <div className="mt-5 border-t border-white/[0.06] pt-4 font-mono text-xs text-slate-300">
                  2,136,717 total cells · 1.98x faster MockProver
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Comparison with Foreign ECC (Night / Compact & Naive Non-Native ECC) */}
      <section id="foreign-ecc" className="border-b border-white/[0.06] bg-[#060913] py-28">
        <div className="mx-auto max-w-6xl px-6">
          <div className="max-w-2xl space-y-4">
            <div className="text-xs font-semibold uppercase tracking-[0.22em] text-amber-300">
              02 · Comparison with Foreign ECC
            </div>
            <h2 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">
              Built Beyond Standard Foreign-Field ECC Limits.
            </h2>
            <p className="text-base leading-relaxed text-slate-400">
              Midnight Compact natively accelerates 256-bit foreign curves (
              <span className="font-mono text-slate-200">secp256k1</span>,{' '}
              <span className="font-mono text-slate-200">secp256r1</span>,{' '}
              <span className="font-mono text-slate-200">Curve25519</span>) for ECDSA attestations,
              whereas naive non-native BN254 pairing in Halo2 consumes 5.72M cells. Knight Bridge
              bridges both worlds cleanly.
            </p>
          </div>

          {/* Clean Visual Comparison Bars */}
          <div className="mt-12 space-y-6 rounded-2xl border border-white/10 bg-[#080D1A] p-8 sm:p-10">
            <div>
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="font-semibold text-emerald-300">
                  Knight Witness-Assisted Fixed-G2 (k=16)
                </span>
                <span className="font-mono text-slate-200">
                  996,371 cells · 28.92s SHPLONK · 5.74x smaller
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-900">
                <div className="h-full w-[17.4%] rounded-full bg-emerald-400" />
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="font-semibold text-amber-200">
                  Knight Single-Step 4-Pair Groth16 (k=17, Precomputed K)
                </span>
                <span className="font-mono text-slate-200">
                  2,136,717 cells · 4.08x smaller vs. 4-pair baseline (8.72M at k=18)
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-900">
                <div className="h-full w-[24.5%] rounded-full bg-amber-400" />
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="font-semibold text-indigo-300">
                  Knight Witness-Assisted Dynamic-G2 (k=17)
                </span>
                <span className="font-mono text-slate-200">
                  2,665,799 cells · 86.11s SHPLONK · 2.14x smaller
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-900">
                <div className="h-full w-[46.6%] rounded-full bg-indigo-400" />
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="font-medium text-slate-400">
                  Standard Non-Native Foreign-ECC PairingChip Baseline (k=17)
                </span>
                <span className="font-mono text-slate-400">
                  5,716,102 cells · 164.05s SHPLONK · 1.00x
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-900">
                <div className="h-full w-full rounded-full bg-slate-700" />
              </div>
            </div>

            <div className="border-t border-white/[0.06] pt-6 text-xs leading-relaxed text-slate-400">
              <strong className="text-slate-200">How it settles on Midnight:</strong> The Halo2
              prover verifies BN254 pairings off-chain, and Midnight&apos;s built-in{' '}
              <span className="font-mono text-amber-200">secp256k1EcdsaVerify</span> foreign-ECC
              circuit verifies the prover&apos;s attestation on-chain against a sealed public key.
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: Formally Verified in Lean 4 */}
      <section id="formal-verification" className="border-b border-white/[0.06] py-28">
        <div className="mx-auto max-w-6xl px-6">
          <div className="mb-12 flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-2xl space-y-4">
              <div className="text-xs font-semibold uppercase tracking-[0.22em] text-emerald-300">
                03 · Machine-Checked Security
              </div>
              <h2 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                Formally Verified in Lean 4 (Zero Sorry, Zero Custom Axioms).
              </h2>
              <p className="text-base leading-relaxed text-slate-400">
                Every critical soundness pillar of the witness-assisted BN254 verifier—Schwartz-Zippel
                bounds, G2[r] subgroup endomorphism checks, canonical challenge injection, and CRT
                limb safety—is formally proven in{' '}
                <span className="font-mono text-slate-200">halo2-ecc-lean</span> and cross-tested
                with 15 adversarial single-cell circuit mutations.
              </p>
            </div>
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 font-mono text-xs font-semibold text-emerald-300">
              Lean 4 Kernel Checked
            </div>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-[#080D1A] p-7">
              <div className="font-mono text-xs font-semibold text-amber-300">
                DynamicPairing.lean
              </div>
              <div className="mt-2 text-lg font-semibold text-white">
                subgroup_check_endomorphism_soundness
              </div>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                Proves via kernel-checked Bezout certificate that `[x+1]Q + psi([x]Q) +
                psi^2([x]Q) = psi^3([2x]Q)` forces `Q` strictly into prime-order `G2[r]`.
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#080D1A] p-7">
              <div className="font-mono text-xs font-semibold text-amber-300">
                Soundness.lean &amp; DynamicPairing.lean
              </div>
              <div className="mt-2 text-lg font-semibold text-white">
                fused_schwartz_zippel_soundness
              </div>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                Bounds forged Phase-0 polynomial identities to at most 22..44 cheating challenges
                over any `IntegralDomain F`.
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#080D1A] p-7">
              <div className="font-mono text-xs font-semibold text-amber-300">Challenge.lean</div>
              <div className="mt-2 text-lg font-semibold text-white">
                bn254_enforce_less_than_r_correct
              </div>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                Proves exact borrow-chain integer comparison `0 &lt;= z &lt; r` and canonical
                `F_r -&gt; F_p` challenge injection uniqueness.
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#080D1A] p-7">
              <div className="font-mono text-xs font-semibold text-amber-300">
                TowerIso.lean &amp; DynamicPairing.lean
              </div>
              <div className="mt-2 text-lg font-semibold text-white">
                subfield_fp6_iff &amp; bn254_crt_dot_eval_safe
              </div>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                Proves `w in F_p6` subfield security (blocking cofactor attacks) and overflow safety
                up to 33 CRT terms under `88x3` limbs.
              </p>
            </div>
          </div>

          {/* Direct Transition CTA to Math Side */}
          <div className="mt-14 flex flex-col items-center justify-between gap-6 rounded-2xl border border-amber-400/25 bg-[#080D1A] p-8 sm:flex-row">
            <div>
              <h3 className="text-xl font-semibold text-white">
                Explore the Interactive Math &amp; Prover Side
              </h3>
              <p className="mt-1 text-sm text-slate-400">
                Run live BN254 Groth16 Halo2 proofs, sponsor-relay signed headers, and verify
                private claims on Midnight.
              </p>
            </div>
            <button
              onClick={onNavigateTerminal}
              className="shrink-0 rounded-xl bg-amber-400 px-7 py-3.5 text-sm font-semibold text-slate-950 transition hover:bg-amber-300"
            >
              Launch ZK Math Console -&gt;
            </button>
          </div>
        </div>
      </section>

      {/* Quiet Corporate Footer */}
      <footer className="bg-[#04060D] py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-6 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <KnightEmblem className="h-7 w-7" />
            <span className="text-xs font-semibold tracking-[0.16em] text-slate-300">
              KNIGHT BRIDGE
            </span>
          </div>
          <div className="flex items-center gap-6 text-xs text-slate-500">
            <button onClick={onNavigateTerminal} className="text-amber-300 hover:underline">
              ZK Math Console
            </button>
            <span>Midnight Network</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

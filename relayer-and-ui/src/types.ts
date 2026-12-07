export interface CircuitMetricsSnapshot {
  label: string;
  degreeK: number;
  adviceCells: number;
  lookupCells: number;
  totalCells: number;
  proverTimeSecs: number;
  verifyTimeMs: number;
  proofSizeBytes: number;
}

export interface BenchmarkComparison {
  fixedG2Hinted: CircuitMetricsSnapshot;
  dynamicG2Hinted: CircuitMetricsSnapshot;
  naiveStandardPairing: CircuitMetricsSnapshot;
  fixedVsNaiveCellReduction: number;
  dynamicVsNaiveCellReduction: number;
  fixedVsNaiveSpeedup: number;
  dynamicVsNaiveSpeedup: number;
}

export interface VerificationOutcome {
  backend: string;
  valid: boolean;
  blockNumber: number;
  stateRoot: string;
  vkHash: string;
  headerDigest: string;
  attestationCommitment: string;
  verificationTimeMs: number;
  metrics: BenchmarkComparison;
}

export interface CredentialFixtureItem {
  id: string;
  index: number;
  label: string;
  ethAddress: string;
  balanceWei: string;
  balanceEthDisplay: string;
  defaultSalt: string;
  siblings: string[];
  isLeft: boolean[];
}

export interface PublicLedgerSnapshot {
  mode: 'preprod' | 'simulator';
  contractAddress: string;
  sponsorFunded: boolean;
  latestBlockNumber: string;
  verifiedClaimsCount: string;
  anchoredHeaders: Array<{ blockNumber: string; stateRoot: string; attestationDigest: string }>;
  spentNullifiers: string[];
}

declare global {
  interface Window {
    midnight?: {
      mnLace?: {
        connect?: (networkId: string) => Promise<unknown>;
        enable?: () => Promise<unknown>;
      };
    };
  }
}

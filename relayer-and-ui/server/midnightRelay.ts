import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as midnightJs from '@midnightntwrk/midnight-js';
import { findDeployedContract } from '@midnightntwrk/midnight-js-contracts';
import { httpClientProofProvider } from '@midnightntwrk/midnight-js-http-client-proof-provider';
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { levelPrivateStateProvider } from '@midnightntwrk/midnight-js-level-private-state-provider';
import { NodeZkConfigProvider } from '@midnightntwrk/midnight-js-node-zk-config-provider';
import {
  createLedger9MidnightProvider,
  createLedger9WalletProvider,
} from '@midnightntwrk/midnight-js-types';
import { WalletFacade } from '@midnightntwrk/wallet-sdk-facade';
import { HDWallet, Roles } from '@midnightntwrk/wallet-sdk-hd';
import {
  Contract,
  EthBridgeSimulator,
  buildDepth4MerkleTree,
  bytesToHex,
  hexToBytes32,
  ledger,
  type MerkleProofWitness,
} from '../../contract/src/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface CredentialFixture {
  id: string;
  label: string;
  ethAddress: string;
  balanceWei: string;
  balanceEthDisplay: string;
  defaultSalt: string;
}

export const ETH_CREDENTIAL_FIXTURES: CredentialFixture[] = [
  {
    id: 'validator-alpha',
    label: 'Whale Vault Alpha (50 Gwei Tier)',
    ethAddress: '0x1111111111111111111111111111111111111111',
    balanceWei: '50000000000',
    balanceEthDisplay: '50.00 Gwei Snapshot',
    defaultSalt: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  },
  {
    id: 'dao-multisig',
    label: 'Ethereum DAO Signer (120 Gwei Tier)',
    ethAddress: '0x2222222222222222222222222222222222222222',
    balanceWei: '120000000000',
    balanceEthDisplay: '120.00 Gwei Snapshot',
    defaultSalt: '0xdeadbeefcafebabe0123456789abcdefdeadbeefcafebabe0123456789abcdef',
  },
  {
    id: 'beacon-treasury',
    label: 'Beacon Staker Treasury (750 Gwei Tier)',
    ethAddress: '0x3333333333333333333333333333333333333333',
    balanceWei: '750000000000',
    balanceEthDisplay: '750.00 Gwei Snapshot',
    defaultSalt: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  },
];

export interface PublicLedgerSnapshot {
  mode: 'preprod' | 'simulator';
  contractAddress: string;
  sponsorFunded: boolean;
  latestBlockNumber: string;
  verifiedClaimsCount: string;
  anchoredHeaders: Array<{ blockNumber: string; stateRoot: string; attestationDigest: string }>;
  spentNullifiers: string[];
}

export interface RelayHeaderInput {
  blockNumber: number | string;
  stateRoot: string;
  attestationDigest: string;
  attesterSignature: {
    r: string | bigint;
    s: string | bigint;
  };
}

export interface RelayClaimInput {
  blockNumber: number | string;
  fixtureIndex?: number;
  secretSalt?: string;
  merkleProofWitness?: {
    ethAddress: string;
    balanceWei: string | number;
    siblings: string[];
    isLeft: boolean[];
  };
}

export class KnightBridgeRelayer {
  private sim: EthBridgeSimulator | null = null;
  private liveContract: any = null;
  private livePublicProvider: any = null;
  private readonly mode: 'preprod' | 'simulator';
  private contractAddress = '';

  private constructor(mode: 'preprod' | 'simulator') {
    this.mode = mode;
  }

  static async create(): Promise<KnightBridgeRelayer> {
    const sponsorSeed = process.env.SPONSOR_SEED?.trim();
    const contractAddr = process.env.CONTRACT_ADDRESS?.trim();

    if (sponsorSeed && contractAddr) {
      const relayer = new KnightBridgeRelayer('preprod');
      await relayer.initLivePreprod(sponsorSeed, contractAddr);
      return relayer;
    }

    const relayer = new KnightBridgeRelayer('simulator');
    relayer.sim = await EthBridgeSimulator.create();
    relayer.contractAddress = relayer.sim.contractAddress;
    return relayer;
  }

  private async initLivePreprod(seedHex: string, contractAddress: string) {
    const indexerHttp =
      process.env.MIDNIGHT_INDEXER_URL ?? 'https://indexer.preprod.midnight.network/api/v3/graphql';
    const indexerWs =
      process.env.MIDNIGHT_INDEXER_WS ?? 'wss://indexer.preprod.midnight.network/api/v3/graphql/ws';
    const proofServerUrl = process.env.MIDNIGHT_PROOF_SERVER_URL ?? 'http://localhost:6300';
    const nodeUrl = process.env.MIDNIGHT_NODE_URL ?? 'https://rpc.preprod.midnight.network';
    const privatePassword = process.env.PRIVATE_STATE_PASSWORD ?? 'knight-bridge-dev-password-16ch!';
    const zkAssetsDir = resolve(__dirname, '../../contract/managed/eth_bridge');

    const seed = Uint8Array.from(Buffer.from(seedHex.replace(/^0x/, ''), 'hex'));
    const hd = HDWallet.fromSeed(seed);
    if (hd.type !== 'seedOk') throw new Error('Invalid SPONSOR_SEED bytes');
    const derived = hd.hdWallet.selectAccount(0).selectRoles([Roles.NightExternal, Roles.Dust]).deriveKeysAt(0);
    if (derived.type !== 'keysDerived') throw new Error('Failed to derive Midnight HD keys');

    const config = WalletFacade.resolveConfiguration({
      networkId: 'preprod',
      indexerClientConnection: { indexerHttpUrl: indexerHttp, indexerWsUrl: indexerWs },
      provingServerUrl: new URL(proofServerUrl),
      relayURL: new URL(nodeUrl),
    } as any);

    const wallet = await (WalletFacade as any).init({ configuration: config, seed });
    await wallet.start(derived.keys as any);

    const compiledContract = midnightJs.ledger9Protocol.CompiledContract.make(
      'knight-bridge-eth-bridge',
      Contract as any
    ).pipe(
      midnightJs.ledger9Protocol.CompiledContract.withVacantWitnesses,
      midnightJs.ledger9Protocol.CompiledContract.withCompiledFileAssets(zkAssetsDir)
    );

    const zkConfigProvider = new NodeZkConfigProvider(zkAssetsDir);
    const publicDataProvider = indexerPublicDataProvider(indexerHttp, indexerWs);
    const proofProvider = httpClientProofProvider(proofServerUrl, zkConfigProvider);
    const privateStateProvider = levelPrivateStateProvider({
      privateStoragePasswordProvider: async () => privatePassword,
      accountId: 'knight-bridge-sponsor-relayer',
    } as any);

    const walletProvider = createLedger9WalletProvider({
      getCoinPublicKey: () => wallet.getCoinPublicKey(),
      getEncryptionPublicKey: () => wallet.getEncryptionPublicKey(),
      balanceTx: async (tx: unknown, ttl: unknown) =>
        wallet.balanceUnprovenTransaction(tx as any, undefined, { ttl } as any) as any,
    } as any);

    const midnightProvider = createLedger9MidnightProvider(async (tx) =>
      wallet.submitTransaction(tx as any)
    );

    this.livePublicProvider = publicDataProvider;
    this.contractAddress = contractAddress;
    this.liveContract = await findDeployedContract(
      {
        privateStateProvider,
        publicDataProvider,
        zkConfigProvider,
        proofProvider,
        walletProvider,
        midnightProvider,
      } as any,
      {
        compiledContract,
        contractAddress,
        privateStateId: 'knight-bridge-relayer-state',
      } as any
    );
  }

  getFixtureTree() {
    return buildDepth4MerkleTree(
      ETH_CREDENTIAL_FIXTURES.map((f) => ({
        ethAddress: f.ethAddress,
        balanceWei: BigInt(f.balanceWei),
      }))
    );
  }

  async getPublicLedgerSnapshot(): Promise<PublicLedgerSnapshot> {
    if (this.mode === 'simulator' && this.sim) {
      const state = this.sim.getLedger();
      const anchoredHeaders: PublicLedgerSnapshot['anchoredHeaders'] = [];
      for (const [blk, root] of state.anchoredHeaders) {
        const digest = state.headerAttestations.member(blk)
          ? bytesToHex(state.headerAttestations.lookup(blk))
          : '0x';
        anchoredHeaders.push({
          blockNumber: blk.toString(),
          stateRoot: bytesToHex(root),
          attestationDigest: digest,
        });
      }
      const spentNullifiers: string[] = [];
      for (const n of state.spentNullifiers) {
        spentNullifiers.push(bytesToHex(n));
      }
      return {
        mode: 'simulator',
        contractAddress: this.contractAddress,
        sponsorFunded: false,
        latestBlockNumber: state.latestBlockNumber.toString(),
        verifiedClaimsCount: state.verifiedClaimsCount.toString(),
        anchoredHeaders,
        spentNullifiers,
      };
    }

    const contractState = await this.livePublicProvider.queryContractState(this.contractAddress);
    const decoded = ledger(contractState.data);
    const anchoredHeaders: PublicLedgerSnapshot['anchoredHeaders'] = [];
    for (const [blk, root] of decoded.anchoredHeaders) {
      anchoredHeaders.push({
        blockNumber: blk.toString(),
        stateRoot: bytesToHex(root),
        attestationDigest: decoded.headerAttestations.member(blk)
          ? bytesToHex(decoded.headerAttestations.lookup(blk))
          : '0x',
      });
    }
    const spentNullifiers: string[] = [];
    for (const n of decoded.spentNullifiers) {
      spentNullifiers.push(bytesToHex(n));
    }
    return {
      mode: 'preprod',
      contractAddress: this.contractAddress,
      sponsorFunded: true,
      latestBlockNumber: decoded.latestBlockNumber.toString(),
      verifiedClaimsCount: decoded.verifiedClaimsCount.toString(),
      anchoredHeaders,
      spentNullifiers,
    };
  }

  async relayHeader(input: RelayHeaderInput) {
    const blockNum = BigInt(input.blockNumber);
    const rootBytes = hexToBytes32(input.stateRoot);
    const digestBytes = hexToBytes32(input.attestationDigest);
    const sig = {
      r: BigInt(input.attesterSignature.r),
      s: BigInt(input.attesterSignature.s),
    };

    if (this.mode === 'simulator' && this.sim) {
      await this.sim.updateEthHeader(blockNum, rootBytes, digestBytes, sig);
      const txHash =
        '0x' +
        createHash('sha256')
          .update(`sim-header:${blockNum}:${input.stateRoot}:${input.attestationDigest}`)
          .digest('hex');
      return {
        txHash,
        mode: 'simulator' as const,
        sponsorPaidDust: true,
        blockNumber: blockNum.toString(),
        stateRoot: bytesToHex(rootBytes),
        attestationDigest: bytesToHex(digestBytes),
      };
    }

    const txData = await this.liveContract.callTx.updateEthHeader(
      blockNum,
      rootBytes,
      digestBytes,
      sig
    );
    return {
      txHash: txData.public.txId,
      mode: 'preprod' as const,
      sponsorPaidDust: true,
      blockNumber: blockNum.toString(),
      stateRoot: bytesToHex(rootBytes),
      attestationDigest: bytesToHex(digestBytes),
    };
  }

  async relayClaim(input: RelayClaimInput) {
    const blockNum = BigInt(input.blockNumber);
    let witness: MerkleProofWitness;
    if (input.merkleProofWitness) {
      witness = {
        ethAddress: hexToBytes32(input.merkleProofWitness.ethAddress),
        balanceWei: BigInt(input.merkleProofWitness.balanceWei),
        siblings: input.merkleProofWitness.siblings.map(hexToBytes32),
        isLeft: input.merkleProofWitness.isLeft,
      };
    } else {
      const idx = input.fixtureIndex ?? 0;
      witness = this.getFixtureTree().getWitness(idx);
    }

    const saltHex =
      input.secretSalt ??
      ETH_CREDENTIAL_FIXTURES[input.fixtureIndex ?? 0]?.defaultSalt ??
      '0xdeadbeefcafebabe0123456789abcdefdeadbeefcafebabe0123456789abcdef';
    const saltBytes = hexToBytes32(saltHex);

    if (this.mode === 'simulator' && this.sim) {
      const nullifier = await this.sim.claimPrivateCredential(blockNum, witness, saltBytes);
      const nullifierHex = bytesToHex(nullifier);
      const txHash =
        '0x' +
        createHash('sha256')
          .update(`sim-claim:${blockNum}:${nullifierHex}`)
          .digest('hex');
      const snap = await this.getPublicLedgerSnapshot();
      return {
        txHash,
        mode: 'simulator' as const,
        sponsorPaidDust: true,
        blockNumber: blockNum.toString(),
        nullifier: nullifierHex,
        verifiedClaimsCount: snap.verifiedClaimsCount,
        privateInputsExposedOnChain: false,
      };
    }

    const txData = await this.liveContract.callTx.claimPrivateCredential(
      blockNum,
      witness,
      saltBytes
    );
    const nullifierHex = bytesToHex(txData.private.result);
    const snap = await this.getPublicLedgerSnapshot();
    return {
      txHash: txData.public.txId,
      mode: 'preprod' as const,
      sponsorPaidDust: true,
      blockNumber: blockNum.toString(),
      nullifier: nullifierHex,
      verifiedClaimsCount: snap.verifiedClaimsCount,
      privateInputsExposedOnChain: false,
    };
  }
}

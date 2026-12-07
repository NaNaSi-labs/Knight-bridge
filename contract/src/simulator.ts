import * as compactRuntime from '@midnightntwrk/compact-runtime';
import {
  Contract,
  ledger,
  type Ledger,
  type MerkleProofWitness,
} from '../managed/eth_bridge/contract/index.js';

export type EthBridgePrivateState = Record<string, never>;

/**
 * Synchronous-feel off-chain Midnight Ledger 9 simulator for `eth_bridge.compact`.
 * Runs the compiled Compact runtime circuits locally against in-memory `ChargedState`.
 */
export class EthBridgeSimulator {
  readonly contract: Contract<EthBridgePrivateState>;
  readonly contractAddress: compactRuntime.ContractAddress;
  readonly coinPublicKey: compactRuntime.EncodedCoinPublicKey;
  private state: compactRuntime.ChargedState | compactRuntime.StateValue;
  private privateState: EthBridgePrivateState;

  private constructor(
    contract: Contract<EthBridgePrivateState>,
    contractAddress: compactRuntime.ContractAddress,
    coinPublicKey: compactRuntime.EncodedCoinPublicKey,
    initialState: compactRuntime.ChargedState | compactRuntime.StateValue,
    privateState: EthBridgePrivateState
  ) {
    this.contract = contract;
    this.contractAddress = contractAddress;
    this.coinPublicKey = coinPublicKey;
    this.state = initialState;
    this.privateState = privateState;
  }

  static async create(attesterPk?: compactRuntime.Secp256k1Point): Promise<EthBridgeSimulator> {
    const contract = new Contract<EthBridgePrivateState>({});
    const contractAddress = compactRuntime.sampleContractAddress();
    const coinPublicKey: compactRuntime.EncodedCoinPublicKey = {
      bytes: new Uint8Array(32).fill(7),
    };
    const resolvedPk =
      attesterPk ??
      compactRuntime.secp256k1MulGenerator(
        BigInt('0x4f3edf983ac636a65a842ce7c78d9aa706d3b113bce9c46f30d7d21715b23b1d')
      );
    const ctorCtx = compactRuntime.createConstructorContext<EthBridgePrivateState>(
      {},
      coinPublicKey
    );
    const ctorRes = await contract.initialState(ctorCtx, resolvedPk);
    return new EthBridgeSimulator(
      contract,
      contractAddress,
      coinPublicKey,
      ctorRes.currentContractState.data,
      ctorRes.currentPrivateState
    );
  }

  getLedger(): Ledger {
    return ledger(this.state);
  }

  async updateEthHeader(
    blockNumber: bigint,
    stateRoot: Uint8Array,
    attestationDigest: Uint8Array,
    attesterSignature: { r: bigint; s: bigint }
  ): Promise<void> {
    const ctx = compactRuntime.createCircuitContext<EthBridgePrivateState>({
      circuitId: 'updateEthHeader',
      contractAddress: this.contractAddress,
      coinPublicKeyOrZswapState: this.coinPublicKey,
      contractState: this.state,
      privateState: this.privateState,
    });
    const res = await this.contract.circuits.updateEthHeader(
      ctx,
      blockNumber,
      stateRoot,
      attestationDigest,
      attesterSignature
    );
    this.state = res.context.callContext.currentQueryContext.state;
  }

  async claimPrivateCredential(
    blockNumber: bigint,
    merkleProofWitness: MerkleProofWitness,
    secretSaltWitness: Uint8Array
  ): Promise<Uint8Array> {
    const ctx = compactRuntime.createCircuitContext<EthBridgePrivateState>({
      circuitId: 'claimPrivateCredential',
      contractAddress: this.contractAddress,
      coinPublicKeyOrZswapState: this.coinPublicKey,
      contractState: this.state,
      privateState: this.privateState,
    });
    const res = await this.contract.circuits.claimPrivateCredential(
      ctx,
      blockNumber,
      merkleProofWitness,
      secretSaltWitness
    );
    this.state = res.context.callContext.currentQueryContext.state;
    return res.result;
  }

  async isNullifierSpent(nullifier: Uint8Array): Promise<boolean> {
    const ctx = compactRuntime.createCircuitContext<EthBridgePrivateState>({
      circuitId: 'isNullifierSpent',
      contractAddress: this.contractAddress,
      coinPublicKeyOrZswapState: this.coinPublicKey,
      contractState: this.state,
      privateState: this.privateState,
    });
    const res = await this.contract.circuits.isNullifierSpent(ctx, nullifier);
    return res.result;
  }
}

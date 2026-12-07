import { describe, it, expect } from 'vitest';
import {
  EthBridgeSimulator,
  buildDepth4MerkleTree,
  computeNullifier,
  computeHeaderAttestationMessageHash,
  hexToBytes32,
  bytesToHex,
  signHeaderAttestation,
  secp256k1PublicKeyFromSecretHex,
  DEV_ATTESTER_SK_HEX,
} from '../src/index.js';

const SAMPLE_ENTRIES = [
  { ethAddress: '0x1111111111111111111111111111111111111111', balanceWei: 50_000_000_000n },
  { ethAddress: '0x2222222222222222222222222222222222222222', balanceWei: 120_000_000_000n },
  { ethAddress: '0x3333333333333333333333333333333333333333', balanceWei: 750_000_000_000n },
];

const ATTESTATION_1 = hexToBytes32(
  '0xa4424f562fa5f10306053bad28fa3e0d8d4c0b52e08c275631d4172bacc8c4ed'
);
const ATTESTATION_2 = hexToBytes32(
  '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
);
const SECRET_SALT = hexToBytes32(
  '0xdeadbeefcafebabe0123456789abcdefdeadbeefcafebabe0123456789abcdef'
);
const ROGUE_SK_HEX =
  '0x1111111111111111111111111111111111111111111111111111111111111111';

describe('eth_bridge.compact (Midnight Ledger 9 Simulator)', () => {
  it('anchors signed Ethereum header and rejects stale/duplicate blocks', async () => {
    const sim = await EthBridgeSimulator.create(secp256k1PublicKeyFromSecretHex(DEV_ATTESTER_SK_HEX));
    const tree = buildDepth4MerkleTree(SAMPLE_ENTRIES);
    const sig1 = signHeaderAttestation(21345678n, tree.root, ATTESTATION_1);

    await sim.updateEthHeader(21345678n, tree.root, ATTESTATION_1, sig1);

    const state = sim.getLedger();
    expect(state.latestBlockNumber).toBe(21345678n);
    expect(state.anchoredHeaders.member(21345678n)).toBe(true);
    expect(bytesToHex(state.anchoredHeaders.lookup(21345678n))).toBe(tree.rootHex);
    expect(bytesToHex(state.headerAttestations.lookup(21345678n))).toBe(
      bytesToHex(ATTESTATION_1)
    );

    // Duplicate block must fail
    await expect(
      sim.updateEthHeader(21345678n, tree.root, ATTESTATION_1, sig1)
    ).rejects.toThrow(/Duplicate block number/);

    // Stale block (<= latestBlockNumber) must fail
    const sigStale = signHeaderAttestation(21345670n, tree.root, ATTESTATION_1);
    await expect(
      sim.updateEthHeader(21345670n, tree.root, ATTESTATION_1, sigStale)
    ).rejects.toThrow(/Stale block number/);
  });

  it('rejects unauthenticated or forged stateRoot updates not signed by proverAttesterPublicKey', async () => {
    const sim = await EthBridgeSimulator.create();
    const tree = buildDepth4MerkleTree(SAMPLE_ENTRIES);
    const sigValid = signHeaderAttestation(21345678n, tree.root, ATTESTATION_1);

    // 1. Tampered stateRoot paired with valid signature for genuine root must fail
    const forgedRoot = new Uint8Array(tree.root);
    forgedRoot[0] ^= 0x01;
    await expect(
      sim.updateEthHeader(21345678n, forgedRoot, ATTESTATION_1, sigValid)
    ).rejects.toThrow(/Invalid prover secp256k1 attestation signature/);

    // 2. Signature produced by an unauthorized/rogue key must fail
    const rogueSig = signHeaderAttestation(21345678n, tree.root, ATTESTATION_1, ROGUE_SK_HEX);
    await expect(
      sim.updateEthHeader(21345678n, tree.root, ATTESTATION_1, rogueSig)
    ).rejects.toThrow(/Invalid prover secp256k1 attestation signature/);
  });

  it('claims private credential, publishes unlinkable nullifier, and increments count', async () => {
    const sim = await EthBridgeSimulator.create();
    const tree = buildDepth4MerkleTree(SAMPLE_ENTRIES);
    const sig = signHeaderAttestation(21345678n, tree.root, ATTESTATION_1);
    await sim.updateEthHeader(21345678n, tree.root, ATTESTATION_1, sig);

    const expectedNullifier = computeNullifier(SECRET_SALT, 21345678n);
    expect(await sim.isNullifierSpent(expectedNullifier)).toBe(false);

    const witness = tree.getWitness(1);
    const returnedNullifier = await sim.claimPrivateCredential(
      21345678n,
      witness,
      SECRET_SALT
    );

    expect(bytesToHex(returnedNullifier)).toBe(bytesToHex(expectedNullifier));
    expect(await sim.isNullifierSpent(expectedNullifier)).toBe(true);

    const ledgerState = sim.getLedger();
    expect(ledgerState.verifiedClaimsCount).toBe(1n);
    expect(ledgerState.spentNullifiers.member(expectedNullifier)).toBe(true);
    expect(bytesToHex(returnedNullifier)).not.toContain('2222222222');
  });

  it('rejects tampered Merkle proof paths and tampered credential balances', async () => {
    const sim = await EthBridgeSimulator.create();
    const tree = buildDepth4MerkleTree(SAMPLE_ENTRIES);
    const sig = signHeaderAttestation(21345678n, tree.root, ATTESTATION_1);
    await sim.updateEthHeader(21345678n, tree.root, ATTESTATION_1, sig);

    const badSiblingWitness = tree.getWitness(0);
    const corrupted = new Uint8Array(badSiblingWitness.siblings[0]);
    corrupted[0] ^= 0xff;
    badSiblingWitness.siblings[0] = corrupted;

    await expect(
      sim.claimPrivateCredential(21345678n, badSiblingWitness, SECRET_SALT)
    ).rejects.toThrow(/Invalid Merkle inclusion proof/);

    const badBalanceWitness = tree.getWitness(0);
    badBalanceWitness.balanceWei += 1n;

    await expect(
      sim.claimPrivateCredential(21345678n, badBalanceWitness, SECRET_SALT)
    ).rejects.toThrow(/Invalid Merkle inclusion proof/);

    expect(sim.getLedger().verifiedClaimsCount).toBe(0n);
  });

  it('rejects double-claim replay using the same nullifier, while permitting new block claims', async () => {
    const sim = await EthBridgeSimulator.create();
    const tree = buildDepth4MerkleTree(SAMPLE_ENTRIES);
    const sig1 = signHeaderAttestation(21345678n, tree.root, ATTESTATION_1);
    await sim.updateEthHeader(21345678n, tree.root, ATTESTATION_1, sig1);

    const witness = tree.getWitness(2);
    await sim.claimPrivateCredential(21345678n, witness, SECRET_SALT);

    await expect(
      sim.claimPrivateCredential(21345678n, witness, SECRET_SALT)
    ).rejects.toThrow(/Nullifier already spent/);

    const sig2 = signHeaderAttestation(21345679n, tree.root, ATTESTATION_2);
    await sim.updateEthHeader(21345679n, tree.root, ATTESTATION_2, sig2);
    const newNullifier = await sim.claimPrivateCredential(21345679n, witness, SECRET_SALT);
    expect(await sim.isNullifierSpent(newNullifier)).toBe(true);
    expect(sim.getLedger().verifiedClaimsCount).toBe(2n);
  });

  it('verifies secp256k1 signature and keccak256 digest emitted by Rust prover-service', async () => {
    const sim = await EthBridgeSimulator.create();
    const stateRoot = hexToBytes32(
      '0x198a99904b8b85cc99edffc680a7f70fda81729ea136cceecd24297f0c5874e2'
    );
    const rustAttestationDigest = hexToBytes32(
      '0x5939e8bde87234c1662e2d8bd639db0fd5b7e1ad7677dd4b6b8308e5cb5c6205'
    );
    const computedMsgHash = computeHeaderAttestationMessageHash(
      21345678n,
      stateRoot,
      rustAttestationDigest
    );
    expect(bytesToHex(computedMsgHash)).toBe(
      '0x23835403888553f24ebae8af74d6dc25987bfd810f335fa051cead274e487d51'
    );

    await sim.updateEthHeader(21345678n, stateRoot, rustAttestationDigest, {
      r: 0x7f95924ae7dc5d339b8f041a1cd63e824d7c3043ace636fbc046e3b9d7fdc6a3n,
      s: 0x692e39b4c3bb8f371803edc2eb8341969b2ed786735b75207dfb7ba706ffac99n,
    });
    expect(sim.getLedger().latestBlockNumber).toBe(21345678n);
  });
});

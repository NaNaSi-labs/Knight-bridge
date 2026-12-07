import { describe, it, expect } from 'vitest';
import {
  EthBridgeSimulator,
  buildDepth4MerkleTree,
  computeNullifier,
  hexToBytes32,
  bytesToHex,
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

describe('eth_bridge.compact (Midnight Ledger 9 Simulator)', () => {
  it('anchors valid Ethereum header and rejects stale/duplicate blocks', async () => {
    const sim = await EthBridgeSimulator.create();
    const tree = buildDepth4MerkleTree(SAMPLE_ENTRIES);

    await sim.updateEthHeader(21345678n, tree.root, ATTESTATION_1);

    const state = sim.getLedger();
    expect(state.latestBlockNumber).toBe(21345678n);
    expect(state.anchoredHeaders.member(21345678n)).toBe(true);
    expect(bytesToHex(state.anchoredHeaders.lookup(21345678n))).toBe(tree.rootHex);
    expect(bytesToHex(state.headerAttestations.lookup(21345678n))).toBe(
      bytesToHex(ATTESTATION_1)
    );

    // Duplicate block must fail
    await expect(
      sim.updateEthHeader(21345678n, tree.root, ATTESTATION_1)
    ).rejects.toThrow(/Duplicate block number/);

    // Stale block (<= latestBlockNumber) must fail
    await expect(
      sim.updateEthHeader(21345670n, tree.root, ATTESTATION_1)
    ).rejects.toThrow(/Stale block number/);
  });

  it('claims private credential, publishes unlinkable nullifier, and increments count', async () => {
    const sim = await EthBridgeSimulator.create();
    const tree = buildDepth4MerkleTree(SAMPLE_ENTRIES);
    await sim.updateEthHeader(21345678n, tree.root, ATTESTATION_1);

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
    // Ensure hidden ethAddress never appears in nullifier or public state
    expect(bytesToHex(returnedNullifier)).not.toContain('2222222222');
  });

  it('rejects tampered Merkle proof paths and tampered credential balances', async () => {
    const sim = await EthBridgeSimulator.create();
    const tree = buildDepth4MerkleTree(SAMPLE_ENTRIES);
    await sim.updateEthHeader(21345678n, tree.root, ATTESTATION_1);

    // Tamper sibling 0
    const badSiblingWitness = tree.getWitness(0);
    const corrupted = new Uint8Array(badSiblingWitness.siblings[0]);
    corrupted[0] ^= 0xff;
    badSiblingWitness.siblings[0] = corrupted;

    await expect(
      sim.claimPrivateCredential(21345678n, badSiblingWitness, SECRET_SALT)
    ).rejects.toThrow(/Invalid Merkle inclusion proof/);

    // Tamper private balance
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
    await sim.updateEthHeader(21345678n, tree.root, ATTESTATION_1);

    const witness = tree.getWitness(2);
    await sim.claimPrivateCredential(21345678n, witness, SECRET_SALT);

    // Replaying same (secretSalt, blockNumber) must fail
    await expect(
      sim.claimPrivateCredential(21345678n, witness, SECRET_SALT)
    ).rejects.toThrow(/Nullifier already spent/);

    // Claiming against a newly anchored header yields a distinct unlinkable nullifier
    await sim.updateEthHeader(21345679n, tree.root, ATTESTATION_2);
    const newNullifier = await sim.claimPrivateCredential(21345679n, witness, SECRET_SALT);
    expect(await sim.isNullifierSpent(newNullifier)).toBe(true);
    expect(sim.getLedger().verifiedClaimsCount).toBe(2n);
  });
});

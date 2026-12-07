import { createHmac } from 'node:crypto';
import * as compactRuntime from '@midnightntwrk/compact-runtime';
import type { MerkleProofWitness } from '../managed/eth_bridge/contract/index.js';

export const ETH_LEAF_DOMAIN = 'knight-bridge:eth-leaf:v1';
export const NULLIFIER_DOMAIN = 'knight-bridge:nullifier:v1';
export const HEADER_ATTESTATION_DOMAIN = 'knight-bridge:eth-header:v1';
export const DEV_ATTESTER_SK_HEX =
  '0x4f3edf983ac636a65a842ce7c78d9aa706d3b113bce9c46f30d7d21715b23b1d';
const SECP256K1_N =
  0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

const bytes32Type = new compactRuntime.CompactTypeBytes(32);
const uint64Type = new compactRuntime.CompactTypeUnsignedInteger(18446744073709551615n, 8);
const pairBytes32Type = new compactRuntime.CompactTypeVector(2, bytes32Type);

const ethLeafType: compactRuntime.CompactType<{
  domain: Uint8Array;
  ethAddress: Uint8Array;
  balanceWei: bigint;
}> = {
  alignment: () =>
    bytes32Type.alignment().concat(bytes32Type.alignment()).concat(uint64Type.alignment()),
  fromValue: (v) => ({
    domain: bytes32Type.fromValue(v),
    ethAddress: bytes32Type.fromValue(v),
    balanceWei: uint64Type.fromValue(v),
  }),
  toValue: (val) =>
    bytes32Type
      .toValue(val.domain)
      .concat(bytes32Type.toValue(val.ethAddress))
      .concat(uint64Type.toValue(val.balanceWei)),
};

const nullifierPreimageType: compactRuntime.CompactType<{
  domain: Uint8Array;
  secretSalt: Uint8Array;
  blockNumber: bigint;
}> = {
  alignment: () =>
    bytes32Type.alignment().concat(bytes32Type.alignment()).concat(uint64Type.alignment()),
  fromValue: (v) => ({
    domain: bytes32Type.fromValue(v),
    secretSalt: bytes32Type.fromValue(v),
    blockNumber: uint64Type.fromValue(v),
  }),
  toValue: (val) =>
    bytes32Type
      .toValue(val.domain)
      .concat(bytes32Type.toValue(val.secretSalt))
      .concat(uint64Type.toValue(val.blockNumber)),
};

const headerAttestationMessageType: compactRuntime.CompactType<{
  domain: Uint8Array;
  blockNumber: bigint;
  stateRoot: Uint8Array;
  attestationDigest: Uint8Array;
}> = {
  alignment: () =>
    bytes32Type
      .alignment()
      .concat(uint64Type.alignment())
      .concat(bytes32Type.alignment())
      .concat(bytes32Type.alignment()),
  fromValue: (v) => ({
    domain: bytes32Type.fromValue(v),
    blockNumber: uint64Type.fromValue(v),
    stateRoot: bytes32Type.fromValue(v),
    attestationDigest: bytes32Type.fromValue(v),
  }),
  toValue: (val) =>
    bytes32Type
      .toValue(val.domain)
      .concat(uint64Type.toValue(val.blockNumber))
      .concat(bytes32Type.toValue(val.stateRoot))
      .concat(bytes32Type.toValue(val.attestationDigest)),
};

export function computeHeaderAttestationMessageHash(
  blockNumber: bigint,
  stateRoot: Uint8Array,
  attestationDigest: Uint8Array
): Uint8Array {
  return compactRuntime.keccak256(headerAttestationMessageType, {
    domain: pad32Ascii(HEADER_ATTESTATION_DOMAIN),
    blockNumber,
    stateRoot,
    attestationDigest,
  });
}

export function secp256k1PublicKeyFromSecretHex(
  skHex: string = DEV_ATTESTER_SK_HEX
): compactRuntime.Secp256k1Point {
  const sk = BigInt(skHex.startsWith('0x') ? skHex : `0x${skHex}`);
  return compactRuntime.secp256k1MulGenerator(sk);
}

/**
 * Produces a secp256k1 ECDSA `{ r, s }` signature over
 * `keccak256(HeaderAttestationMessage)` matching `prover-service` and `eth_bridge.compact`.
 */
export function signHeaderAttestation(
  blockNumber: bigint,
  stateRoot: Uint8Array,
  attestationDigest: Uint8Array,
  skHex: string = DEV_ATTESTER_SK_HEX
): { r: bigint; s: bigint } {
  const skBytes = hexToBytes32(skHex);
  const sk = BigInt('0x' + compactRuntime.toHex(skBytes)) % SECP256K1_N;
  const msgHash = computeHeaderAttestationMessageHash(blockNumber, stateRoot, attestationDigest);
  const z = BigInt('0x' + compactRuntime.toHex(msgHash)) % SECP256K1_N;

  for (let ctr = 0; ctr < 32; ctr++) {
    const nonceDigest = createHmac('sha256', skBytes)
      .update(msgHash)
      .update(Buffer.from([ctr]))
      .digest();
    const k = (BigInt('0x' + nonceDigest.toString('hex')) % (SECP256K1_N - 1n)) + 1n;
    const R = compactRuntime.secp256k1MulGenerator(k);
    const r = compactRuntime.secp256k1PointX(R) % SECP256K1_N;
    if (r === 0n) continue;
    const kInv = compactRuntime.secp256k1ScalarInv(k);
    const rx = compactRuntime.secp256k1ScalarMul(r, sk);
    const zPlusRx = compactRuntime.secp256k1ScalarAdd(z, rx);
    const s = compactRuntime.secp256k1ScalarMul(kInv, zPlusRx);
    if (s !== 0n) {
      return { r, s };
    }
  }
  throw new Error('Failed to derive non-zero secp256k1 signature');
}

export function pad32Ascii(s: string): Uint8Array {
  const bytes = new TextEncoder().encode(s);
  if (bytes.length > 32) throw new Error(`Domain string exceeds 32 bytes: ${s}`);
  const out = new Uint8Array(32);
  out.set(bytes, 0);
  return out;
}

export function hexToBytes32(hex: string): Uint8Array {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (clean.length > 64) throw new Error(`Expected <= 32 bytes hex, got ${clean.length / 2}`);
  const padded = clean.padStart(64, '0');
  return compactRuntime.fromHex(padded);
}

export function ethAddressToBytes32(ethAddr: string): Uint8Array {
  const clean = ethAddr.startsWith('0x') ? ethAddr.slice(2) : ethAddr;
  if (clean.length !== 40) {
    throw new Error(`Expected 20-byte Ethereum address hex (40 chars), got ${clean.length}`);
  }
  return hexToBytes32(clean);
}

export function bytesToHex(bytes: Uint8Array): string {
  return '0x' + compactRuntime.toHex(bytes);
}

export function computeEthLeafHash(ethAddress32: Uint8Array, balanceWei: bigint): Uint8Array {
  return compactRuntime.persistentHash(ethLeafType, {
    domain: pad32Ascii(ETH_LEAF_DOMAIN),
    ethAddress: ethAddress32,
    balanceWei,
  });
}

export function computePairHash(left: Uint8Array, right: Uint8Array): Uint8Array {
  return compactRuntime.persistentHash(pairBytes32Type, [left, right]);
}

export function computeNullifier(secretSalt: Uint8Array, blockNumber: bigint): Uint8Array {
  return compactRuntime.persistentHash(nullifierPreimageType, {
    domain: pad32Ascii(NULLIFIER_DOMAIN),
    secretSalt,
    blockNumber,
  });
}

export interface CredentialEntry {
  ethAddress: string;
  balanceWei: bigint;
}

export interface Depth4MerkleTree {
  root: Uint8Array;
  rootHex: string;
  leaves: Uint8Array[];
  getWitness(index: number): MerkleProofWitness;
}

/**
 * Builds a deterministic depth-4 (16-leaf) Compact `persistentHash` Merkle tree
 * matching `claimPrivateCredential` in `src/eth_bridge.compact`.
 */
export function buildDepth4MerkleTree(entries: CredentialEntry[]): Depth4MerkleTree {
  if (entries.length === 0 || entries.length > 16) {
    throw new Error(`Depth-4 tree supports 1..16 entries, got ${entries.length}`);
  }
  const zeroAddr = new Uint8Array(32);
  const leaves: Uint8Array[] = Array.from({ length: 16 }, (_, idx) => {
    const entry = entries[idx];
    if (!entry) return computeEthLeafHash(zeroAddr, 0n);
    return computeEthLeafHash(ethAddressToBytes32(entry.ethAddress), entry.balanceWei);
  });

  const levels: Uint8Array[][] = [leaves];
  let current = leaves;
  for (let depth = 0; depth < 4; depth++) {
    const next: Uint8Array[] = [];
    for (let i = 0; i < current.length; i += 2) {
      next.push(computePairHash(current[i], current[i + 1]));
    }
    levels.push(next);
    current = next;
  }
  const root = levels[4][0];

  return {
    root,
    rootHex: bytesToHex(root),
    leaves,
    getWitness(index: number): MerkleProofWitness {
      const entry = entries[index];
      if (!entry) throw new Error(`No credential entry at index ${index}`);
      const siblings: Uint8Array[] = [];
      const isLeft: boolean[] = [];
      let idx = index;
      for (let depth = 0; depth < 4; depth++) {
        const leftChild = idx % 2 === 0;
        const sibIdx = leftChild ? idx + 1 : idx - 1;
        siblings.push(levels[depth][sibIdx]);
        isLeft.push(leftChild);
        idx = Math.floor(idx / 2);
      }
      return {
        ethAddress: ethAddressToBytes32(entry.ethAddress),
        balanceWei: entry.balanceWei,
        siblings,
        isLeft,
      };
    },
  };
}

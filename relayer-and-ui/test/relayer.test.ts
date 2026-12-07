import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { hexToBytes32, signHeaderAttestation } from '../../contract/src/index.js';
import { KnightBridgeRelayer } from '../server/midnightRelay.js';
import { buildRelayerApp } from '../server/index.js';

describe('knight-bridge DUST Sponsor Relayer API', () => {
  let server: Server;
  let baseUrl: string;
  let merkleRoot: string;

  beforeAll(async () => {
    const relayer = await KnightBridgeRelayer.create();
    merkleRoot = relayer.getFixtureTree().rootHex;
    const app = buildRelayerApp(relayer);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('rejects unsigned or forged headers, relays signed Eth header, claims private credential, and blocks replay', async () => {
    const digest = '0x57d6a6aa0e9fb0d017309e40f2a3ce7d10faec0f5fb3a29156c690be89f8f0f0';
    const validSig = signHeaderAttestation(
      21345678n,
      hexToBytes32(merkleRoot),
      hexToBytes32(digest)
    );

    // Forged stateRoot with mismatched signature must fail with HTTP 400
    const badRes = await fetch(`${baseUrl}/api/relay/header`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        blockNumber: 21345678,
        stateRoot: '0x0000000000000000000000000000000000000000000000000000000000000001',
        attestationDigest: digest,
        attesterSignature: {
          r: `0x${validSig.r.toString(16)}`,
          s: `0x${validSig.s.toString(16)}`,
        },
      }),
    });
    expect(badRes.status).toBe(400);

    const headerRes = await fetch(`${baseUrl}/api/relay/header`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        blockNumber: 21345678,
        stateRoot: merkleRoot,
        attestationDigest: digest,
        attesterSignature: {
          r: `0x${validSig.r.toString(16)}`,
          s: `0x${validSig.s.toString(16)}`,
        },
      }),
    });
    expect(headerRes.status).toBe(200);
    const headerJson = await headerRes.json();
    expect(headerJson.txHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(headerJson.sponsorPaidDust).toBe(true);

    // Claim private credential using fixture 1
    const claimRes = await fetch(`${baseUrl}/api/relay/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        blockNumber: 21345678,
        fixtureIndex: 1,
      }),
    });
    expect(claimRes.status).toBe(200);
    const claimJson = await claimRes.json();
    expect(claimJson.verifiedClaimsCount).toBe('1');
    expect(claimJson.privateInputsExposedOnChain).toBe(false);

    // Double claim must fail with HTTP 400
    const replayRes = await fetch(`${baseUrl}/api/relay/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        blockNumber: 21345678,
        fixtureIndex: 1,
      }),
    });
    expect(replayRes.status).toBe(400);

    // Verify public ledger inspector exposes zero Eth addresses
    const ledgerRes = await fetch(`${baseUrl}/api/ledger/state`);
    expect(ledgerRes.status).toBe(200);
    const ledgerJson = await ledgerRes.json();
    expect(ledgerJson.latestBlockNumber).toBe('21345678');
    expect(ledgerJson.spentNullifiers).toContain(claimJson.nullifier);
    expect(JSON.stringify(ledgerJson)).not.toContain('2222222222');
  });
});

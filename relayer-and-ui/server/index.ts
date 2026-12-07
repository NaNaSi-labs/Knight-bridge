import express, { type Request, type Response } from 'express';
import cors from 'cors';
import {
  ETH_CREDENTIAL_FIXTURES,
  KnightBridgeRelayer,
} from './midnightRelay.js';

export function buildRelayerApp(relayer: KnightBridgeRelayer) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'knight-bridge-relayer' });
  });

  app.get('/api/credentials/fixtures', (_req: Request, res: Response) => {
    const tree = relayer.getFixtureTree();
    res.json({
      merkleRoot: tree.rootHex,
      fixtures: ETH_CREDENTIAL_FIXTURES.map((f, index) => {
        const w = tree.getWitness(index);
        return {
          ...f,
          index,
          siblings: w.siblings.map((s) => '0x' + Buffer.from(s).toString('hex')),
          isLeft: w.isLeft,
        };
      }),
    });
  });

  app.get('/api/live-eth-header', async (_req: Request, res: Response) => {
    const rpcUrl = process.env.ETH_RPC_URL ?? 'https://ethereum-rpc.publicnode.com';
    const beaconUrl =
      process.env.ETH_BEACON_API_URL ??
      'https://ethereum-beacon-api.publicnode.com/eth/v1/beacon/headers/finalized';
    try {
      const rpcRes = await fetch(rpcUrl, {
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
      if (!rpcRes.ok) {
        throw new Error(`Ethereum RPC HTTP ${rpcRes.status}`);
      }
      const rpcJson = (await rpcRes.json()) as {
        result?: { number: string; stateRoot: string; hash: string; timestamp: string };
      };
      const blk = rpcJson.result;
      if (!blk?.number || !blk?.stateRoot) {
        throw new Error('Malformed eth_getBlockByNumber response');
      }

      let syncCommitteeSlot: number | undefined;
      let bls12381SyncCommitteeRoot: string | undefined;
      try {
        const bRes = await fetch(beaconUrl, { signal: AbortSignal.timeout(3000) });
        if (bRes.ok) {
          const bJson = (await bRes.json()) as {
            data?: { root?: string; header?: { message?: { slot?: string } } };
          };
          const slotStr = bJson.data?.header?.message?.slot;
          if (slotStr) syncCommitteeSlot = Number(slotStr);
          if (bJson.data?.root) bls12381SyncCommitteeRoot = bJson.data.root;
        }
      } catch {
        // Beacon metadata is optional
      }

      res.json({
        source: 'live-ethereum-rpc',
        rpcUrl,
        blockNumber: Number(BigInt(blk.number)),
        stateRoot: blk.stateRoot,
        blockHash: blk.hash,
        timestamp: Number(BigInt(blk.timestamp)),
        syncCommitteeSlot,
        bls12381SyncCommitteeRoot,
      });
    } catch (err: any) {
      res.status(503).json({
        error: `Unable to reach live Ethereum RPC (${rpcUrl}): ${err?.message ?? String(err)}`,
      });
    }
  });

  app.get('/api/ledger/state', async (_req: Request, res: Response) => {
    try {
      const snap = await relayer.getPublicLedgerSnapshot();
      res.json(snap);
    } catch (err: any) {
      res.status(500).json({ error: err?.message ?? String(err) });
    }
  });

  app.post('/api/relay/header', async (req: Request, res: Response) => {
    try {
      const { blockNumber, stateRoot, attestationDigest, attesterSignature } = req.body ?? {};
      if (
        blockNumber === undefined ||
        !stateRoot ||
        !attestationDigest ||
        !attesterSignature?.r ||
        !attesterSignature?.s
      ) {
        res.status(400).json({
          error:
            'Required fields: blockNumber, stateRoot, attestationDigest, attesterSignature { r, s }',
        });
        return;
      }
      const receipt = await relayer.relayHeader({
        blockNumber,
        stateRoot,
        attestationDigest,
        attesterSignature,
      });
      res.json(receipt);
    } catch (err: any) {
      res.status(400).json({ error: err?.message ?? String(err) });
    }
  });

  app.post('/api/relay/claim', async (req: Request, res: Response) => {
    try {
      const { blockNumber, fixtureIndex, secretSalt, merkleProofWitness } = req.body ?? {};
      if (blockNumber === undefined) {
        res.status(400).json({ error: 'Required field: blockNumber' });
        return;
      }
      const receipt = await relayer.relayClaim({
        blockNumber,
        fixtureIndex,
        secretSalt,
        merkleProofWitness,
      });
      res.json(receipt);
    } catch (err: any) {
      res.status(400).json({ error: err?.message ?? String(err) });
    }
  });

  return app;
}

const isEntrypoint =
  process.argv[1] &&
  (process.argv[1].endsWith('server/index.ts') || process.argv[1].endsWith('server/index.js'));

if (isEntrypoint) {
  const port = Number(process.env.PORT ?? 3002);
  KnightBridgeRelayer.create()
    .then((relayer) => {
      const app = buildRelayerApp(relayer);
      app.listen(port, '127.0.0.1', () => {
        console.log(`knight-bridge DUST sponsor relayer listening on http://127.0.0.1:${port}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start knight-bridge relayer:', err);
      process.exit(1);
    });
}

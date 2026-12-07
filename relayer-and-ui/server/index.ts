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

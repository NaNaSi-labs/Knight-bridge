import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as midnightJs from '@midnightntwrk/midnight-js';
import { deployContract } from '@midnightntwrk/midnight-js-contracts';
import {
  createLedger9MidnightProvider,
  createLedger9WalletProvider,
} from '@midnightntwrk/midnight-js-types';
import { httpClientProofProvider } from '@midnightntwrk/midnight-js-http-client-proof-provider';
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { levelPrivateStateProvider } from '@midnightntwrk/midnight-js-level-private-state-provider';
import { NodeZkConfigProvider } from '@midnightntwrk/midnight-js-node-zk-config-provider';
import { WalletFacade } from '@midnightntwrk/wallet-sdk-facade';
import { HDWallet, Roles } from '@midnightntwrk/wallet-sdk-hd';
import { Contract } from '../managed/eth_bridge/contract/index.js';
import {
  DEV_ATTESTER_SK_HEX,
  secp256k1PublicKeyFromSecretHex,
} from '../src/merkle.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Deploys `eth_bridge.compact` to Midnight Preprod (Ledger 9) using a funded `SPONSOR_SEED`
 * and local/remote proof server (`http://localhost:6300`).
 */
async function main() {
  const seedHex = process.env.SPONSOR_SEED;
  if (!seedHex) {
    throw new Error('Missing SPONSOR_SEED (64-char hex seed for Midnight Preprod DUST/NIGHT)');
  }

  const indexerHttp =
    process.env.MIDNIGHT_INDEXER_URL ?? 'https://indexer.preprod.midnight.network/api/v3/graphql';
  const indexerWs =
    process.env.MIDNIGHT_INDEXER_WS ?? 'wss://indexer.preprod.midnight.network/api/v3/graphql/ws';
  const proofServerUrl = process.env.MIDNIGHT_PROOF_SERVER_URL ?? 'http://localhost:6300';
  const nodeUrl = process.env.MIDNIGHT_NODE_URL ?? 'https://rpc.preprod.midnight.network';
  const privatePassword = process.env.PRIVATE_STATE_PASSWORD ?? 'knight-bridge-dev-password-16ch!';
  const zkAssetsDir = resolve(__dirname, '../managed/eth_bridge');

  const seed = Uint8Array.from(Buffer.from(seedHex.replace(/^0x/, ''), 'hex'));
  const hd = HDWallet.fromSeed(seed);
  if (hd.type !== 'seedOk') {
    throw new Error('Invalid SPONSOR_SEED bytes');
  }
  const derived = hd.hdWallet.selectAccount(0).selectRoles([Roles.NightExternal, Roles.Dust]).deriveKeysAt(0);
  if (derived.type !== 'keysDerived') {
    throw new Error('Failed to derive Midnight HD keys');
  }

  const config = WalletFacade.resolveConfiguration({
    networkId: 'preprod',
    indexerClientConnection: { indexerHttpUrl: indexerHttp, indexerWsUrl: indexerWs },
    provingServerUrl: new URL(proofServerUrl),
    relayURL: new URL(nodeUrl),
  } as any);

  const wallet = await (WalletFacade as any).init({
    configuration: config,
    seed,
  });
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
    accountId: 'knight-bridge-deployer',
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

  const attesterPk = process.env.PROVER_ATTESTER_PK_X && process.env.PROVER_ATTESTER_PK_Y
    ? {
        x: BigInt(process.env.PROVER_ATTESTER_PK_X),
        y: BigInt(process.env.PROVER_ATTESTER_PK_Y),
        identity: false,
      }
    : secp256k1PublicKeyFromSecretHex(process.env.PROVER_ATTESTER_SK ?? DEV_ATTESTER_SK_HEX);

  const deployed = await deployContract(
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
      args: [attesterPk],
      privateStateId: 'knight-bridge-state',
      initialPrivateState: {},
    } as any
  );

  const address = deployed.deployTxData.public.contractAddress;
  const txId = deployed.deployTxData.public.txId;
  const outPath = resolve(__dirname, '../deployed-contract.json');
  writeFileSync(
    outPath,
    JSON.stringify({ network: 'preprod', contractAddress: address, txId, deployedAt: new Date().toISOString() }, null, 2)
  );
  console.log(`Deployed knight-bridge eth_bridge to Midnight Preprod:`);
  console.log(`  Contract Address: ${address}`);
  console.log(`  Deploy Tx ID:     ${txId}`);
  console.log(`  Saved metadata:   ${outPath}`);
}

main().catch((err) => {
  console.error('deploy-preprod failed:', err);
  process.exit(1);
});

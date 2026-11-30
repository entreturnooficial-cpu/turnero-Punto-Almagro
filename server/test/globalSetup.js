import { MongoMemoryReplSet } from 'mongodb-memory-server';

// Replica set de un nodo: las transacciones de MongoDB lo necesitan (igual que Atlas).
let replSet;

export async function setup({ provide }) {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  provide('mongoUri', replSet.getUri('turnero-test'));
}

export async function teardown() {
  await replSet?.stop();
}

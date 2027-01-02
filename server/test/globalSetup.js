import { MongoMemoryReplSet } from 'mongodb-memory-server';

// Replica set de un nodo: las transacciones de MongoDB lo necesitan (igual que Atlas). Sin el borrado solo de lo que venció:
// va con la hora de verdad y las pruebas, con una fija (FIXED_NOW), así que cada tanto borraba algo recién guardado.
const args = ['--setParameter', 'ttlMonitorEnabled=false'];
let replSet;

export async function setup({ provide }) {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger', args } });
  provide('mongoUri', replSet.getUri('turnero-test'));
}

export async function teardown() {
  await replSet?.stop();
}

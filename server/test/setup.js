import { beforeAll, afterAll, beforeEach, inject } from 'vitest';
import mongoose from 'mongoose';
import { connectDb, disconnectDb, initModels } from '../src/db/index.js';
import { removeUploadDirs } from './helpers.js';

beforeAll(async () => {
  await connectDb(inject('mongoUri'));
  await initModels();
});

beforeEach(async () => {
  const { collections } = mongoose.connection;
  await Promise.all(Object.values(collections).map((c) => c.deleteMany({})));
});

afterAll(async () => {
  removeUploadDirs();
  await disconnectDb();
});

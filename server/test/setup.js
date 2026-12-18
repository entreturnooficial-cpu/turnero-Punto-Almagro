import { beforeAll, afterAll, beforeEach, inject } from 'vitest';
import mongoose from 'mongoose';
import { connectDb, disconnectDb, initModels } from '../src/db/index.js';
import { removeUploadDirs, DEFAULT_SITE } from './helpers.js';
import { Site } from '../src/DAO/mongo/models/index.js';
import { setDefaultSite } from '../src/utils/site-context.util.js';

beforeAll(async () => {
  await connectDb(inject('mongoUri'));
  await initModels();
});

beforeEach(async () => {
  const { collections } = mongoose.connection;
  await Promise.all(Object.values(collections).map((c) => c.deleteMany({})));
  // Todo lo que una prueba haga sin decir otra cosa pasa en este consultorio.
  await Site.create(DEFAULT_SITE);
  setDefaultSite(DEFAULT_SITE);
});

afterAll(async () => {
  removeUploadDirs();
  await disconnectDb();
});

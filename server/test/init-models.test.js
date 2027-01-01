import { describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import { initModels } from '../src/db/index.js';
import { Refund } from '../src/DAO/mongo/models/index.js';

describe('arranque: los índices de la base', () => {
  it('si ya hay datos repetidos, lo deja en el registro y arranca igual', async () => {
    const twice = {
      tenant: new mongoose.Types.ObjectId(),
      amount: 1,
      reason: 'sobrante',
      method: 'mp',
      mpPaymentId: '77',
    };
    const unique = 'mpPaymentId_1';
    await Refund.collection.dropIndex(unique);
    await Refund.collection.insertMany([{ ...twice }, { ...twice }]);
    vi.spyOn(Refund, 'init').mockImplementation(() => Refund.ensureIndexes());
    const logger = { error: vi.fn() };
    await initModels(logger);
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'Refund' }),
      expect.stringMatching(/datos repetidos/),
    );
    vi.restoreAllMocks();
    await Refund.deleteMany({});
    await Refund.ensureIndexes();
  });
});

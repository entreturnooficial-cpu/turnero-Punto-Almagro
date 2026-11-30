import { Box } from './models/box.model.js';

class BoxMongoDao {
  findAll({ includeInactive = false } = {}) {
    return Box.find(includeInactive ? {} : { active: true }).sort({ order: 1, name: 1 });
  }

  findById(id) {
    return Box.findById(id);
  }

  async nextOrder() {
    const last = await Box.findOne().sort({ order: -1 });
    return (last?.order ?? 0) + 1;
  }

  create(data) {
    return Box.create(data);
  }

  update(id, patch) {
    return Box.findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after', runValidators: true });
  }

  deleteById(id) {
    return Box.deleteOne({ _id: id });
  }
}

export const boxDao = new BoxMongoDao();

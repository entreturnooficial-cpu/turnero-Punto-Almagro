import { api } from '../../../shared/api/client.js';

export const boxesApi = {
  list: () => api.get('/boxes').then((r) => r.boxes),
};

export const adminBoxesApi = {
  update: (id, patch) => api.patch(`/boxes/${id}`, patch).then((r) => r.box),
};

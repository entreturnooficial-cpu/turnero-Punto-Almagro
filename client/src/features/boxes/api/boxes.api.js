import { api } from '../../../shared/api/client.js';

export const boxesApi = {
  list: () => api.get('/boxes').then((r) => r.boxes),
};

export const adminBoxesApi = {
  create: (data) => api.post('/boxes', data).then((r) => r.box),
  remove: (id) => api.delete(`/boxes/${id}`),
  update: (id, patch) => api.patch(`/boxes/${id}`, patch).then((r) => r.box),
};

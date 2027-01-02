import { api } from '../../../shared/api/client.js';

export const authApi = {
  /** signal: al salir o entrar se corta. Si no, su respuesta podía llegar después, con la cookie renovada de quien salió. */
  session: ({ signal } = {}) => api.get('/auth/session', { signal }).then((r) => r.user),
  login: (data) => api.post('/auth/login', data).then((r) => r.user),
  register: (data) => api.post('/auth/register', data),
  confirm: (token) => api.post('/auth/confirm', { token }).then((r) => r.user),
  resend: (email) => api.post('/auth/resend-confirmation', { email }),
  acceptPrivacy: (data) => api.post('/auth/privacy', data),
  signupInfo: () => api.get('/public/signup'),
  privacy: () => api.get('/public/privacy'),
  logout: () => api.post('/auth/logout'),
  forgot: (email) => api.post('/auth/forgot', { email }),
  reset: (data) => api.post('/auth/reset', data).then((r) => r.user),
  /** Lo que cambia la profesional de su cuenta: { phone?, address? }. */
  updateMe: (patch) => api.patch('/auth/me', patch).then((r) => r.user),
  /** { current, password } */
  changePassword: (data) => api.post('/auth/password', data).then((r) => r.user),
};

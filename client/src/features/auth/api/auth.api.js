import { api } from '../../../shared/api/client.js';

export const authApi = {
  session: () => api.get('/auth/session').then((r) => r.user),
  login: (data) => api.post('/auth/login', data).then((r) => r.user),
  enter: (pass) => api.post('/auth/pass', { pass }).then((r) => r.user),
  register: (data) => api.post('/auth/register', data),
  confirm: (token) => api.post('/auth/confirm', { token }).then((r) => r.user),
  resend: (email) => api.post('/auth/resend-confirmation', { email }),
  acceptPrivacy: (data) => api.post('/auth/privacy', data),
  signupInfo: () => api.get('/public/signup'),
  privacy: () => api.get('/public/privacy'),
  logout: () => api.post('/auth/logout'),
  forgot: (email) => api.post('/auth/forgot', { email }),
  reset: (data) => api.post('/auth/reset', data).then((r) => r.user),
};

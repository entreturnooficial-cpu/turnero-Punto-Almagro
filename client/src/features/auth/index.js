/* API pública de la feature auth: lo que otras partes de la app pueden usar. */
export {
  useSession,
  useLogin,
  useRegister,
  useLogout,
  useForgotPassword,
  useResetPassword,
  SESSION_KEY,
} from './hooks/useSession.js';
export { AccountMenu } from './components/AccountMenu.jsx';
export { AuthLayout } from './components/AuthLayout.jsx';
export { LoginPage } from './pages/LoginPage.jsx';
export { RegisterPage } from './pages/RegisterPage.jsx';
export { ForgotPasswordPage } from './pages/ForgotPasswordPage.jsx';
export { ResetPasswordPage } from './pages/ResetPasswordPage.jsx';
export { AccountStatusPage } from './pages/AccountStatusPage.jsx';
export { ConfirmEmailPage } from './pages/ConfirmEmailPage.jsx';
export { PrivacyPage } from './pages/PrivacyPage.jsx';
export { PrivacyDialog, PrivacyText } from './components/PrivacyNotice.jsx';
export { usePrivacy } from './hooks/usePrivacy.js';
export { isValidCuit, formatCuit, IVA_OPTIONS } from './utils/cuit.js';
export { phoneProblem } from './utils/forms.js';
export { authApi } from './api/auth.api.js';

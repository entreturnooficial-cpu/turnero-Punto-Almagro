/* API pública de la feature settings (ajustes del consultorio). */
export { useSettings, SETTINGS_KEY } from './hooks/useSettings.js';
export { machinePrice, quote, priceForBox, priceRangeText, policyLines, termsList } from './utils/pricing.js';
export { SettingsPage } from './pages/SettingsPage.jsx';
export { catalogApi } from './api/catalog.api.js';

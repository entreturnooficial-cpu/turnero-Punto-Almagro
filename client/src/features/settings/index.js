/* API pública de la feature settings (ajustes del consultorio). */
export { useSettings, SETTINGS_KEY } from './hooks/useSettings.js';
export { depositRule, quote, priceForBox, priceRangeText, policyLines, termsList } from './utils/pricing.js';
export { isRented, machineLabel, rentalPrice } from './utils/machines.js';
export { isAmount, parseAmount } from './utils/amount.js';
export { SettingsPage } from './pages/SettingsPage.jsx';
export { MpNotice } from './components/MpNotice.jsx';
export { catalogApi } from './api/catalog.api.js';

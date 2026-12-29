/* API pública de la feature agenda (agenda por día, semana y mes, lista de espera y herramientas de la administradora). */
import './styles/agenda.css';
import './styles/admin-agenda.css';
import './styles/views.css';

export { TenantAgendaPage } from './pages/TenantAgendaPage.jsx';
export { AdminAgendaPage } from './pages/AdminAgendaPage.jsx';
export { DayCalendar, Legend } from './components/DayCalendar.jsx';
export { useDayNav } from './hooks/useDayNav.js';
export { useWeekAgenda, useSlotStates, slotState, AGENDA_KEY } from './hooks/useAgenda.js';

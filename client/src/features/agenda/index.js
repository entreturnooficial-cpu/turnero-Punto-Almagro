/* API pública de la feature agenda (agenda por día, semana y mes, lista de espera y herramientas de la administradora). */
import './styles/agenda.css';
import './styles/admin-agenda.css';
import './styles/views.css';
import './styles/doors.css';
import './styles/room.css';

export { TenantBoxesPage, AdminBoxesPage } from './pages/BoxesPage.jsx';
export { TenantAgendaPage } from './pages/TenantAgendaPage.jsx';
export { AdminAgendaPage } from './pages/AdminAgendaPage.jsx';
export { useSlotStates, slotState, AGENDA_KEY } from './hooks/useAgenda.js';

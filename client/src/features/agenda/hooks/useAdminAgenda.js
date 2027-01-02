import { useMutation } from '@tanstack/react-query';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { adminAgendaApi } from '../api/admin-agenda.api.js';

/**
 * Después se trae todo de nuevo, también si falla: suele ser porque lo que se tocó ya no estaba o lo acaban de reservar. No
 * se lo espera: su ventana no se cierra hasta que se guardó, y con poca señal quedaba trabada.
 */
function useAdminMutation(mutationFn) {
  const refresh = useRefreshAll();
  const reload = () => void refresh();
  return useMutation({ mutationFn, onSuccess: reload, onError: reload });
}

export const useAddBlock = () => useAdminMutation(adminAgendaApi.addBlock);
export const useRemoveBlock = () =>
  useAdminMutation(({ id, undo, scope, date }) => adminAgendaApi.removeBlock(id, { undo, scope, date }));
export const useBlockDayAgain = () =>
  useAdminMutation(({ id, date }) => adminAgendaApi.blockDayAgain(id, date));
export const useAddWindow = () => useAdminMutation(adminAgendaApi.addWindow);
export const useRemoveWindow = () => useAdminMutation(adminAgendaApi.removeWindow);
/** Su ventana no se cierra hasta que se guardó: tampoco se espera a que se traiga todo, que con poca señal la trababa. */
export function useAdminBook() {
  const refresh = useRefreshAll();
  const reload = () => void refresh();
  return useMutation({ mutationFn: adminAgendaApi.adminBook, onSuccess: reload, onError: reload });
}

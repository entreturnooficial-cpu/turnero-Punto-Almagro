import { useMutation } from '@tanstack/react-query';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { adminAgendaApi } from '../api/admin-agenda.api.js';

/**
 * Si falla, la agenda también se trae de nuevo: suele ser porque lo que se tocó ya no estaba o lo acaban de reservar. No
 * se la espera, así el error se dice enseguida.
 */
function useAdminMutation(mutationFn) {
  const refresh = useRefreshAll();
  return useMutation({ mutationFn, onSuccess: refresh, onError: () => void refresh() });
}

export const useAddBlock = () => useAdminMutation(adminAgendaApi.addBlock);
export const useRemoveBlock = () =>
  useAdminMutation(({ id, undo, scope, date }) => adminAgendaApi.removeBlock(id, { undo, scope, date }));
export const useBlockDayAgain = () =>
  useAdminMutation(({ id, date }) => adminAgendaApi.blockDayAgain(id, date));
export const useAddWindow = () => useAdminMutation(adminAgendaApi.addWindow);
export const useRemoveWindow = () => useAdminMutation(adminAgendaApi.removeWindow);
export const useAdminBook = () => useAdminMutation(adminAgendaApi.adminBook);

import { useMutation } from '@tanstack/react-query';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { adminAgendaApi } from '../api/admin-agenda.api.js';

function useAdminMutation(mutationFn) {
  const refresh = useRefreshAll();
  return useMutation({ mutationFn, onSuccess: refresh });
}

export const useAddBlock = () => useAdminMutation(adminAgendaApi.addBlock);
export const useRemoveBlock = () =>
  useAdminMutation(({ id, undo, scope, date }) => adminAgendaApi.removeBlock(id, { undo, scope, date }));
export const useAddWindow = () => useAdminMutation(adminAgendaApi.addWindow);
export const useRemoveWindow = () => useAdminMutation(adminAgendaApi.removeWindow);
export const useAdminBook = () => useAdminMutation(adminAgendaApi.adminBook);

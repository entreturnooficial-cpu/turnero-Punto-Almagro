import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { notificationsApi } from '../api/notifications.api.js';

export const NOTIFICATIONS_KEY = ['notifications'];

/** Avisos de la campanita. Se revisan cada minuto para que el contador esté al día. */
export function useInbox() {
  return useQuery({ queryKey: NOTIFICATIONS_KEY, queryFn: notificationsApi.inbox, refetchInterval: 60_000 });
}

/** Marca todo como leído. El contador baja enseguida, sin esperar a la API. */
export function useMarkAllRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: notificationsApi.markAllRead,
    onMutate: () =>
      qc.setQueryData(NOTIFICATIONS_KEY, (old) =>
        old
          ? { ...old, unread: 0, notifications: old.notifications.map((n) => ({ ...n, read: true })) }
          : old,
      ),
    onSettled: () => qc.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
  });
}

export function useEmails({ enabled }) {
  return useQuery({ queryKey: ['emails'], queryFn: () => notificationsApi.emails(), enabled });
}

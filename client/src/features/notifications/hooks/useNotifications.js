import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { notificationsApi } from '../api/notifications.api.js';

export const NOTIFICATIONS_KEY = ['notifications'];

/** Avisos de la campanita. Se revisan cada minuto para que el contador esté al día. */
export function useInbox() {
  return useQuery({ queryKey: NOTIFICATIONS_KEY, queryFn: notificationsApi.inbox, refetchInterval: 60_000 });
}

/** Marca como leídos los que se mostraron, hasta el de esa hora (until). El contador baja enseguida, sin esperar a la API. */
export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: notificationsApi.markRead,
    onMutate: (until) =>
      qc.setQueryData(NOTIFICATIONS_KEY, (old) => {
        if (!old) return old;
        const notifications = old.notifications.map((n) => (n.createdAt <= until ? { ...n, read: true } : n));
        return { unread: notifications.filter((n) => !n.read).length, notifications };
      }),
    onSettled: () => qc.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
  });
}

export function useEmails({ enabled }) {
  return useQuery({ queryKey: ['emails'], queryFn: () => notificationsApi.emails(), enabled });
}

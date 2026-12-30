import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';
import { ToastProvider } from '../shared/ui/Toast.jsx';
import { queryClient } from './queryClient.js';
import { router } from './router.jsx';
import { Branding } from './Branding.jsx';

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <Branding>
          <RouterProvider router={router} />
        </Branding>
      </ToastProvider>
    </QueryClientProvider>
  );
}

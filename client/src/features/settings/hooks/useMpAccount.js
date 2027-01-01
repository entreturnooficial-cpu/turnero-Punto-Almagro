import { useQuery } from '@tanstack/react-query';
import { mpAccountApi } from '../api/mp-account.api.js';

export const MP_ACCOUNT_KEY = ['mp-account'];

/** La cuenta de Mercado Pago del consultorio. canCharge false: así como está no se puede cobrar y nadie puede reservar. */
export function useMpAccount() {
  return useQuery({ queryKey: MP_ACCOUNT_KEY, queryFn: mpAccountApi.status });
}

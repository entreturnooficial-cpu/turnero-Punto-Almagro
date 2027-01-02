export const CHECKOUT_KINDS = ['reserva', 'saldo', 'maquina'];
export const CHECKOUT_STATUS = [
  'abierto',
  'aprobado',
  'sin_turno',
  'sin_maquina',
  'saldo_de_mas',
  'monto_incorrecto',
];
export const PAYMENT_KINDS = ['sena', 'total', 'saldo', 'maquina'];
/** anulado: lo que se había anotado en un turno que se cargó por error y se sacó. No cuenta para nada. */
export const PAYMENT_STATUS = ['aprobado', 'anulado'];
/** Tamaño máximo de una foto (boxes y máquinas). */
export const MAX_UPLOAD_MB = 5;
/** Saldos que la administradora puede registrar juntos. */
export const MAX_BALANCES = 50;

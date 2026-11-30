/** Sale de la app hacia otra dirección (por ejemplo, Mercado Pago). Separado para poder simularlo en los tests. */
export function leavePage(url) {
  window.location.assign(url);
}

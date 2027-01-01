/**
 * Sale de la app hacia otra dirección (por ejemplo, Mercado Pago). Separado para poder simularlo en los tests.
 * Al volver con «atrás», muchos celulares muestran la página congelada como estaba al irse: con «Te llevamos a Mercado
 * Pago…» y sin cómo cerrarlo. Por eso, si vuelve así, se abre de nuevo (en back, si viene).
 */
export function leavePage(url, { back } = {}) {
  window.onpageshow = (e) => {
    if (!e.persisted) return;
    if (back) window.location.replace(back);
    else window.location.reload();
  };
  window.location.assign(url);
}

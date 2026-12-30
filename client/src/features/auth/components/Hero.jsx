/**
 * El lado izquierdo de las pantallas de entrada (arriba, en el celular). Si la administradora subió una foto, va sola,
 * recortada a esa medida; si no, el color con la presentación.
 */
export function Hero({ photo = '', children }) {
  if (photo) {
    return (
      <section className="auth-hero con-foto">
        <img className="hero-foto" src={photo} alt="Punto Almagro" />
      </section>
    );
  }
  return (
    <section className="auth-hero">
      <div className="auth-hero-inner">{children}</div>
    </section>
  );
}

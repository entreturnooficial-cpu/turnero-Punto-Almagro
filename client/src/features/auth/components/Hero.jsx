/**
 * El lado izquierdo de las pantallas de entrada (arriba, en el celular). Si el consultorio subió una foto, va sola,
 * recortada a esa medida; si no, el color con la presentación.
 */
export function Hero({ photo = '', name = '', hidden = false, children }) {
  if (photo) {
    return (
      <section className="auth-hero con-foto">
        <img className="hero-foto" src={photo} alt={name} />
      </section>
    );
  }
  return (
    <section className="auth-hero">
      <div className="auth-hero-inner" style={hidden ? { visibility: 'hidden' } : undefined}>
        {children}
      </div>
    </section>
  );
}

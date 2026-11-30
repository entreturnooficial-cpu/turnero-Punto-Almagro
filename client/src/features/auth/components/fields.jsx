import { useId, useState } from 'react';

/** Campo de texto con su etiqueta. */
export function Field({ label, hint, ...input }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="text" {...input} />
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}

/** Contraseña con botón para mostrarla u ocultarla. */
export function PasswordField({ label = 'Contraseña', hint, ...input }) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="pass-field">
        <input id={id} type={visible ? 'text' : 'password'} {...input} />
        <button
          type="button"
          className="pass-toggle"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          aria-pressed={visible}
        >
          {visible ? 'Ocultar' : 'Mostrar'}
        </button>
      </div>
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}

export { FormError } from '../../../shared/ui/feedback.jsx';

/** Botón de enviar con indicador de carga. */
export function SubmitButton({ busy, children }) {
  return (
    <button className="btn btn-primary btn-block btn-lg" type="submit" disabled={busy}>
      {busy && <span className="spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}

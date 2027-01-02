import { useId, useState } from 'react';

/** Campo de texto con su etiqueta. */
export function Field({ label, hint, ...input }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="text" aria-describedby={hint && `${id}-hint`} {...input} />
      {hint && (
        <span id={`${id}-hint`} className="field-hint">
          {hint}
        </span>
      )}
    </div>
  );
}

/**
 * Contraseña con botón para mostrarla u ocultarla. A la vista es un texto como cualquiera: que el teclado no la corrija ni le
 * ponga mayúscula (después no podría entrar), y que no la lea el corrector del navegador.
 */
export function PasswordField({ label = 'Contraseña', hint, ...input }) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="pass-field">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby={hint && `${id}-hint`}
          {...input}
        />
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
      {hint && (
        <span id={`${id}-hint`} className="field-hint">
          {hint}
        </span>
      )}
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

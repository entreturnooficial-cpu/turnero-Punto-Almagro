import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ConfirmDialog } from '../../../shared/ui/Modal.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { ErrorState, FormError, Spinner } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { leavePage } from '../../../shared/utils/leavePage.js';
import { mpAccountApi } from '../api/mp-account.api.js';
import { MP_ACCOUNT_KEY, useMpAccount } from '../hooks/useMpAccount.js';
import './mp-notice.css';

/**
 * Ajustes → Mercado Pago: la administradora conecta SU cuenta (la plata de las reservas entra
 * directo ahí). Mercado Pago vuelve a /admin/ajustes?mp=conectada (o ?mp=error&motivo=…).
 */
export function MpAccountPanel() {
  const qc = useQueryClient();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [confirmOff, setConfirmOff] = useState(false);
  const status = useMpAccount();
  const connect = useMutation({ mutationFn: mpAccountApi.connect, onSuccess: (url) => leavePage(url) });
  const disconnect = useMutation({
    mutationFn: mpAccountApi.disconnect,
    onSuccess: () => {
      setConfirmOff(false);
      qc.invalidateQueries({ queryKey: MP_ACCOUNT_KEY });
      toast('Desconectaste tu Mercado Pago.');
    },
  });

  // Vuelta de Mercado Pago: avisa cómo salió y limpia la dirección.
  const back = params.get('mp');
  useEffect(() => {
    if (!back) return;
    if (back === 'conectada') toast('Listo: tu Mercado Pago quedó conectado.');
    else toast(params.get('motivo') || 'No se pudo conectar Mercado Pago.', { kind: 'error' });
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.delete('mp');
        next.delete('motivo');
        return next;
      },
      { replace: true },
    );
  }, [back, params, setParams, toast]);

  const s = status.data;
  const acc = s?.account;
  const connectButton = (label) => (
    <button
      type="button"
      className="btn btn-primary"
      onClick={() => connect.mutate()}
      disabled={!s?.canConnect || connect.isPending}
    >
      {connect.isPending ? <span className="spinner" aria-hidden="true" /> : <Icon name="card" size={18} />}
      {label}
    </button>
  );

  return (
    <section
      className={`panel mp-panel${s?.canCharge === false ? ' is-off' : ''}`}
      aria-labelledby="mp-title"
    >
      <h2 className="card-title" id="mp-title">
        Mercado Pago
      </h2>
      {status.isPending && <Spinner label="Revisando la cuenta de Mercado Pago…" />}
      {status.error && <ErrorState error={status.error} onRetry={status.refetch} />}
      {s && (
        <>
          {s.status === 'sin_conectar' && (
            <>
              {s.canCharge === false && (
                <p className="mp-account">
                  <span className="badge danger">Sin conectar</span>
                  <strong>Hasta que la conectes, nadie puede reservar.</strong>
                </p>
              )}
              <p>
                Conectá tu cuenta de Mercado Pago para cobrar las reservas. La plata entra directo en tu
                cuenta: el sistema no la toca ni cobra comisión.
              </p>
              {s.mode === 'token_servidor' && (
                <p className="small muted">
                  Mientras tanto, se cobra con la cuenta configurada en el servidor.
                </p>
              )}
              <div className="mp-actions">{connectButton('Conectar mi Mercado Pago')}</div>
            </>
          )}

          {s.status === 'conectada' && acc && (
            <>
              <p className="mp-account">
                <span className="badge ok">Conectada</span>
                <strong>{acc.name}</strong>
                {acc.email && <span className="muted small">{acc.email}</span>}
              </p>
              {acc.simulated && (
                <p className="small muted">
                  Es una cuenta de prueba: todavía no hay una aplicación de Mercado Pago configurada, así que
                  los pagos siguen siendo de prueba.
                </p>
              )}
              {!acc.simulated && acc.liveMode === false && (
                <p className="small muted">
                  Es una cuenta de prueba de Mercado Pago: los pagos no son de verdad.
                </p>
              )}
              <div className="mp-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => connect.mutate()}
                  disabled={!s.canConnect || connect.isPending}
                >
                  Cambiar de cuenta
                </button>
                <button
                  type="button"
                  className="btn btn-danger-ghost"
                  onClick={() => {
                    disconnect.reset(); // sin el «no se puede» de la vez anterior
                    setConfirmOff(true);
                  }}
                >
                  Desconectar
                </button>
              </div>
            </>
          )}

          {s.status === 'caida' && (
            <>
              <p className="mp-account">
                <span className="badge danger">Hay que volver a conectarla</span>
                {acc?.name && <strong>{acc.name}</strong>}
              </p>
              <p>
                Mercado Pago dejó de aceptar la conexión (por ejemplo, porque se quitó el permiso a la
                aplicación). Hasta que la vuelvas a conectar, nadie puede reservar ni salen las devoluciones.
              </p>
              <div className="mp-actions">{connectButton('Volver a conectar')}</div>
            </>
          )}

          {!s.canConnect && s.status !== 'conectada' && (
            <p className="small muted">Falta configurar la aplicación de Mercado Pago en el servidor.</p>
          )}
          <FormError>{connect.error?.message}</FormError>
        </>
      )}

      <ConfirmDialog
        open={confirmOff}
        title="Desconectar Mercado Pago"
        okLabel="Desconectar"
        danger
        busy={disconnect.isPending}
        onOk={() => disconnect.mutate()}
        onClose={() => setConfirmOff(false)}
      >
        <div className="stack">
          <p>Nadie va a poder reservar ni pagar un saldo hasta que conectes una cuenta de nuevo.</p>
          <p>
            Tampoco van a salir las devoluciones de lo que ya te pagaron: para eso hay que volver a conectar
            esta misma cuenta.
          </p>
          <FormError>{disconnect.error?.message}</FormError>
        </div>
      </ConfirmDialog>
    </section>
  );
}

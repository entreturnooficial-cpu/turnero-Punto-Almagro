import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { EmptyState, ErrorState, PageLoader } from '../../../shared/ui/feedback.jsx';
import { money } from '../../../shared/utils/format.js';
import { catalogApi } from '../../settings/index.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';

/**
 * Máquinas: los equipos que se pueden sumar a la reserva de un box, con foto, para qué sirven y
 * cuánto salen por hora. Se actualiza sola con las que el consultorio carga en Ajustes.
 */
export function MachinesPage() {
  useTitle('Máquinas');
  const machines = useQuery({ queryKey: ['machines'], queryFn: catalogApi.machines });
  const active = (machines.data ?? []).filter((m) => m.active !== false);

  return (
    <>
      <section className="page-head">
        <div>
          <h1>Máquinas para alquilar</h1>
          <p className="muted">Las sumás al reservar un box: se cobran por hora, aparte del box.</p>
        </div>
      </section>

      {machines.isPending && <PageLoader />}
      {machines.error && <ErrorState error={machines.error} onRetry={machines.refetch} />}
      {machines.data &&
        (active.length === 0 ? (
          <EmptyState>Todavía no hay máquinas para alquilar.</EmptyState>
        ) : (
          <>
            <div className="info-grid">
              {active.map((m) => (
                <article key={m.id} className="info-box">
                  {m.hasPhoto && (
                    <img
                      className="info-photo"
                      src={catalogApi.photoUrl('machines', m.id)}
                      alt={`Foto de ${m.name}`}
                    />
                  )}
                  <h2>{m.name}</h2>
                  <p className="small">{money(m.pricePerHour)} la hora</p>
                  {m.desc && <p className="muted small">{m.desc}</p>}
                </article>
              ))}
            </div>
            <p className="muted small machines-how">
              Para sumar una: en «Reservar» tocá un horario libre y elegila en «¿Sumás alguna máquina?». Si ya
              está ocupada en ese horario, te avisa.
            </p>
            <Link className="btn btn-primary" to="/agenda">
              Reservar un box
            </Link>
          </>
        ))}
    </>
  );
}

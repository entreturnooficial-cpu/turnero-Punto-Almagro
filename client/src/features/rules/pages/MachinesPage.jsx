import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { EmptyState, ErrorState, PageLoader } from '../../../shared/ui/feedback.jsx';
import { money } from '../../../shared/utils/format.js';
import { catalogApi } from '../../settings/index.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';
import { RentMachineDialog } from '../components/RentMachineDialog.jsx';

/**
 * Máquinas: los equipos para usar durante un turno, con foto, para qué sirven y cuánto salen por hora.
 * Desde acá se alquilan por las horas que hagan falta. Se actualiza sola con las que el consultorio
 * carga en Ajustes.
 */
export function MachinesPage() {
  useTitle('Máquinas');
  const machines = useQuery({ queryKey: ['machines'], queryFn: catalogApi.machines });
  const active = (machines.data ?? []).filter((m) => m.active !== false);
  const [renting, setRenting] = useState(null); // la máquina que se está alquilando

  return (
    <>
      <section className="page-head">
        <div>
          <h1>Máquinas para alquilar</h1>
          <p className="muted">
            Se usan en el box, durante tu turno, y pagás solo las horas que las necesitás.
          </p>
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
                  {m.pricePerHour > 0 && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      aria-label={`Alquilar ${m.name}`}
                      onClick={() => setRenting(m)}
                    >
                      Alquilar
                    </button>
                  )}
                </article>
              ))}
            </div>
            <p className="muted small machines-how">
              Primero reservá el box; después elegí acá en qué turno la usás y a qué hora. Si la necesitás
              todo el turno, también la podés sumar al reservar.
            </p>
            <Link className="btn btn-ghost" to="/agenda">
              Reservar un box
            </Link>
          </>
        ))}
      {renting && <RentMachineDialog machine={renting} onClose={() => setRenting(null)} />}
    </>
  );
}

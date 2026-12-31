import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { EmptyState, ErrorState, PageLoader } from '../../../shared/ui/feedback.jsx';
import { money } from '../../../shared/utils/format.js';
import { catalogApi } from '../../settings/index.js';
import { PhotoGallery } from '../../../shared/ui/PhotoGallery.jsx';
import { photosOf } from '../../../shared/utils/photos.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';
import { RentMachineDialog } from '../components/RentMachineDialog.jsx';

/**
 * Máquinas: los equipos para usar durante un turno, con foto, para qué sirven y cuánto salen por hora.
 * Desde acá se alquilan por horas. Se actualiza sola con las que el consultorio carga en Ajustes.
 */
export function MachinesPage() {
  useTitle('Equipos');
  const machines = useQuery({ queryKey: ['machines'], queryFn: catalogApi.machines });
  const [renting, setRenting] = useState(null); // la máquina que se está alquilando
  const active = (machines.data ?? []).filter((m) => m.active !== false);

  return (
    <>
      <section className="page-head">
        <div>
          <h1>Equipos para alquilar</h1>
          <p className="muted">
            Se usan en el consultorio, durante tu turno, y pagás solo las horas que los necesitás.
          </p>
        </div>
      </section>

      {machines.isPending && <PageLoader />}
      {machines.error && <ErrorState error={machines.error} onRetry={machines.refetch} />}
      {machines.data &&
        (active.length === 0 ? (
          <EmptyState>Todavía no hay equipos para alquilar.</EmptyState>
        ) : (
          <>
            <div className="info-grid">
              {active.map((m) => (
                <article key={m.id} className="info-box">
                  <PhotoGallery photos={photosOf('machines', m)} name={m.name} />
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
              Primero reservá el consultorio; después elegí acá en qué turno usás el equipo y a qué hora. Si
              necesitás el equipo todo el turno, también lo podés sumar al reservar.
            </p>
            <Link className="btn btn-ghost" to="/agenda">
              Agendá tu espacio
            </Link>
          </>
        ))}
      {renting && <RentMachineDialog machine={renting} onClose={() => setRenting(null)} />}
    </>
  );
}

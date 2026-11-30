import { useQuery } from '@tanstack/react-query';
import { EmptyState, ErrorState, PageLoader } from '../../../shared/ui/feedback.jsx';
import { minToStr, money } from '../../../shared/utils/format.js';
import { useSettings, policyLines, termsList, catalogApi } from '../../settings/index.js';
import { useSession } from '../../auth/index.js';
import { useBoxes, boxStyle } from '../../boxes/index.js';
import { daysLabel } from '../utils/days.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';

/** Lunes primero, domingo al final. */

/** Boxes y reglamento: qué tiene cada box, horarios, precios, términos y cancelaciones. */
export function RulesPage() {
  useTitle('Reglamento');
  const settings = useSettings();
  const boxes = useBoxes();
  const s = settings.data;
  const { user } = useSession();
  const categories = useQuery({ queryKey: ['categories'], queryFn: catalogApi.categories });
  const machines = useQuery({ queryKey: ['machines'], queryFn: catalogApi.machines });
  const myCategoryId = typeof user?.category === 'object' ? user?.category?.id : user?.category;
  const myCategory = categories.data?.find((c) => c.id === myCategoryId);
  const hourPrice = myCategory?.pricePerHour ?? s?.pricePerHour;
  const activeMachines = (machines.data ?? []).filter((m) => m.active !== false);

  return (
    <>
      <section className="page-head">
        <div>
          <h1>Boxes y reglamento</h1>
          <p className="muted">Lo que tenés que saber antes de reservar.</p>
        </div>
      </section>

      {(settings.isPending || boxes.isPending) && <PageLoader />}
      {(settings.error || boxes.error) && (
        <ErrorState
          error={settings.error ?? boxes.error}
          onRetry={() => {
            settings.refetch();
            boxes.refetch();
          }}
        />
      )}

      {boxes.data &&
        (boxes.data.length ? (
          <div className="info-grid">
            {boxes.data.map((b) => (
              <article key={b.id} className="info-box" style={boxStyle(boxes.data, b.id)}>
                {b.hasPhoto && (
                  <img
                    className="info-photo"
                    src={catalogApi.photoUrl('boxes', b.id)}
                    alt={`Foto de ${b.name}`}
                  />
                )}
                <h3>
                  <i className="box-dot" />
                  {b.name}
                </h3>
                {b.desc && <p>{b.desc}</p>}
              </article>
            ))}
          </div>
        ) : (
          <EmptyState small>Todavía no hay boxes cargados.</EmptyState>
        ))}

      {s && (
        <>
          <div className="facts">
            <div>
              <small>Días</small>
              <strong>{daysLabel(s.openDays)}</strong>
            </div>
            <div>
              <small>Horario</small>
              <strong>
                {minToStr(s.openMin)} a {minToStr(s.closeMin)} h
              </strong>
            </div>
            <div>
              <small>Turno</small>
              <strong>
                {s.slotHours} h · {money(hourPrice * s.slotHours)}
              </strong>
            </div>
            <div>
              <small>Seña</small>
              <strong>{s.depositPct}%</strong>
            </div>
          </div>
          {myCategory && (
            <p className="muted small">
              Tu categoría es <strong>{myCategory.name}</strong>: {money(myCategory.pricePerHour)} la hora.
            </p>
          )}
          {activeMachines.length > 0 && (
            <section className="stack">
              <h2 className="section-title">Máquinas para alquilar</h2>
              <p className="muted small">Las sumás al reservar: se cobran por hora, aparte del box.</p>
              <div className="info-grid">
                {activeMachines.map((m) => (
                  <article key={m.id} className="info-box">
                    {m.hasPhoto && (
                      <img
                        className="info-photo"
                        src={catalogApi.photoUrl('machines', m.id)}
                        alt={`Foto de ${m.name}`}
                      />
                    )}
                    <h3>{m.name}</h3>
                    <p className="small">{money(m.pricePerHour)} la hora</p>
                    {m.desc && <p className="muted small">{m.desc}</p>}
                  </article>
                ))}
              </div>
            </section>
          )}
          <article className="prose">
            <h2>Términos y condiciones</h2>
            <ol>
              {termsList(s).map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ol>
            <h2>Cancelaciones</h2>
            <ul>
              {policyLines(s).map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            <p className="muted small">
              A veces se publican horarios extra más cortos: aparecen en la agenda con la etiqueta
              &quot;Extra&quot;.
            </p>
          </article>
        </>
      )}
    </>
  );
}

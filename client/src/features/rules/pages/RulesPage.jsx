import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { EmptyState, ErrorState, PageLoader } from '../../../shared/ui/feedback.jsx';
import { minToStr, money } from '../../../shared/utils/format.js';
import {
  useSettings,
  depositRule,
  policyLines,
  termsList,
  catalogApi,
  priceForBox,
  priceRangeText,
} from '../../settings/index.js';
import { useSession } from '../../auth/index.js';
import { useBoxes, boxStyle } from '../../boxes/index.js';
import { PhotoGallery } from '../../../shared/ui/PhotoGallery.jsx';
import { photosOf } from '../../../shared/utils/photos.js';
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
  const agreed = user?.agreedPrice; // el que arregló con la administradora: vale en cualquier box
  const activeMachines = (machines.data ?? []).filter((m) => m.active !== false);
  // Los boxes con precio propio se cobran a ese precio, sin importar la categoría.
  const ownPrice = (b) => Number.isFinite(b.pricePerHour);
  const someOwn = (boxes.data ?? []).some(ownPrice);
  const allOwn = Boolean(boxes.data?.length) && boxes.data.every(ownPrice);

  return (
    <>
      <section className="page-head">
        <div>
          <h1>Consultorios y reglamento</h1>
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
                <PhotoGallery photos={photosOf('boxes', b)} name={b.name} />
                <h3>
                  <i className="box-dot" />
                  {b.name}
                </h3>
                {b.ideal && <p>Ideal para {b.ideal}.</p>}
                {b.desc && <p>{b.desc}</p>}
                {s && <p className="small muted">{money(priceForBox(b, hourPrice, agreed))} la hora</p>}
              </article>
            ))}
          </div>
        ) : (
          <EmptyState small>Todavía no hay consultorios cargados.</EmptyState>
        ))}

      {s && (
        <>
          <div className="facts">
            <div>
              <small>Días</small>
              <strong>{daysLabel(s.openDays)}</strong>
              <span className="muted small">Los feriados, solo si hay horarios en la agenda</span>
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
                {s.slotHours} h · {priceRangeText(boxes.data, hourPrice, { hours: s.slotHours, agreed })}
              </strong>
            </div>
            <div>
              <small>Seña</small>
              <strong>{s.depositFrom === null ? 'No se usa' : `${s.depositPct}%`}</strong>
              {depositRule(s) && <span className="muted small">{depositRule(s)}</span>}
            </div>
          </div>
          {agreed && (
            <p className="muted small">
              Tenés un precio arreglado: <strong>{money(agreed)} la hora</strong>, en cualquier consultorio.
            </p>
          )}
          {myCategory && !allOwn && !agreed && (
            <p className="muted small">
              Tu categoría es <strong>{myCategory.name}</strong>: {money(myCategory.pricePerHour)} la hora
              {someOwn ? ', salvo en los consultorios que tienen su propio precio' : ''}.
            </p>
          )}
          {activeMachines.length > 0 && (
            <p className="muted small">
              También podés sumar equipos a la reserva: miralos en <Link to="/equipos">Equipos</Link>.
            </p>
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

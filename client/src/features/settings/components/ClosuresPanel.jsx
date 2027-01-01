import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useBranding } from '../../../shared/branding/useBranding.js';
import { ClosingSign } from '../../../shared/closing/ClosingSign.jsx';
import { isOn } from '../../../shared/closing/closing.js';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { FormError } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { addDays, today } from '../../../shared/utils/format.js';
import { adminSettingsApi, settingsApi } from '../api/settings.api.js';
import { SETTINGS_KEY, useHolidays } from '../hooks/useSettings.js';
import {
  backAfter,
  capital,
  clashOf,
  dayLabel,
  isWithin,
  shownFrom,
  spanText,
  wrongDates,
} from '../utils/closures.js';
import { goTo } from '../utils/go-to.js';
import './closures.css';

const SUGGESTED = 'Cerramos por vacaciones';
/**
 * Nada elegido. Lo que está en null no lo tocó: va lo guardado (si está cambiando un cierre) o el cartel que se propone. was:
 * el cierre que está cambiando, como estaba al tocar «Cambiar».
 */
const EMPTY = { id: null, was: null, from: null, to: null, message: null };

/** Lo que tocó, sobre lo que está guardado (base). to y text: lo que va en los campos; closure: lo que se guarda. */
function fill(draft, base) {
  const from = draft.from ?? base?.from ?? '';
  const to = draft.to ?? (base?.to > base?.from ? base.to : '');
  const span = { from, to: to || from }; // un solo día: alcanza con el primero
  const text = draft.message ?? base?.message ?? (span.to > span.from ? SUGGESTED : '');
  return { to, text, closure: { ...span, message: text.replace(/\s+/g, ' ').trim() } };
}

let lastDay = ''; // el último día que tocó acá para resolverlo
let wentToDay = false; // y se fue: al volver a Ajustes encuentra la lista, sin bajar a buscarla

const BOOKED = (n) =>
  n === 1
    ? ['Hay 1 reserva que sigue en pie', 'cambiala de día o cancelala']
    : [`Hay ${n} reservas que siguen en pie`, 'cambialas de día o cancelalas'];
const PUBLISHED = (n) =>
  n === 1
    ? ['Hay 1 horario extra que publicaste y se puede reservar', 'quitalo']
    : [`Hay ${n} horarios extra que publicaste y se pueden reservar`, 'quitalos'];

/** Cuántos hay en esos días (counts: por fecha), con el link a cada uno. say(cuántos): cómo empieza y qué se hace. */
function DaysWith({ counts = {}, span, say }) {
  const days = Object.entries(counts)
    .filter(([date]) => date >= today() && isWithin(date, span))
    .sort(([a], [b]) => a.localeCompare(b));
  const count = days.reduce((sum, [, n]) => sum + n, 0);
  if (!count) return null;
  const [what, todo] = say(count);
  return (
    <p className="small warn-text">
      {what}:{' '}
      {days.map(([date, n], i) => (
        <span key={date}>
          {i > 0 && ', '}
          <Link
            className="inline-link"
            to={`/admin/agenda?dia=${date}`}
            onClick={() => {
              lastDay = date;
            }}
          >
            {dayLabel(date).toLowerCase()}
          </Link>
          {n > 1 && ` (${n})`}
        </span>
      ))}
      . Si no vas a abrir, {todo}.
    </p>
  );
}

/** Cerrar no cancela lo que ya está reservado ni saca los horarios extra: qué queda esos días, para resolverlo. */
function StillThere({ span }) {
  const { data, error } = useHolidays();
  if (!data)
    return error && <p className="small warn-text">No pudimos ver si hay reservas: fijate en la agenda.</p>;
  return (
    <>
      <DaysWith counts={data.booked} span={span} say={BOOKED} />
      <DaysWith counts={data.published} span={span} say={PUBLISHED} />
    </>
  );
}

/** Cómo va a quedar el cartel, tal cual se ve en la página. */
function Preview({ closure: { message, ...span }, settings, without }) {
  const holidays = useHolidays().data?.holidays;
  if (!message)
    return (
      <p className="muted small">
        Sin cartel: {span.to > span.from ? 'esos días dicen' : 'ese día dice'} «Cerrado», y nada más.
      </p>
    );
  const backFrom = (date) => backAfter(date, settings, holidays, without);
  const since = shownFrom(span.from, settings);
  const start = since > today() ? since : today();
  // Va un cartel por vez: si ese día todavía se ve el de un cierre anterior, este espera. Si hay varios, al último.
  const [before] = (settings.closures ?? [])
    .filter((x) => x.id !== without && x.message && x.from < span.from)
    .filter((x) => span.from > today() && (start <= x.to || start < (backFrom(x.to) ?? '')))
    .sort((a, b) => b.from.localeCompare(a.from));
  const back = backFrom(span.to);
  // Los feriados se saben hasta dentro de un año: sin ellos no se promete qué día vuelve.
  const isSure = holidays && back && back <= addDays(today(), 365);
  let when = 'en tu página cuando toques el botón';
  if (since > today())
    when = `desde ${spanText({ from: since, to: since })}, cuando se puedan reservar esas fechas`;
  if (before) when = `después del cartel de «${before.message}» (${spanText(before)})`;
  return (
    <figure className="closure-preview">
      <figcaption className="muted small">Así se va a ver {when}. Se va solo cuando volvés.</figcaption>
      <div className="closing-strip">
        <ClosingSign notice={{ text: message, ...span, back: isSure ? back : null }} />
      </div>
    </figure>
  );
}

/** Si los días que eligió se pisan con otros que ya cerró: dónde se hace lo que quiere hacer. */
const clashText = (clash, editing) =>
  editing
    ? `También cerraste ${spanText(clash)}. Para juntarlos, primero tocá «Volver a abrir» en esos días.`
    : `Ya cerraste ${spanText(clash)}. Para alargarlo o acortarlo, tocá «Cambiar» en esos días.`;

/**
 * Ajustes → Días cerrados: uno o varios seguidos, con el cartel que leen las profesionales. Se guarda al tocar el botón, sin
 * esperar a «Guardar cambios». onPending(sí o no): si eligió días y todavía no lo tocó.
 */
export function ClosuresPanel({ settings, onPending }) {
  const ids = useId();
  const qc = useQueryClient();
  const toast = useToast();
  const refresh = useRefreshAll();
  const [draft, setDraft] = useState(EMPTY);
  const [tried, setTried] = useState(false); // quiso guardar con algo mal: se le dice hasta que lo corrija
  const [half, setHalf] = useState(false); // una fecha incompleta o que no existe (31/4): el navegador la da por vacía
  const section = useRef(null);
  const dates = useRef(null);
  const first = useRef(null);
  useEffect(() => {
    if (wentToDay) section.current.scrollIntoView?.();
    wentToDay = false;
    return () => {
      // Tocar el link no alcanza: pudo elegir «Seguir acá», o abrirlo en otra pestaña.
      const { pathname, search } = window.location;
      const day = new URLSearchParams(search).get('dia');
      wentToDay = pathname.startsWith('/admin/agenda') && day !== null && day === lastDay;
    };
  }, []);

  const now = today();
  const { notice } = useBranding();
  // También el que ya terminó si su cartel se sigue viendo (el domingo, por ejemplo): acá se saca.
  const closures = (settings.closures ?? []).filter(
    (x) => x.to >= now || (isOn(notice, now) && notice.from === x.from && notice.to === x.to),
  );
  // Las fechas que se cerraban de a una, antes de que se pudieran cerrar varias juntas.
  const loose = (settings.closedDates ?? [])
    .filter((date) => date >= now)
    .map((date) => ({ id: null, from: date, to: date, message: '' }));
  const list = [...closures, ...loose].sort((a, b) => a.from.localeCompare(b.from));

  const editing = closures.find((x) => x.id === draft.id);
  const { to, text, closure } = fill(draft, editing ?? draft.was);
  const bad = wrongDates(closure, editing);
  const clash = !bad && clashOf(closures, closure, draft.id);
  const wrong = bad || (clash && clashText(clash, editing));
  const pending = draft.id
    ? !editing || Object.keys(closure).some((k) => closure[k] !== editing[k])
    : Boolean(closure.from || to);
  useEffect(() => {
    onPending(pending);
    return () => onPending(false);
  }, [pending, onPending]);

  const keep = (saved) => {
    qc.setQueryData(SETTINGS_KEY, (old) => ({ ...old, ...saved }));
    refresh();
  };
  const fail = (err, undo) => {
    toast(err.message, { kind: 'error', undo });
    refresh(); // puede haber cambiado desde el celular
  };
  const save = useMutation({
    /** Lo que no tocó va como esté guardado en ese momento: pudo haberlo cambiado recién desde el celular. */
    mutationFn: async ({ id, closure: shown, of }) => {
      const now = id && (await settingsApi.get()).closures.find((x) => x.id === id);
      const closure = now ? fill(of, now).closure : shown;
      return { closure, saved: await adminSettingsApi.saveClosure({ id, ...closure }) };
    },
    onSuccess: ({ closure: done, saved }, { of }) => {
      keep(saved);
      setDraft((x) => (x === of ? EMPTY : x));
      toast(`Listo: cerrás ${spanText(done)}.`);
    },
    onError: () => void refresh(), // sin esperarla: el error se dice enseguida
  });
  const open = useMutation({
    /** Una fecha suelta se saca de la lista que haya en ese momento: pudo haber cambiado en otro lado. */
    mutationFn: async ({ id, from }) => {
      if (id) return adminSettingsApi.removeClosure(id);
      const { closedDates } = await settingsApi.get();
      return adminSettingsApi.update({ closedDates: closedDates.filter((date) => date !== from) });
    },
    onSuccess: (saved, { id, ...again }) => {
      keep(saved);
      if (id && id === draft.id) clear(); // lo estaba cambiando
      if (again.to < now) return toast('Sacaste el cartel.'); // esos días ya pasaron: no hay nada que volver a cerrar
      const undo = () => {
        const other = clashOf(qc.getQueryData(SETTINGS_KEY).closures, again);
        if (other) return toast(`No se puede: ya cerraste ${spanText(other)}.`, { kind: 'error' });
        // Si falla, queda el botón para probar de nuevo: el cierre ya no está en la lista.
        adminSettingsApi.saveClosure(again).then(keep, (err) => fail(err, undo));
      };
      toast(`Volvés a abrir ${spanText(again)}.`, { undo });
    },
    onError: (err) => fail(err),
  });
  const busy = save.isPending || open.isPending;

  const set = (key) => (e) => {
    save.reset(); // lo que dijo el servidor era de lo que se le había mandado
    setHalf(false);
    setDraft((x) => ({ ...x, [key]: e.target.value }));
  };
  const clear = () => {
    save.reset();
    setHalf(false);
    setTried(false);
    setDraft(EMPTY);
    // Una fecha a medio escribir, para React, ya estaba vacía: si no, seguía a la vista.
    for (const input of dates.current.querySelectorAll('input')) input.value = '';
  };
  const change = (x) => {
    clear();
    setDraft({ ...EMPTY, id: x.id, was: x });
    goTo(first.current);
  };
  const submit = (e) => {
    e.preventDefault();
    const broken = [...e.currentTarget.elements].find((x) => x.validity?.badInput);
    setHalf(Boolean(broken));
    if (broken) return broken.focus();
    setTried(Boolean(wrong));
    if (wrong) return first.current.focus();
    // Si en el medio se volvieron a abrir desde otro lado, se cierran de nuevo.
    save.mutate({ id: editing?.id, closure, of: draft });
  };
  const problem =
    (half && 'Esa fecha no existe o le falta una parte: revisala.') ||
    ((tried || clash) && wrong) ||
    save.error?.message;

  return (
    <section ref={section} className="panel stack closures" aria-labelledby={`${ids}-title`}>
      <div>
        <h2 className="card-title" id={`${ids}-title`}>
          Días cerrados
        </h2>
        <p className="muted small">
          Vacaciones, un puente, un arreglo: esos días nadie puede reservar, salvo un horario extra que
          publiques. Lo que ya está reservado sigue en pie. Se guarda apenas tocás el botón.
        </p>
      </div>
      <form className="stack" noValidate onSubmit={submit}>
        {editing && (
          <p role="status">
            <strong>Estás cambiando lo que cerraste {spanText(editing)}.</strong>
          </p>
        )}
        <div ref={dates} className="grid-2 closure-dates">
          <label className="field">
            <span>Cerrar desde</span>
            <input
              ref={first}
              type="date"
              min={editing?.from < now ? editing.from : now}
              max={addDays(now, 730)}
              value={closure.from}
              readOnly={save.isPending}
              onChange={set('from')}
            />
          </label>
          <div className="field">
            <label htmlFor={`${ids}-to`}>Hasta</label>
            <input
              id={`${ids}-to`}
              type="date"
              min={closure.from || now}
              max={addDays(now, 930)}
              value={to}
              readOnly={save.isPending}
              onChange={set('to')}
              aria-describedby={`${ids}-to-hint`}
            />
          </div>
          <p className="muted small" id={`${ids}-to-hint`}>
            Si es un solo día, dejá «Hasta» vacío.
          </p>
        </div>
        {!wrong && <StillThere span={closure} />}
        <div className="field">
          <label htmlFor={`${ids}-sign`}>Cartel en la portada</label>
          <input
            id={`${ids}-sign`}
            type="text"
            maxLength={120}
            placeholder="Sin cartel"
            value={text}
            readOnly={save.isPending}
            onChange={set('message')}
            aria-describedby={`${ids}-sign-hint`}
          />
          <p className="muted small" id={`${ids}-sign-hint`}>
            Poné el motivo: qué días son y cuándo volvés se agrega solo. Lo lee cualquiera que abra tu página.
          </p>
        </div>
        {!wrong && <Preview closure={closure} settings={settings} without={draft.id} />}
        <FormError>{problem}</FormError>
        <div className="closure-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {save.isPending && <span className="spinner" aria-hidden="true" />}
            {editing
              ? 'Guardar'
              : closure.from && closure.from === closure.to
                ? 'Cerrar ese día'
                : 'Cerrar estos días'}
          </button>
          {(pending || draft.id || half) && (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={clear}>
              Cancelar
            </button>
          )}
        </div>
      </form>
      {list.length > 0 && (
        <ul className="closure-list" aria-label="Días que cerraste">
          {list.map((x) => (
            <li key={x.id ?? x.from} aria-current={Boolean(x.id) && x.id === draft.id}>
              <div>
                <strong>{capital(spanText(x))}</strong>{' '}
                <span className="muted">{x.message ? `«${x.message}»` : 'Sin cartel'}</span>
                {x.to < now && (
                  <p className="muted small">Ya pasaron, pero el cartel se sigue viendo hasta que volvés.</p>
                )}
                <StillThere span={x} />
              </div>
              {x.id && x.to >= now && (
                <button
                  type="button"
                  className="link-btn"
                  aria-label={`Cambiar lo que cerraste ${spanText(x)}`}
                  disabled={busy}
                  onClick={() => change(x)}
                >
                  Cambiar
                </button>
              )}
              <button
                type="button"
                className="link-btn"
                aria-label={`${x.to < now ? 'Sacar el cartel' : 'Volver a abrir'} ${spanText(x)}`}
                disabled={busy}
                // El segundo de un doble clic caería en el de abajo, que sube cuando este se va.
                onClick={(e) => e.detail < 2 && open.mutate(x)}
              >
                {x.to < now ? 'Sacar el cartel' : 'Volver a abrir'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

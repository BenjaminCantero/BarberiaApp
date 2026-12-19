import { useEffect, useMemo, useState } from 'react';
import type { Appointment } from '../api/appointment.api';
import type { Schedule, ScheduleBlock } from '../api/barber.api';
import { useMyAppointments } from '../hooks/useAppointments';
import { useScheduleBlocks } from '../hooks/useBarbers';
import { AppointmentCard } from './AppointmentCard';
import { StatusBadge } from './StatusBadge';
import { DashboardIcon } from './DashboardLayout';
import { describeBlock } from './ScheduleBlocks';
import {
  DAY_SHORT, addDays, dayOfWeek, formatLongDate, formatRanges, formatShortDate,
  rangesByDay, shopDate, shopTime, startOfWeek, zonedDayBounds,
} from '../lib/agenda';

interface Props {
  barberId: string;
  schedule?: Schedule[];
}

type View = 'day' | 'week';

function blocksOn(date: string, blocks: ScheduleBlock[] = []): ScheduleBlock[] {
  const { start, end } = zonedDayBounds(date);
  return blocks.filter((b) => new Date(b.startAt) < end && new Date(b.endAt) > start);
}

export function BarberAgenda({ barberId, schedule }: Props) {
  const today = shopDate();
  const [view, setView] = useState<View>('day');
  const [date, setDate] = useState(today);
  const [showCancelled, setShowCancelled] = useState(false);

  const from = view === 'day' ? date : startOfWeek(date);
  const to = view === 'day' ? date : addDays(from, 6);

  const { data: appointments, isLoading, isError } = useMyAppointments({ from, to });
  const { data: blocks } = useScheduleBlocks(barberId, { from, to });
  const byDay = useMemo(() => rangesByDay(schedule), [schedule]);

  const visible = (appointments ?? []).filter((a) => showCancelled || a.status !== 'CANCELLED');
  const cancelledCount = (appointments ?? []).length - (appointments ?? []).filter((a) => a.status !== 'CANCELLED').length;

  const step = view === 'day' ? 1 : 7;
  const isCurrent = view === 'day' ? date === today : from === startOfWeek(today);

  const title = view === 'day'
    ? formatLongDate(date)
    : `${formatShortDate(from)} – ${formatShortDate(to)}`;

  const openDay = (d: string) => { setDate(d); setView('day'); };

  return (
    <div className="space-y-5">
      {/* Navegación */}
      <div className="panel agenda-toolbar p-3">
        <div className="flex items-center gap-1">
          <button className="agenda-nav" onClick={() => setDate(addDays(date, -step))}
            aria-label={view === 'day' ? 'Día anterior' : 'Semana anterior'}>‹</button>
          <button className="agenda-today" onClick={() => setDate(today)} disabled={isCurrent}>Hoy</button>
          <button className="agenda-nav" onClick={() => setDate(addDays(date, step))}
            aria-label={view === 'day' ? 'Día siguiente' : 'Semana siguiente'}>›</button>
        </div>
        <p className="agenda-title" aria-live="polite">{title}</p>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)}
            className="input-field agenda-date" aria-label="Ir a fecha" />
          <div className="agenda-views" role="radiogroup" aria-label="Vista">
            <button role="radio" aria-checked={view === 'day' ? 'true' : 'false'} onClick={() => setView('day')}>Día</button>
            <button role="radio" aria-checked={view === 'week' ? 'true' : 'false'} onClick={() => setView('week')}>Semana</button>
          </div>
        </div>
      </div>

      {cancelledCount > 0 && (
        <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-500">
          <input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} className="h-4 w-4" />
          Mostrar canceladas ({cancelledCount})
        </label>
      )}

      {isError && (
        <p role="alert" className="panel p-5 text-sm text-red-600">No se pudo cargar la agenda. Reintenta en unos segundos.</p>
      )}

      {!isError && view === 'day' && (
        <DayView
          date={date}
          ranges={byDay.get(dayOfWeek(date))}
          blocks={blocksOn(date, blocks)}
          appointments={visible}
          loading={isLoading}
        />
      )}

      {!isError && view === 'week' && (
        <div className="agenda-week">
          {Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((d) => {
            const dayAppts = visible.filter((a) => shopDate(a.startAt) === d);
            const ranges = byDay.get(dayOfWeek(d));
            const dayBlocks = blocksOn(d, blocks);
            return (
              <button key={d} onClick={() => openDay(d)}
                className={`agenda-week-day${d === today ? ' is-today' : ''}${!ranges ? ' is-off' : ''}`}
                aria-label={`${formatLongDate(d)}: ${dayAppts.length} cita${dayAppts.length === 1 ? '' : 's'}. Ver día`}>
                <span className="agenda-week-head">
                  <span className="text-xs font-bold uppercase tracking-widest text-slate-500">{DAY_SHORT[dayOfWeek(d)]}</span>
                  <span className="agenda-week-num">{Number(d.slice(8))}</span>
                </span>
                <span className="text-xs text-slate-400">{ranges ? formatRanges(ranges) : 'Libre'}</span>
                {dayBlocks.length > 0 && <span className="chip agenda-block-chip">Bloqueado</span>}
                {isLoading ? (
                  <span className="text-xs text-slate-400">…</span>
                ) : dayAppts.length === 0 ? (
                  <span className="text-xs text-slate-400">Sin citas</span>
                ) : (
                  <span className="agenda-week-list">
                    {dayAppts.slice(0, 4).map((a) => (
                      <span key={a.id} className={`agenda-week-item${a.status === 'PENDING' ? ' is-pending' : a.status === 'CONFIRMED' ? ' is-confirmed' : a.status === 'COMPLETED' ? ' is-completed' : a.status === 'CANCELLED' ? ' is-cancelled' : ''}`}>
                        <b>{shopTime(a.startAt)}</b> {a.client.name.split(' ')[0]}
                      </span>
                    ))}
                    {dayAppts.length > 4 && <span className="text-xs text-slate-400">+{dayAppts.length - 4} más</span>}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function DayView({ date, ranges, blocks, appointments, loading }: {
  date: string;
  ranges?: { startTime: string; endTime: string }[];
  blocks: ScheduleBlock[];
  appointments: Appointment[];
  loading: boolean;
}) {
  const pending = appointments.filter((a) => a.status === 'PENDING').length;
  const active = appointments.filter((a) => a.status === 'PENDING' || a.status === 'CONFIRMED').length;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);
  const sorted = [...appointments].sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
  const remaining = sorted.filter((a) => a.status === 'PENDING' || a.status === 'CONFIRMED');
  const finished = sorted.filter((a) => a.status === 'COMPLETED' || a.status === 'CANCELLED');
  const inProgress = remaining.find((a) => new Date(a.startAt).getTime() <= now && new Date(a.endAt).getTime() > now);
  const next = inProgress ?? remaining.find((a) => new Date(a.startAt).getTime() > now) ?? remaining[0];
  const isToday = date === shopDate();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="chip">{ranges ? `Turno: ${formatRanges(ranges)}` : 'No trabajas este día'}</span>
        {!loading && <span className="chip">{active} cita{active === 1 ? '' : 's'} activa{active === 1 ? '' : 's'}</span>}
        {pending > 0 && <StatusBadge status="PENDING" />}
      </div>

      {blocks.map((b) => (
        <div key={b.id} className="panel agenda-block p-4 text-sm">
          <p className="font-bold text-slate-900">Bloqueado · {describeBlock(b)}</p>
          {b.reason && <p className="text-slate-500">{b.reason}</p>}
        </div>
      ))}

      {loading && (
        <div className="space-y-3" aria-busy="true">
          {[1, 2].map((i) => <div key={i} className="agenda-loading-skeleton" />)}
        </div>
      )}

      {!loading && appointments.length === 0 && (
        <div className="agenda-empty">
          <p className="agenda-empty-title">Sin citas el {formatLongDate(date)}</p>
          <p className="agenda-empty-desc">El día está libre. Cuando haya reservas, aparecerán aquí.</p>
        </div>
      )}

      {!loading && appointments.length > 0 && (
        <>
          {next && <div className="day-next"><div><span>{inProgress ? 'En atención' : new Date(next.endAt).getTime() <= now ? 'Por completar' : 'Próxima atención'}</span><strong>{shopTime(next.startAt)}</strong></div><div><h2>{next.client.name}</h2><p>{next.service.name} · {next.service.durationMin} minutos</p></div><a href={`#appointment-${next.id}`}>Ver cita<DashboardIcon name="arrow" className="day-next-arrow" /></a></div>}
          {!remaining.length && <div className="day-finished"><h2>{isToday ? 'La jornada está al día.' : 'Sin citas por atender.'}</h2><p>Las visitas completadas y canceladas siguen disponibles debajo.</p></div>}
          {remaining.length > 0 && <div className="appointment-timeline" aria-label="Citas por atender">{remaining.map((appt) => <div className={`timeline-entry${appt.id === next?.id ? ' is-next' : ''}`} id={`appointment-${appt.id}`} key={appt.id}><div className="timeline-time"><time dateTime={appt.startAt}>{shopTime(appt.startAt)}</time><span>{shopTime(appt.endAt)}</span></div><AppointmentCard appointment={appt} viewAs="BARBER" /></div>)}</div>}
          {finished.length > 0 && <details className="day-history"><summary>Visitas finalizadas<span>{finished.length}</span></summary><div className="appointment-timeline">{finished.map((appt) => <div className="timeline-entry" key={appt.id}><div className="timeline-time"><time dateTime={appt.startAt}>{shopTime(appt.startAt)}</time><span>{shopTime(appt.endAt)}</span></div><AppointmentCard appointment={appt} viewAs="BARBER" /></div>)}</div></details>}
        </>
      )}
    </div>
  );
}

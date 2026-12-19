import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMyAppointments } from '../hooks/useAppointments';
import { AppointmentCard } from '../components/AppointmentCard';
import { DashboardError, DashboardHeader, DashboardIcon, DashboardLayout, DashboardLoading } from '../components/DashboardLayout';
import { useAuthStore } from '../store/auth.store';
import type { AppointmentStatus } from '../api/appointment.api';

type Filter = 'upcoming' | 'all' | AppointmentStatus;
const FILTERS: { label: string; value: Filter }[] = [
  { label: 'Próximas', value: 'upcoming' },
  { label: 'Todas', value: 'all' },
  { label: 'Pendientes', value: 'PENDING' },
  { label: 'Confirmadas', value: 'CONFIRMED' },
  { label: 'Completadas', value: 'COMPLETED' },
  { label: 'Canceladas', value: 'CANCELLED' },
];
const NAV = [
  { id: 'appointments', label: 'Mis citas', icon: 'calendar' as const },
  { id: 'barbers', label: 'Ver barberos', icon: 'scissors' as const, href: '/barbers' },
];

export function ClientDashboard() {
  const [searchParams] = useSearchParams();
  const justBooked = searchParams.get('booked') === '1';
  const { user } = useAuthStore();
  const [activeFilter, setActiveFilter] = useState<Filter>('upcoming');
  const { data: appointments, isLoading, isError, refetch } = useMyAppointments();
  const upcoming = (appointments ?? []).filter((a) => new Date(a.startAt) > new Date() && (a.status === 'PENDING' || a.status === 'CONFIRMED'))
    .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
  const next = upcoming[0];
  const lastVisit = (appointments ?? []).filter((a) => a.status === 'COMPLETED')
    .sort((a, b) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime())[0];
  const display = activeFilter === 'upcoming' ? upcoming.slice(1)
    : (appointments ?? []).filter((a) => activeFilter === 'all' || a.status === activeFilter)
      .sort((a, b) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime());

  return <DashboardLayout role="Cliente" dashboardPath="/dashboard/client" items={NAV} activeId="appointments" onNavigate={() => setActiveFilter('upcoming')}>
    <DashboardHeader title={`Hola, ${user?.name?.split(' ')[0] ?? 'qué gusto verte'}`} description="Tu próxima visita, justo como la planeaste."
      action={<Link to="/barbers" className="btn-primary">Nueva reserva<DashboardIcon name="plus" /></Link>} />

    {justBooked && <div className="workspace-success" role="status"><DashboardIcon name="check" /><div><strong>¡Tu reserva está confirmada!</strong><p>Te enviamos los detalles por correo. Aquí puedes consultar tu cita.</p></div></div>}
    {isError ? <DashboardError message="Revisa tu conexión e intenta cargar tus citas de nuevo." retry={() => { void refetch(); }} />
      : isLoading ? <DashboardLoading /> : <>
        <section className="client-lead" aria-label="Tu próxima visita">
          <div className="client-next">
            {!next && <div className="workspace-section-head"><h2>Tu próxima cita</h2><DashboardIcon name="calendar" /></div>}
            {next ? <AppointmentCard appointment={next} viewAs="CLIENT" variant="pass" />
              : <div className="workspace-empty"><DashboardIcon name="calendar" /><h3>Tu próximo corte te espera</h3><p>Elige un servicio, encuentra a tu barbero y reserva el horario que te acomode.</p><Link className="btn-secondary" to="/barbers">Encontrar un barbero<DashboardIcon name="arrow" /></Link></div>}
          </div>
          <aside className="client-return"><DashboardIcon name="scissors" />{lastVisit ? <><div><h2>¿Repetimos?</h2><p>Tu última visita</p><h3>{lastVisit.service.name}</h3><span>Con {lastVisit.barber.user.name}</span></div><Link className="btn-secondary" to={`/barbers/${lastVisit.barber.id}?serviceId=${encodeURIComponent(lastVisit.service.id)}`}>Volver a elegir este servicio<DashboardIcon name="arrow" /></Link></> : <><div><h2>Encuentra tu estilo.</h2><p>Conoce al equipo, explora sus trabajos y elige con quién reservar.</p></div><Link className="btn-secondary" to="/barbers">Conocer al equipo<DashboardIcon name="arrow" /></Link></>}</aside>
        </section>

        <section className="client-visits" aria-labelledby="visits-title">
          <div className="workspace-section-head"><h2 id="visits-title">Tus visitas</h2><span className="workspace-count">{appointments?.length ?? 0} en total</span></div>
          <div className="workspace-filters" role="group" aria-label="Filtrar citas">{FILTERS.map((filter) => <button key={filter.value} type="button" aria-pressed={activeFilter === filter.value} onClick={() => setActiveFilter(filter.value)}>{filter.label}</button>)}</div>
          <div className="workspace-visits-list" aria-live="polite">
            {display.length ? display.map((appointment) => <AppointmentCard key={appointment.id} appointment={appointment} viewAs="CLIENT" />)
              : <div className="workspace-empty compact"><h3>{activeFilter === 'upcoming' && next ? 'Estás al día con tus reservas' : 'Sin citas en esta vista'}</h3><p>{activeFilter === 'upcoming' && next ? 'Tu próxima cita está arriba. Consulta las visitas anteriores con los filtros.' : 'Prueba otro filtro o reserva una nueva visita.'}</p></div>}
          </div>
        </section>
      </>}
  </DashboardLayout>;
}

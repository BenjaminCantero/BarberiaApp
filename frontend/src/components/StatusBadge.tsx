import type { AppointmentStatus } from '../api/appointment.api';

const CONFIG: Record<AppointmentStatus, { label: string; chip: string }> = {
  PENDING:   { label: 'Pendiente',  chip: 'status-chip status-chip--pending' },
  CONFIRMED: { label: 'Confirmada', chip: 'status-chip status-chip--confirmed' },
  CANCELLED: { label: 'Cancelada',  chip: 'status-chip status-chip--cancelled' },
  COMPLETED: { label: 'Completada', chip: 'status-chip status-chip--completed' },
};

export function StatusBadge({ status }: { status: AppointmentStatus }) {
  const { label, chip } = CONFIG[status];
  return (
    <span className={chip} aria-label={label}>
      {label}
    </span>
  );
}

import { AppointmentStatus, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { withAppointmentContact } from '../lib/appointment-contact';
import { AppError } from '../middlewares/error.middleware';
import * as notifications from './notification.service';
import * as loyalty from './loyalty.service';
import { zonedDayRange } from '../lib/timezone';
import { assertClientFree, assertSlotFree, assertWithinSchedule } from './availability.service';
import type { CreateAppointmentInput } from '../schemas/appointment.schema';

export const APPOINTMENT_SELECT = {
  id: true,
  startAt: true,
  endAt: true,
  status: true,
  notes: true,
  createdAt: true,
  guestName: true,
  guestEmail: true,
  guestPhone: true,
  pricePaid: true,
  loyaltyRewardId: true,
  client: { select: { id: true, name: true, email: true, phone: true } },
  barber: {
    select: {
      id: true,
      user: { select: { name: true, email: true, phone: true } },
    },
  },
  service: { select: { id: true, name: true, durationMin: true, price: true } },
  review: { select: { id: true, rating: true } },
};

export async function createAppointment(clientId: string | null, data: CreateAppointmentInput, guest?: { name: string; email: string; phone?: string }) {
  if (!clientId && !guest) throw new AppError(400, 'Nombre y correo son obligatorios');
  const { barberId, serviceId, startAt: startAtStr, notes, useLoyaltyRewardId } = data;
  if (useLoyaltyRewardId && !clientId) {
    throw new AppError(400, 'Las reservas de invitado no pueden usar recompensas');
  }

  // Verificar barbero activo
  const barber = await prisma.barber.findUnique({ where: { id: barberId, isActive: true } });
  if (!barber) throw new AppError(404, 'Barbero no encontrado o inactivo');

  // Verificar servicio asignado al barbero
  const barberService = await prisma.barberService.findUnique({
    where: { barberId_serviceId: { barberId, serviceId } },
    include: { service: true },
  });
  if (!barberService) throw new AppError(400, 'El barbero no ofrece este servicio');
  if (barberService.service.isActive === false) throw new AppError(400, 'El servicio no está disponible');

  const startAt = new Date(startAtStr);
  if (startAt <= new Date()) throw new AppError(400, 'La cita debe ser en el futuro');

  const endAt = new Date(startAt.getTime() + barberService.service.durationMin * 60_000);

  await assertWithinSchedule(barberId, startAt, endAt);

  // Verificar colisión (citas y bloqueos) y crear de forma ATÓMICA para evitar
  // dobles reservas bajo concurrencia (dos clientes pidiendo el mismo slot).
  // El nivel Serializable garantiza que dos transacciones simultáneas que
  // lean el mismo rango no puedan ambas confirmar e insertar.
  let appointment;
  try {
    appointment = await prisma.$transaction(
      async (tx) => {
        await assertSlotFree(tx, barberId, startAt, endAt);
        await assertClientFree(tx, { clientId, guestEmail: guest?.email }, startAt, endAt);

        // Corte gratis: reserva la recompensa en la misma transacción que crea la cita.
        if (useLoyaltyRewardId) {
          await loyalty.reserveReward(tx, clientId!, useLoyaltyRewardId, barberService.service);
        }

        return tx.appointment.create({
          // Las reservas se confirman automáticamente: el slot ya se validó arriba.
          data: { clientId, barberId, serviceId, startAt, endAt, notes, status: 'CONFIRMED',
            // Precio cobrado en esta cita (snapshot): los reportes suman este valor.
            // Con recompensa el corte es gratis (0).
            pricePaid: useLoyaltyRewardId ? 0 : barberService.service.price,
            loyaltyRewardId: useLoyaltyRewardId,
            guestName: guest?.name, guestEmail: guest?.email, guestPhone: guest?.phone },
          select: APPOINTMENT_SELECT,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (err) {
    // Si dos transacciones Serializable chocan, Postgres aborta una con
    // error de serialización: lo traducimos a un 409 amistoso.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2034') {
      throw new AppError(409, 'El horario ya está ocupado. Elige otro slot.');
    }
    throw err;
  }

  // Notificar (no bloquea la respuesta si el email falla)
  notifications.notifyAppointmentCreated(withAppointmentContact(appointment)).catch((err) => console.error('[email:booking]', err));

  return withAppointmentContact(appointment);
}

export async function rescheduleAppointment(
  id: string,
  userId: string,
  role: string,
  newStartAtStr: string,
) {
  const appointment = await prisma.appointment.findUnique({
    where: { id },
    select: { id: true, clientId: true, guestEmail: true, barberId: true, serviceId: true, status: true, startAt: true },
  });
  if (!appointment) throw new AppError(404, 'Cita no encontrada');

  // Solo el cliente dueño, el barbero asignado o un admin pueden reprogramar
  if (role === 'CLIENT' && appointment.clientId !== userId) {
    throw new AppError(403, 'No tienes acceso a esta cita');
  }
  if (role === 'BARBER') {
    const barber = await prisma.barber.findUnique({ where: { userId } });
    if (!barber || appointment.barberId !== barber.id) {
      throw new AppError(403, 'No tienes acceso a esta cita');
    }
  }

  if (appointment.status !== 'PENDING' && appointment.status !== 'CONFIRMED') {
    throw new AppError(400, 'Solo se pueden reprogramar citas pendientes o confirmadas');
  }

  // El cliente debe reprogramar con al menos 2 horas de antelación
  if (role === 'CLIENT') {
    const hoursUntil = (appointment.startAt.getTime() - Date.now()) / 3_600_000;
    if (hoursUntil < 2) {
      throw new AppError(400, 'Solo puedes reprogramar con al menos 2 horas de antelación');
    }
  }

  const service = await prisma.service.findUnique({ where: { id: appointment.serviceId } });
  if (!service) throw new AppError(404, 'Servicio no encontrado');

  const startAt = new Date(newStartAtStr);
  if (startAt <= new Date()) throw new AppError(400, 'La cita debe ser en el futuro');
  const endAt = new Date(startAt.getTime() + service.durationMin * 60_000);

  await assertWithinSchedule(appointment.barberId, startAt, endAt);

  let updated;
  try {
    updated = await prisma.$transaction(
      async (tx) => {
        await assertSlotFree(tx, appointment.barberId, startAt, endAt, id);
        await assertClientFree(tx, appointment, startAt, endAt, id);

        return tx.appointment.update({
          where: { id },
          data: { startAt, endAt, reminderSentAt: null },
          select: APPOINTMENT_SELECT,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2034') {
      throw new AppError(409, 'El horario ya está ocupado. Elige otro slot.');
    }
    throw err;
  }

  notifications.notifyAppointmentRescheduled(withAppointmentContact(updated)).catch((err) => console.error('[email:reschedule]', err));

  return withAppointmentContact(updated);
}

export async function getMyAppointments(
  userId: string,
  role: string,
  filters: { status?: AppointmentStatus; date?: string; from?: string; to?: string },
) {
  const where: Record<string, unknown> = {};

  if (role === 'CLIENT') {
    where.clientId = userId;
  } else if (role === 'BARBER') {
    const barber = await prisma.barber.findUnique({ where: { userId } });
    if (!barber) throw new AppError(404, 'Perfil de barbero no encontrado');
    where.barberId = barber.id;
  }

  if (filters.status) where.status = filters.status;

  // Los días se cortan en la medianoche de la barbería, no en la del servidor
  // (que en Docker/Vercel es UTC y movía citas de la noche al día siguiente).
  const from = filters.date ?? filters.from;
  const to = filters.date ?? filters.to ?? filters.from;
  if (from && to) {
    if (to < from) throw new AppError(400, 'La fecha final debe ser posterior a la inicial');
    const { start, end } = zonedDayRange(from, to);
    if (end.getTime() - start.getTime() > 62 * 86_400_000) {
      throw new AppError(400, 'El rango máximo es de 62 días');
    }
    where.startAt = { gte: start, lt: end };
  }

  const appointments = await prisma.appointment.findMany({
    where,
    select: APPOINTMENT_SELECT,
    orderBy: { startAt: 'asc' },
  });
  return appointments.map(withAppointmentContact);
}

export async function getAppointmentById(id: string, userId: string, role: string) {
  const appointment = await prisma.appointment.findUnique({
    where: { id },
    select: { ...APPOINTMENT_SELECT, clientId: true, barberId: true },
  });
  if (!appointment) throw new AppError(404, 'Cita no encontrada');

  if (role === 'CLIENT' && appointment.clientId !== userId) {
    throw new AppError(403, 'No tienes acceso a esta cita');
  }

  if (role === 'BARBER') {
    const barber = await prisma.barber.findUnique({ where: { userId } });
    if (!barber || appointment.barberId !== barber.id) {
      throw new AppError(403, 'No tienes acceso a esta cita');
    }
  }

  return withAppointmentContact(appointment);
}

export async function updateAppointmentStatus(
  id: string,
  userId: string,
  role: string,
  newStatus: AppointmentStatus,
) {
  const appointment = await prisma.appointment.findUnique({
    where: { id },
    select: {
      id: true, clientId: true, barberId: true, status: true, startAt: true, endAt: true,
      pricePaid: true, loyaltyRewardId: true, service: { select: { countsForLoyalty: true } },
    },
  });
  if (!appointment) throw new AppError(404, 'Cita no encontrada');

  // Validar permisos según rol
  if (role === 'CLIENT') {
    if (appointment.clientId !== userId) throw new AppError(403, 'No tienes acceso a esta cita');
    if (newStatus !== 'CANCELLED') throw new AppError(403, 'Los clientes solo pueden cancelar citas');

    // Regla: cancelar con al menos 2 horas de antelación
    const hoursUntil = (appointment.startAt.getTime() - Date.now()) / 3_600_000;
    if (hoursUntil < 2) {
      throw new AppError(400, 'Solo puedes cancelar con al menos 2 horas de antelación');
    }
  }

  if (role === 'BARBER') {
    const barber = await prisma.barber.findUnique({ where: { userId } });
    if (!barber || appointment.barberId !== barber.id) {
      throw new AppError(403, 'No tienes acceso a esta cita');
    }
  }

  // Validar transiciones de estado
  const validTransitions: Record<string, AppointmentStatus[]> = {
    PENDING: ['CONFIRMED', 'CANCELLED'],
    CONFIRMED: ['COMPLETED', 'CANCELLED'],
    COMPLETED: [],
    CANCELLED: [],
  };

  if (!validTransitions[appointment.status].includes(newStatus)) {
    throw new AppError(
      400,
      `No se puede cambiar de ${appointment.status} a ${newStatus}`,
    );
  }

  // Completar antes de que termine liberaría el horario y permitiría reservar encima.
  if (newStatus === 'COMPLETED' && appointment.endAt.getTime() > Date.now()) {
    throw new AppError(400, 'Solo puedes completar una cita después de que termine');
  }

  // Transición atómica: solo actualiza si el estado sigue siendo el que validamos.
  // Si otra petición (p. ej. confirmar vs. cancelar) ganó la carrera, count = 0.
  // Los efectos de fidelidad (canje, liberación, sello) van en la misma transacción para que sean atómicos.
  const { rewardsCreated } = await prisma.$transaction(async (tx) => {
    const { count } = await tx.appointment.updateMany({
      where: { id, status: appointment.status },
      data: { status: newStatus },
    });
    if (count === 0) {
      throw new AppError(409, 'La cita cambió de estado mientras tanto. Recarga e inténtalo de nuevo.');
    }
    if (newStatus === 'COMPLETED') {
      // Primero se canjea la recompensa; el sello no se otorga porque pricePaid = 0.
      await loyalty.redeemRewardForCompletedAppointment(tx, appointment);
      return loyalty.awardStampForCompletedAppointment(tx, appointment);
    }
    if (newStatus === 'CANCELLED') {
      await loyalty.releaseRewardForCancelledAppointment(tx, appointment);
    }
    return { stampAwarded: false, rewardsCreated: [] as Array<{ id: string; expiresAt?: Date | null }> };
  });

  const updated = await prisma.appointment.findUniqueOrThrow({
    where: { id },
    select: APPOINTMENT_SELECT,
  });

  if (newStatus === 'CONFIRMED') {
    notifications.notifyAppointmentConfirmed(withAppointmentContact(updated)).catch((err) => console.error('[email:confirmed]', err));
  } else if (newStatus === 'CANCELLED') {
    notifications.notifyAppointmentCancelled(withAppointmentContact(updated), role).catch((err) => console.error('[email:cancelled]', err));
  }

  if (updated.client) {
    for (const reward of rewardsCreated) {
      notifications
        .notifyLoyaltyRewardEarned(
          { name: updated.client.name, email: updated.client.email },
          { expiresAt: reward.expiresAt ?? null },
        )
        .catch((err) => console.error('[email:loyalty]', err));
    }
  }

  return withAppointmentContact(updated);
}

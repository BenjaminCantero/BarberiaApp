import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from '../middlewares/error.middleware';
import * as notifications from './notification.service';
import type { UpdateLoyaltySettingsInput } from '../schemas/loyalty.schema';

type Tx = Prisma.TransactionClient;

const DEFAULT_SETTINGS = { isActive: true, stampsRequired: 6, rewardValidityDays: 90 as number | null };

/** Configuración del programa. Si la fila no existe (no debería), usa los valores por defecto sin crearla. */
export async function getSettings(tx: Tx = prisma) {
  const row = await tx.loyaltySettings.findUnique({ where: { id: 1 } });
  return row ?? { ...DEFAULT_SETTINGS };
}

export interface StampableAppointment {
  id: string;
  clientId: string | null;
  barberId: string;
  pricePaid: Prisma.Decimal | number | string;
  service: { countsForLoyalty: boolean };
}

const NOT_AWARDED = () => ({ stampAwarded: false, rewardsCreated: [] as Array<{ id: string; expiresAt?: Date | null }> });

type RewardSettings = { stampsRequired: number; rewardValidityDays: number | null };

/**
 * Mientras haya `stampsRequired` sellos libres, crea una recompensa y se los asigna (los más antiguos primero).
 * Debe ejecutarse dentro de una transacción con la fila del cliente bloqueada.
 */
async function generateRewards(tx: Tx, userId: string, settings: RewardSettings) {
  const rewardsCreated: Array<{ id: string; expiresAt: Date | null }> = [];
  const { stampsRequired, rewardValidityDays } = settings;

  for (;;) {
    const free = await tx.loyaltyStamp.findMany({
      where: { userId, rewardId: null },
      orderBy: { createdAt: 'asc' },
      take: stampsRequired,
      select: { id: true },
    });
    if (free.length < stampsRequired) break;

    const expiresAt =
      rewardValidityDays == null ? null : new Date(Date.now() + rewardValidityDays * 86_400_000);
    const reward = await tx.loyaltyReward.create({ data: { userId, expiresAt } });

    const { count } = await tx.loyaltyStamp.updateMany({
      where: { id: { in: free.map((s) => s.id) }, rewardId: null },
      data: { rewardId: reward.id },
    });
    if (count !== stampsRequired) {
      throw new AppError(409, 'La tarjeta cambió mientras tanto. Inténtalo de nuevo.');
    }
    rewardsCreated.push(reward);
  }

  return rewardsCreated;
}

/**
 * Otorga un sello por una cita completada y genera las recompensas que correspondan.
 * Debe ejecutarse dentro de la misma transacción que completa la cita.
 */
export async function awardStampForCompletedAppointment(tx: Tx, appt: StampableAppointment) {
  if (!appt.clientId || !appt.service.countsForLoyalty || new Prisma.Decimal(appt.pricePaid).lte(0)) {
    return NOT_AWARDED();
  }
  const clientId = appt.clientId;

  const settings = await getSettings(tx);
  if (!settings.isActive) return NOT_AWARDED();

  // Serializa las asignaciones de sellos a recompensas del mismo cliente
  // (dos citas completadas a la vez no deben ver los mismos sellos libres).
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${clientId} FOR UPDATE`;

  // En PostgreSQL un P2002 aborta la transacción, así que se comprueba antes.
  // La restricción única queda como red de seguridad.
  const existing = await tx.loyaltyStamp.findUnique({ where: { appointmentId: appt.id } });
  if (existing) return NOT_AWARDED();

  await tx.loyaltyStamp.create({
    data: { userId: clientId, appointmentId: appt.id, barberId: appt.barberId },
  });

  const rewardsCreated = await generateRewards(tx, clientId, settings);

  return { stampAwarded: true, rewardsCreated };
}

/**
 * Reserva una recompensa para una cita nueva (AVAILABLE -> RESERVED).
 * Debe ejecutarse dentro de la transacción que crea la cita.
 */
export async function reserveReward(tx: Tx, userId: string, rewardId: string, service: { countsForLoyalty: boolean }) {
  const reward = await tx.loyaltyReward.findUnique({ where: { id: rewardId } });
  if (!reward || reward.userId !== userId) throw new AppError(404, 'Recompensa no encontrada');

  if (!service.countsForLoyalty) throw new AppError(400, 'Esta recompensa no aplica a este servicio');

  if (reward.status === 'AVAILABLE' && reward.expiresAt && reward.expiresAt.getTime() < Date.now()) {
    // Lanzar revierte la transacción: este EXPIRED no persiste y getCard la marcará después.
    await tx.loyaltyReward.updateMany({ where: { id: rewardId, status: 'AVAILABLE' }, data: { status: 'EXPIRED' } });
    throw new AppError(400, 'Tu recompensa venció');
  }

  if (reward.status !== 'AVAILABLE') throw new AppError(409, 'La recompensa ya fue usada en otra reserva');

  const { count } = await tx.loyaltyReward.updateMany({
    where: { id: rewardId, status: 'AVAILABLE' },
    data: { status: 'RESERVED' },
  });
  if (count === 0) throw new AppError(409, 'La recompensa ya fue usada en otra reserva');
}

/**
 * Libera la recompensa de una cita cancelada: vuelve a AVAILABLE, o pasa a EXPIRED si ya venció.
 * También desvincula la cita (loyaltyRewardId es UNIQUE: si no, la recompensa no podría reutilizarse).
 */
export async function releaseRewardForCancelledAppointment(tx: Tx, appt: { id: string; loyaltyRewardId: string | null }) {
  if (!appt.loyaltyRewardId) return;

  const reward = await tx.loyaltyReward.findUnique({ where: { id: appt.loyaltyRewardId } });
  if (reward?.status === 'RESERVED') {
    const expired = reward.expiresAt != null && reward.expiresAt.getTime() < Date.now();
    await tx.loyaltyReward.updateMany({
      where: { id: reward.id, status: 'RESERVED' },
      data: { status: expired ? 'EXPIRED' : 'AVAILABLE' },
    });
  }

  await tx.appointment.update({ where: { id: appt.id }, data: { loyaltyRewardId: null } });
}

/** Canjea la recompensa al completar la cita (RESERVED -> REDEEMED). Nunca bloquea completar la cita. */
export async function redeemRewardForCompletedAppointment(tx: Tx, appt: { loyaltyRewardId: string | null }) {
  if (!appt.loyaltyRewardId) return;
  const { count } = await tx.loyaltyReward.updateMany({
    where: { id: appt.loyaltyRewardId, status: 'RESERVED' },
    data: { status: 'REDEEMED' },
  });
  if (count === 0) console.warn('[loyalty] recompensa no estaba RESERVED', appt.loyaltyRewardId);
}

/** Tarjeta de fidelidad del cliente: sellos libres y últimas recompensas. */
export async function getCard(userId: string) {
  await prisma.loyaltyReward.updateMany({
    where: { userId, status: 'AVAILABLE', expiresAt: { lt: new Date() } },
    data: { status: 'EXPIRED' },
  });

  const settings = await getSettings();
  const freeStamps = await prisma.loyaltyStamp.count({ where: { userId, rewardId: null } });
  const rewards = await prisma.loyaltyReward.findMany({
    where: { userId },
    orderBy: { earnedAt: 'desc' },
    take: 20,
    select: { id: true, status: true, earnedAt: true, expiresAt: true },
  });

  return { isActive: settings.isActive, stampsRequired: settings.stampsRequired, freeStamps, rewards };
}

/** El destinatario debe existir y ser CLIENT (los demás roles no tienen tarjeta). */
async function assertClient(tx: Tx, userId: string) {
  const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, role: true } });
  if (!user) throw new AppError(404, 'Usuario no encontrado');
  if (user.role !== 'CLIENT') throw new AppError(400, 'Solo los clientes tienen tarjeta de fidelidad');
  return user;
}

/** Tarjeta vista por el administrador: la del cliente más sus últimos sellos y ajustes. */
export async function getAdminCard(userId: string) {
  await assertClient(prisma, userId);

  const [card, stamps, adjustments] = await Promise.all([
    getCard(userId),
    prisma.loyaltyStamp.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true, createdAt: true, rewardId: true, adjustmentId: true,
        appointment: { select: { id: true, startAt: true, service: { select: { name: true } } } },
        barber: { select: { id: true, user: { select: { name: true } } } },
      },
    }),
    prisma.loyaltyAdjustment.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, delta: true, reason: true, createdAt: true, admin: { select: { id: true, name: true } } },
    }),
  ]);

  return { ...card, stamps, adjustments };
}

/**
 * Ajuste manual de sellos (delta > 0 suma, delta < 0 resta sellos libres).
 * Con delta > 0 y programa activo genera las recompensas que correspondan; el correo sale tras el commit.
 */
export async function adjustStamps(adminId: string, userId: string, delta: number, reason: string) {
  const { user, adjustment, rewardsCreated } = await prisma.$transaction(async (tx) => {
    const user = await assertClient(tx, userId);

    // Mismo bloqueo que al completar una cita: ajustes y sellos por cita quedan en serie.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;

    let rewardsCreated: Array<{ id: string; expiresAt: Date | null }> = [];

    if (delta < 0) {
      const toRemove = -delta;
      // Los más recientes primero; los sellos ya canjeados (con rewardId) no se tocan.
      const free = await tx.loyaltyStamp.findMany({
        where: { userId, rewardId: null },
        orderBy: { createdAt: 'desc' },
        take: toRemove,
        select: { id: true },
      });
      if (free.length < toRemove) throw new AppError(400, 'El ajuste dejaría la tarjeta en negativo');

      const adjustment = await tx.loyaltyAdjustment.create({ data: { userId, adminId, delta, reason } });
      const { count } = await tx.loyaltyStamp.deleteMany({
        where: { id: { in: free.map((s) => s.id) }, rewardId: null },
      });
      if (count !== toRemove) throw new AppError(409, 'La tarjeta cambió mientras tanto. Inténtalo de nuevo.');
      return { user, adjustment, rewardsCreated };
    }

    const adjustment = await tx.loyaltyAdjustment.create({ data: { userId, adminId, delta, reason } });
    await tx.loyaltyStamp.createMany({
      data: Array.from({ length: delta }, () => ({ userId, adjustmentId: adjustment.id })),
    });

    // Con el programa inactivo los sellos quedan libres y no se generan recompensas.
    const settings = await getSettings(tx);
    if (settings.isActive) rewardsCreated = await generateRewards(tx, userId, settings);

    return { user, adjustment, rewardsCreated };
  });

  for (const reward of rewardsCreated) {
    notifications
      .notifyLoyaltyRewardEarned({ name: user.name, email: user.email }, { expiresAt: reward.expiresAt ?? null })
      .catch((err) => console.error('[email:loyalty]', err));
  }

  const card = await getCard(userId);
  return { adjustment, rewardsCreated, card };
}

/** Actualiza la configuración del programa (fila única id = 1). */
export async function updateSettings(data: UpdateLoyaltySettingsInput) {
  return prisma.loyaltySettings.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
}

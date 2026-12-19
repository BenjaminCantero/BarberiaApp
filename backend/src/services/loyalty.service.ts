import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from '../middlewares/error.middleware';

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

  const rewardsCreated: Array<{ id: string; expiresAt: Date | null }> = [];
  const { stampsRequired, rewardValidityDays } = settings;

  for (;;) {
    const free = await tx.loyaltyStamp.findMany({
      where: { userId: clientId, rewardId: null },
      orderBy: { createdAt: 'asc' },
      take: stampsRequired,
      select: { id: true },
    });
    if (free.length < stampsRequired) break;

    const expiresAt =
      rewardValidityDays == null ? null : new Date(Date.now() + rewardValidityDays * 86_400_000);
    const reward = await tx.loyaltyReward.create({ data: { userId: clientId, expiresAt } });

    const { count } = await tx.loyaltyStamp.updateMany({
      where: { id: { in: free.map((s) => s.id) }, rewardId: null },
      data: { rewardId: reward.id },
    });
    if (count !== stampsRequired) {
      throw new AppError(409, 'La tarjeta cambió mientras tanto. Inténtalo de nuevo.');
    }
    rewardsCreated.push(reward);
  }

  return { stampAwarded: true, rewardsCreated };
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

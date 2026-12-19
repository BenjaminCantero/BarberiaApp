import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Prisma } from '@prisma/client';

// Prisma mockeado: probamos la lógica de sellos y recompensas sin base de datos.
const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    loyaltySettings: { findUnique: vi.fn() },
    loyaltyStamp: { findUnique: vi.fn(), create: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    loyaltyReward: { create: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
    appointment: { update: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));

vi.mock('../lib/prisma', () => ({ prisma: mockPrisma }));

import {
  getSettings, awardStampForCompletedAppointment, getCard,
  reserveReward, releaseRewardForCancelledAppointment, redeemRewardForCompletedAppointment,
} from './loyalty.service';

const tx = mockPrisma as unknown as Prisma.TransactionClient;

function appt(over: Record<string, unknown> = {}) {
  return {
    id: 'a1',
    clientId: 'c1',
    barberId: 'b1',
    pricePaid: new Prisma.Decimal(10000),
    service: { countsForLoyalty: true },
    ...over,
  } as Parameters<typeof awardStampForCompletedAppointment>[1];
}

function ids(n: number) {
  return Array.from({ length: n }, (_, i) => ({ id: `s${i}` }));
}

const DEFAULTS = { isActive: true, stampsRequired: 6, rewardValidityDays: 90 };

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.loyaltySettings.findUnique.mockResolvedValue(DEFAULTS);
  mockPrisma.loyaltyStamp.findUnique.mockResolvedValue(null);
  mockPrisma.loyaltyStamp.create.mockResolvedValue({ id: 'new' });
  mockPrisma.loyaltyStamp.findMany.mockResolvedValue(ids(1));
  mockPrisma.loyaltyReward.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'r1', ...data }));
  mockPrisma.loyaltyStamp.updateMany.mockResolvedValue({ count: 6 });
  mockPrisma.$queryRaw.mockResolvedValue([]);
});

describe('getSettings', () => {
  it('devuelve la fila existente', async () => {
    mockPrisma.loyaltySettings.findUnique.mockResolvedValue({ isActive: false, stampsRequired: 4, rewardValidityDays: null });
    expect(await getSettings(tx)).toMatchObject({ isActive: false, stampsRequired: 4, rewardValidityDays: null });
    expect(mockPrisma.loyaltySettings.findUnique).toHaveBeenCalledWith({ where: { id: 1 } });
  });

  it('usa los valores por defecto si no hay fila', async () => {
    mockPrisma.loyaltySettings.findUnique.mockResolvedValue(null);
    expect(await getSettings(tx)).toEqual(DEFAULTS);
  });
});

describe('awardStampForCompletedAppointment', () => {
  it('crea 1 sello y no genera recompensa bajo el umbral', async () => {
    mockPrisma.loyaltyStamp.findMany.mockResolvedValue(ids(3));
    const res = await awardStampForCompletedAppointment(tx, appt());
    expect(res).toEqual({ stampAwarded: true, rewardsCreated: [] });
    expect(mockPrisma.loyaltyStamp.create).toHaveBeenCalledWith({
      data: { userId: 'c1', appointmentId: 'a1', barberId: 'b1' },
    });
    expect(mockPrisma.$queryRaw).toHaveBeenCalledOnce();
    expect(mockPrisma.loyaltyReward.create).not.toHaveBeenCalled();
  });

  it('con 5 sellos previos y umbral 6 crea 1 recompensa y asigna exactamente 6 sellos', async () => {
    mockPrisma.loyaltyStamp.findMany
      .mockResolvedValueOnce(ids(6))
      .mockResolvedValueOnce(ids(0));
    const res = await awardStampForCompletedAppointment(tx, appt());
    expect(res.stampAwarded).toBe(true);
    expect(res.rewardsCreated).toHaveLength(1);
    expect(mockPrisma.loyaltyStamp.findMany).toHaveBeenCalledWith({
      where: { userId: 'c1', rewardId: null },
      orderBy: { createdAt: 'asc' },
      take: 6,
      select: { id: true },
    });
    expect(mockPrisma.loyaltyStamp.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ids(6).map((s) => s.id) }, rewardId: null },
      data: { rewardId: 'r1' },
    });
  });

  it('con umbral 3 y 7 sellos libres el bucle crea 2 recompensas', async () => {
    mockPrisma.loyaltySettings.findUnique.mockResolvedValue({ ...DEFAULTS, stampsRequired: 3 });
    mockPrisma.loyaltyStamp.findMany
      .mockResolvedValueOnce(ids(3))
      .mockResolvedValueOnce(ids(3))
      .mockResolvedValueOnce(ids(1));
    mockPrisma.loyaltyStamp.updateMany.mockResolvedValue({ count: 3 });
    mockPrisma.loyaltyReward.create
      .mockResolvedValueOnce({ id: 'r1' })
      .mockResolvedValueOnce({ id: 'r2' });
    const res = await awardStampForCompletedAppointment(tx, appt());
    expect(res.rewardsCreated.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(mockPrisma.loyaltyReward.create).toHaveBeenCalledTimes(2);
  });

  it('una cita que ya tiene sello devuelve no otorgado, sin create', async () => {
    mockPrisma.loyaltyStamp.findUnique.mockResolvedValue({ id: 'old' });
    const res = await awardStampForCompletedAppointment(tx, appt());
    expect(res).toEqual({ stampAwarded: false, rewardsCreated: [] });
    expect(mockPrisma.loyaltyStamp.findUnique).toHaveBeenCalledWith({ where: { appointmentId: 'a1' } });
    expect(mockPrisma.loyaltyStamp.create).not.toHaveBeenCalled();
  });

  it.each([
    ['invitado (clientId nulo)', { clientId: null }],
    ['servicio que no suma', { service: { countsForLoyalty: false } }],
    ['pricePaid = 0', { pricePaid: new Prisma.Decimal(0) }],
  ])('no suma sello: %s', async (_name, over) => {
    const res = await awardStampForCompletedAppointment(tx, appt(over));
    expect(res).toEqual({ stampAwarded: false, rewardsCreated: [] });
    expect(mockPrisma.loyaltyStamp.create).not.toHaveBeenCalled();
    expect(mockPrisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('no suma sello si el programa está inactivo', async () => {
    mockPrisma.loyaltySettings.findUnique.mockResolvedValue({ ...DEFAULTS, isActive: false });
    const res = await awardStampForCompletedAppointment(tx, appt());
    expect(res).toEqual({ stampAwarded: false, rewardsCreated: [] });
    expect(mockPrisma.loyaltyStamp.create).not.toHaveBeenCalled();
    expect(mockPrisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('409 si updateMany asigna un número distinto al umbral', async () => {
    mockPrisma.loyaltyStamp.findMany.mockResolvedValue(ids(6));
    mockPrisma.loyaltyStamp.updateMany.mockResolvedValue({ count: 5 });
    await expect(awardStampForCompletedAppointment(tx, appt())).rejects.toMatchObject({ statusCode: 409 });
  });

  it('expiresAt queda ~90 días con la configuración por defecto', async () => {
    mockPrisma.loyaltyStamp.findMany.mockResolvedValueOnce(ids(6)).mockResolvedValueOnce(ids(0));
    const before = Date.now();
    await awardStampForCompletedAppointment(tx, appt());
    const exp = mockPrisma.loyaltyReward.create.mock.calls[0][0].data.expiresAt as Date;
    const days = (exp.getTime() - before) / 86_400_000;
    expect(days).toBeGreaterThan(89.99);
    expect(days).toBeLessThan(90.01);
  });

  it('expiresAt es null cuando rewardValidityDays es null', async () => {
    mockPrisma.loyaltySettings.findUnique.mockResolvedValue({ ...DEFAULTS, rewardValidityDays: null });
    mockPrisma.loyaltyStamp.findMany.mockResolvedValueOnce(ids(6)).mockResolvedValueOnce(ids(0));
    await awardStampForCompletedAppointment(tx, appt());
    expect(mockPrisma.loyaltyReward.create.mock.calls[0][0].data.expiresAt).toBeNull();
  });
});

describe('getCard', () => {
  it('marca vencidas antes de leer y devuelve la forma esperada', async () => {
    const order: string[] = [];
    const rewards = [{ id: 'r1', status: 'AVAILABLE', earnedAt: new Date(), expiresAt: null }];
    mockPrisma.loyaltyReward.updateMany.mockImplementation(async () => { order.push('expire'); return { count: 0 }; });
    mockPrisma.loyaltyStamp.count.mockImplementation(async () => { order.push('count'); return 4; });
    mockPrisma.loyaltyReward.findMany.mockImplementation(async () => { order.push('rewards'); return rewards; });

    const card = await getCard('c1');

    expect(order[0]).toBe('expire');
    expect(mockPrisma.loyaltyReward.updateMany).toHaveBeenCalledWith({
      where: { userId: 'c1', status: 'AVAILABLE', expiresAt: { lt: expect.any(Date) } },
      data: { status: 'EXPIRED' },
    });
    expect(mockPrisma.loyaltyStamp.count).toHaveBeenCalledWith({ where: { userId: 'c1', rewardId: null } });
    expect(mockPrisma.loyaltyReward.findMany).toHaveBeenCalledWith({
      where: { userId: 'c1' },
      orderBy: { earnedAt: 'desc' },
      take: 20,
      select: { id: true, status: true, earnedAt: true, expiresAt: true },
    });
    expect(card).toEqual({ isActive: true, stampsRequired: 6, freeStamps: 4, rewards });
  });
});

async function catchErr(fn: () => Promise<unknown>): Promise<{ statusCode: number; message: string }> {
  try {
    await fn();
  } catch (e) {
    return e as { statusCode: number; message: string };
  }
  throw new Error('Se esperaba un error pero la promesa resolvió');
}

describe('reserveReward', () => {
  const reward = (over: Record<string, unknown> = {}) => ({ id: 'r1', userId: 'c1', status: 'AVAILABLE', expiresAt: null, ...over });
  const service = { countsForLoyalty: true };

  beforeEach(() => {
    mockPrisma.loyaltyReward.findUnique.mockResolvedValue(reward());
    mockPrisma.loyaltyReward.updateMany.mockResolvedValue({ count: 1 });
  });

  it('reserva una recompensa válida (AVAILABLE -> RESERVED)', async () => {
    await reserveReward(tx, 'c1', 'r1', service);
    expect(mockPrisma.loyaltyReward.updateMany).toHaveBeenCalledWith({
      where: { id: 'r1', status: 'AVAILABLE' },
      data: { status: 'RESERVED' },
    });
  });

  it('acepta una recompensa con vencimiento futuro', async () => {
    mockPrisma.loyaltyReward.findUnique.mockResolvedValue(reward({ expiresAt: new Date(Date.now() + 86_400_000) }));
    await expect(reserveReward(tx, 'c1', 'r1', service)).resolves.toBeUndefined();
  });

  it('404 si la recompensa es de otro cliente', async () => {
    mockPrisma.loyaltyReward.findUnique.mockResolvedValue(reward({ userId: 'OTRO' }));
    const err = await catchErr(() => reserveReward(tx, 'c1', 'r1', service));
    expect(err.statusCode).toBe(404);
    expect(mockPrisma.loyaltyReward.updateMany).not.toHaveBeenCalled();
  });

  it('404 si no existe', async () => {
    mockPrisma.loyaltyReward.findUnique.mockResolvedValue(null);
    const err = await catchErr(() => reserveReward(tx, 'c1', 'r1', service));
    expect(err.statusCode).toBe(404);
  });

  it('400 si el servicio no suma para fidelidad', async () => {
    const err = await catchErr(() => reserveReward(tx, 'c1', 'r1', { countsForLoyalty: false }));
    expect(err.statusCode).toBe(400);
    expect(err.message).toMatch(/no aplica/i);
    expect(mockPrisma.loyaltyReward.updateMany).not.toHaveBeenCalled();
  });

  it('400 si está vencida y la marca EXPIRED', async () => {
    mockPrisma.loyaltyReward.findUnique.mockResolvedValue(reward({ expiresAt: new Date(Date.now() - 1000) }));
    const err = await catchErr(() => reserveReward(tx, 'c1', 'r1', service));
    expect(err.statusCode).toBe(400);
    expect(err.message).toMatch(/venci/i);
    expect(mockPrisma.loyaltyReward.updateMany).toHaveBeenCalledWith({
      where: { id: 'r1', status: 'AVAILABLE' },
      data: { status: 'EXPIRED' },
    });
  });

  it.each(['RESERVED', 'REDEEMED'])('409 si ya está %s', async (status) => {
    mockPrisma.loyaltyReward.findUnique.mockResolvedValue(reward({ status }));
    const err = await catchErr(() => reserveReward(tx, 'c1', 'r1', service));
    expect(err.statusCode).toBe(409);
    expect(mockPrisma.loyaltyReward.updateMany).not.toHaveBeenCalled();
  });

  it('409 si otra reserva la tomó antes (count === 0)', async () => {
    mockPrisma.loyaltyReward.updateMany.mockResolvedValue({ count: 0 });
    const err = await catchErr(() => reserveReward(tx, 'c1', 'r1', service));
    expect(err.statusCode).toBe(409);
  });
});

describe('releaseRewardForCancelledAppointment', () => {
  beforeEach(() => {
    mockPrisma.loyaltyReward.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.appointment.update.mockResolvedValue({});
  });

  it('vuelve a AVAILABLE y deja la cita sin loyaltyRewardId', async () => {
    mockPrisma.loyaltyReward.findUnique.mockResolvedValue({ id: 'r1', status: 'RESERVED', expiresAt: null });
    await releaseRewardForCancelledAppointment(tx, { id: 'a1', loyaltyRewardId: 'r1' });
    expect(mockPrisma.loyaltyReward.updateMany).toHaveBeenCalledWith({
      where: { id: 'r1', status: 'RESERVED' },
      data: { status: 'AVAILABLE' },
    });
    expect(mockPrisma.appointment.update).toHaveBeenCalledWith({ where: { id: 'a1' }, data: { loyaltyRewardId: null } });
  });

  it('pasa a EXPIRED si ya venció, y también limpia la cita', async () => {
    mockPrisma.loyaltyReward.findUnique.mockResolvedValue({ id: 'r1', status: 'RESERVED', expiresAt: new Date(Date.now() - 1000) });
    await releaseRewardForCancelledAppointment(tx, { id: 'a1', loyaltyRewardId: 'r1' });
    expect(mockPrisma.loyaltyReward.updateMany).toHaveBeenCalledWith({
      where: { id: 'r1', status: 'RESERVED' },
      data: { status: 'EXPIRED' },
    });
    expect(mockPrisma.appointment.update).toHaveBeenCalledWith({ where: { id: 'a1' }, data: { loyaltyRewardId: null } });
  });

  it('si la recompensa no está RESERVED no la toca, pero limpia la cita', async () => {
    mockPrisma.loyaltyReward.findUnique.mockResolvedValue({ id: 'r1', status: 'REDEEMED', expiresAt: null });
    await releaseRewardForCancelledAppointment(tx, { id: 'a1', loyaltyRewardId: 'r1' });
    expect(mockPrisma.loyaltyReward.updateMany).not.toHaveBeenCalled();
    expect(mockPrisma.appointment.update).toHaveBeenCalledWith({ where: { id: 'a1' }, data: { loyaltyRewardId: null } });
  });

  it('sin recompensa no hace nada', async () => {
    await releaseRewardForCancelledAppointment(tx, { id: 'a1', loyaltyRewardId: null });
    expect(mockPrisma.loyaltyReward.findUnique).not.toHaveBeenCalled();
    expect(mockPrisma.loyaltyReward.updateMany).not.toHaveBeenCalled();
    expect(mockPrisma.appointment.update).not.toHaveBeenCalled();
  });
});

describe('redeemRewardForCompletedAppointment', () => {
  it('RESERVED pasa a REDEEMED', async () => {
    mockPrisma.loyaltyReward.updateMany.mockResolvedValue({ count: 1 });
    await redeemRewardForCompletedAppointment(tx, { loyaltyRewardId: 'r1' });
    expect(mockPrisma.loyaltyReward.updateMany).toHaveBeenCalledWith({
      where: { id: 'r1', status: 'RESERVED' },
      data: { status: 'REDEEMED' },
    });
  });

  it('sin recompensa no hace nada', async () => {
    await redeemRewardForCompletedAppointment(tx, { loyaltyRewardId: null });
    expect(mockPrisma.loyaltyReward.updateMany).not.toHaveBeenCalled();
  });

  it('con count === 0 avisa pero no lanza', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockPrisma.loyaltyReward.updateMany.mockResolvedValue({ count: 0 });
    await expect(redeemRewardForCompletedAppointment(tx, { loyaltyRewardId: 'r1' })).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith('[loyalty] recompensa no estaba RESERVED', 'r1');
    warn.mockRestore();
  });
});

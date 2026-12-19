import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Prisma } from '@prisma/client';

// Prisma mockeado: probamos la lógica de sellos y recompensas sin base de datos.
const { mockPrisma, mockNotify } = vi.hoisted(() => ({
  mockPrisma: {
    loyaltySettings: { findUnique: vi.fn(), upsert: vi.fn() },
    loyaltyStamp: {
      findUnique: vi.fn(), create: vi.fn(), createMany: vi.fn(), findMany: vi.fn(),
      updateMany: vi.fn(), deleteMany: vi.fn(), count: vi.fn(),
    },
    loyaltyAdjustment: { create: vi.fn(), findMany: vi.fn() },
    user: { findUnique: vi.fn() },
    loyaltyReward: { create: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
    appointment: { update: vi.fn() },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  },
  mockNotify: { notifyLoyaltyRewardEarned: vi.fn() },
}));

vi.mock('../lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('./notification.service', () => mockNotify);

import {
  getSettings, awardStampForCompletedAppointment, getCard,
  reserveReward, releaseRewardForCancelledAppointment, redeemRewardForCompletedAppointment,
  adjustStamps, getAdminCard, updateSettings,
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
  mockPrisma.$transaction.mockImplementation(async (cb: (t: unknown) => unknown) => cb(mockPrisma));
  mockNotify.notifyLoyaltyRewardEarned.mockResolvedValue(undefined);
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

describe('adjustStamps', () => {
  const client = { id: 'c1', role: 'CLIENT', name: 'Ana', email: 'ana@x.cl' };

  beforeEach(() => {
    mockPrisma.user.findUnique.mockResolvedValue(client);
    mockPrisma.loyaltyAdjustment.create.mockResolvedValue({ id: 'adj1', delta: 3, reason: 'Cortesía' });
    mockPrisma.loyaltyStamp.createMany.mockResolvedValue({ count: 3 });
    mockPrisma.loyaltyReward.updateMany.mockResolvedValue({ count: 0 });
    mockPrisma.loyaltyStamp.count.mockResolvedValue(0);
    mockPrisma.loyaltyReward.findMany.mockResolvedValue([]);
  });

  it('+3 con 4 libres y umbral 6: crea ajuste y 3 sellos, 1 recompensa y envía correo', async () => {
    mockPrisma.loyaltyStamp.findMany
      .mockResolvedValueOnce(ids(6))
      .mockResolvedValueOnce(ids(1));
    const res = await adjustStamps('admin1', 'c1', 3, 'Cortesía');

    expect(mockPrisma.$queryRaw).toHaveBeenCalledOnce();
    expect(mockPrisma.loyaltyAdjustment.create).toHaveBeenCalledWith({
      data: { userId: 'c1', adminId: 'admin1', delta: 3, reason: 'Cortesía' },
    });
    expect(mockPrisma.loyaltyStamp.createMany).toHaveBeenCalledWith({
      data: [0, 1, 2].map(() => ({ userId: 'c1', adjustmentId: 'adj1' })),
    });
    expect(mockPrisma.loyaltyReward.create).toHaveBeenCalledOnce();
    expect(res.rewardsCreated).toHaveLength(1);
    expect(res.adjustment).toMatchObject({ id: 'adj1' });
    expect(res.card).toMatchObject({ isActive: true, stampsRequired: 6 });
    expect(mockNotify.notifyLoyaltyRewardEarned).toHaveBeenCalledWith(
      { name: 'Ana', email: 'ana@x.cl' },
      { expiresAt: expect.any(Date) },
    );
  });

  it('+2 con programa inactivo: sellos libres, sin recompensa ni correo', async () => {
    mockPrisma.loyaltySettings.findUnique.mockResolvedValue({ ...DEFAULTS, isActive: false });
    const res = await adjustStamps('admin1', 'c1', 2, 'Cortesía');
    expect(mockPrisma.loyaltyStamp.createMany).toHaveBeenCalled();
    expect(mockPrisma.loyaltyReward.create).not.toHaveBeenCalled();
    expect(res.rewardsCreated).toEqual([]);
    expect(mockNotify.notifyLoyaltyRewardEarned).not.toHaveBeenCalled();
  });

  it('un fallo del correo no rompe el ajuste', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockPrisma.loyaltyStamp.findMany.mockResolvedValueOnce(ids(6)).mockResolvedValueOnce(ids(0));
    mockNotify.notifyLoyaltyRewardEarned.mockRejectedValue(new Error('smtp'));
    await expect(adjustStamps('admin1', 'c1', 3, 'Cortesía')).resolves.toBeDefined();
    await Promise.resolve();
    expect(err).toHaveBeenCalledWith('[email:loyalty]', expect.any(Error));
    err.mockRestore();
  });

  it('-2 con 3 libres: borra los 2 más recientes solo si siguen libres', async () => {
    mockPrisma.loyaltyAdjustment.create.mockResolvedValue({ id: 'adj2', delta: -2 });
    mockPrisma.loyaltyStamp.findMany.mockResolvedValue(ids(2));
    mockPrisma.loyaltyStamp.deleteMany.mockResolvedValue({ count: 2 });
    await adjustStamps('admin1', 'c1', -2, 'Error de carga');
    expect(mockPrisma.loyaltyStamp.findMany).toHaveBeenCalledWith({
      where: { userId: 'c1', rewardId: null },
      orderBy: { createdAt: 'desc' },
      take: 2,
      select: { id: true },
    });
    expect(mockPrisma.loyaltyStamp.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['s0', 's1'] }, rewardId: null },
    });
    expect(mockPrisma.loyaltyStamp.createMany).not.toHaveBeenCalled();
    expect(mockPrisma.loyaltyReward.create).not.toHaveBeenCalled();
  });

  it('-4 con 3 libres: 400 y no crea ajuste', async () => {
    mockPrisma.loyaltyStamp.findMany.mockResolvedValue(ids(3));
    const err = await catchErr(() => adjustStamps('admin1', 'c1', -4, 'Error de carga'));
    expect(err.statusCode).toBe(400);
    expect(err.message).toBe('El ajuste dejaría la tarjeta en negativo');
    expect(mockPrisma.loyaltyAdjustment.create).not.toHaveBeenCalled();
    expect(mockPrisma.loyaltyStamp.deleteMany).not.toHaveBeenCalled();
  });

  it('409 si deleteMany borra un número distinto', async () => {
    mockPrisma.loyaltyStamp.findMany.mockResolvedValue(ids(2));
    mockPrisma.loyaltyStamp.deleteMany.mockResolvedValue({ count: 1 });
    const err = await catchErr(() => adjustStamps('admin1', 'c1', -2, 'Error de carga'));
    expect(err.statusCode).toBe(409);
  });

  it('404 si el usuario no existe', async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);
    const err = await catchErr(() => adjustStamps('admin1', 'zz', 1, 'Cortesía'));
    expect(err.statusCode).toBe(404);
    expect(mockPrisma.loyaltyAdjustment.create).not.toHaveBeenCalled();
  });

  it('400 si el usuario no es CLIENT', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ ...client, role: 'BARBER' });
    const err = await catchErr(() => adjustStamps('admin1', 'c1', 1, 'Cortesía'));
    expect(err.statusCode).toBe(400);
    expect(err.message).toBe('Solo los clientes tienen tarjeta de fidelidad');
    expect(mockPrisma.loyaltyAdjustment.create).not.toHaveBeenCalled();
  });
});

describe('getAdminCard', () => {
  beforeEach(() => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'c1', role: 'CLIENT' });
    mockPrisma.loyaltyReward.updateMany.mockResolvedValue({ count: 0 });
    mockPrisma.loyaltyStamp.count.mockResolvedValue(2);
    mockPrisma.loyaltyReward.findMany.mockResolvedValue([]);
  });

  it('devuelve la tarjeta con sellos y ajustes (últimos 50)', async () => {
    const stamps = [{ id: 's1' }];
    const adjustments = [{ id: 'a1' }];
    mockPrisma.loyaltyStamp.findMany.mockResolvedValue(stamps);
    mockPrisma.loyaltyAdjustment.findMany.mockResolvedValue(adjustments);

    const card = await getAdminCard('c1');

    expect(card).toMatchObject({ isActive: true, stampsRequired: 6, freeStamps: 2, rewards: [], stamps, adjustments });
    expect(mockPrisma.loyaltyStamp.findMany).toHaveBeenCalledWith({
      where: { userId: 'c1' },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true, createdAt: true, rewardId: true, adjustmentId: true,
        appointment: { select: { id: true, startAt: true, service: { select: { name: true } } } },
        barber: { select: { id: true, user: { select: { name: true } } } },
      },
    });
    expect(mockPrisma.loyaltyAdjustment.findMany).toHaveBeenCalledWith({
      where: { userId: 'c1' },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, delta: true, reason: true, createdAt: true, admin: { select: { id: true, name: true } } },
    });
  });

  it('404 si no existe y 400 si no es cliente', async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);
    expect((await catchErr(() => getAdminCard('zz'))).statusCode).toBe(404);
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'b1', role: 'ADMIN' });
    expect((await catchErr(() => getAdminCard('b1'))).statusCode).toBe(400);
  });
});

describe('updateSettings', () => {
  it('hace upsert con los datos recibidos', async () => {
    const row = { id: 1, isActive: true, stampsRequired: 4, rewardValidityDays: null };
    mockPrisma.loyaltySettings.upsert.mockResolvedValue(row);
    const res = await updateSettings({ stampsRequired: 4, rewardValidityDays: null });
    expect(mockPrisma.loyaltySettings.upsert).toHaveBeenCalledWith({
      where: { id: 1 },
      update: { stampsRequired: 4, rewardValidityDays: null },
      create: { id: 1, stampsRequired: 4, rewardValidityDays: null },
    });
    expect(res).toBe(row);
  });
});

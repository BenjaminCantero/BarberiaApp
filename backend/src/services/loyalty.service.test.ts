import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Prisma } from '@prisma/client';

// Prisma mockeado: probamos la lógica de sellos y recompensas sin base de datos.
const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    loyaltySettings: { findUnique: vi.fn() },
    loyaltyStamp: { findUnique: vi.fn(), create: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    loyaltyReward: { create: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));

vi.mock('../lib/prisma', () => ({ prisma: mockPrisma }));

import { getSettings, awardStampForCompletedAppointment, getCard } from './loyalty.service';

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

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockPrisma, mockHash, tx } = vi.hoisted(() => {
  const tx = {
    user: { update: vi.fn() },
    refreshToken: { deleteMany: vi.fn() },
  };
  return {
    tx,
    mockHash: vi.fn(),
    mockPrisma: {
      barber: { findUnique: vi.fn() },
      user: { findUnique: vi.fn(), count: vi.fn() },
      appointment: { findMany: vi.fn(), groupBy: vi.fn(), count: vi.fn() },
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    },
  };
});

vi.mock('../lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('bcryptjs', () => ({ default: { hash: mockHash } }));

import { getReports, listAllAppointments, updateBarberAccount } from './admin.service';

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.barber.findUnique.mockResolvedValue({
    userId: 'user-1',
    user: { email: 'actual@example.com' },
  });
  tx.user.update.mockResolvedValue({ id: 'user-1' });
  mockHash.mockResolvedValue('hash-seguro');
});

describe('updateBarberAccount', () => {
  it('cifra la contraseña y cierra las sesiones existentes', async () => {
    await updateBarberAccount('barber-1', { password: 'Segura123' });
    expect(mockHash).toHaveBeenCalledWith('Segura123', 12);
    expect(tx.user.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'user-1' },
      data: expect.objectContaining({ passwordHash: 'hash-seguro' }),
    }));
    expect(tx.refreshToken.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
  });

  it('rechaza un correo que pertenece a otra cuenta', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'otro-user' });
    await expect(updateBarberAccount('barber-1', { email: 'OCUPADO@example.com' }))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('no permite editar una cuenta sin perfil de barbero', async () => {
    mockPrisma.barber.findUnique.mockResolvedValue(null);
    await expect(updateBarberAccount('inexistente', { name: 'Nuevo nombre' }))
      .rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('getReports', () => {
  const appt = (pricePaid: number, loyaltyRewardId: string | null, day = '2026-06-10T15:00:00.000Z') => ({
    startAt: new Date(day),
    pricePaid,
    loyaltyRewardId,
    service: { id: 's1', name: 'Corte' },
    barber: { id: 'b1', user: { name: 'Leo' } },
  });

  beforeEach(() => {
    mockPrisma.appointment.groupBy.mockResolvedValue([{ status: 'COMPLETED', _count: { status: 3 } }]);
    mockPrisma.user.count.mockResolvedValue(0);
  });

  it('suma pricePaid (incluido un corte gratis con 0) y cuenta freeCutsRedeemed', async () => {
    mockPrisma.appointment.findMany
      .mockResolvedValueOnce([appt(10000, null), appt(0, 'r1'), appt(5000, null)])
      .mockResolvedValueOnce([{ pricePaid: 8000 }, { pricePaid: 0 }]);
    const r = await getReports('2026-06-01', '2026-06-30');
    expect(r.revenue).toBe(15000);
    expect(r.completed).toBe(3);
    expect(r.averageTicket).toBe(5000);
    expect(r.freeCutsRedeemed).toBe(1);
    expect(r.previousRevenue).toBe(8000);
    expect(r.topServices[0]).toMatchObject({ count: 3, revenue: 15000 });
    expect(r.topBarbers[0]).toMatchObject({ count: 3, revenue: 15000 });
    expect(r.revenueByDay).toEqual([{ date: '2026-06-10', revenue: 15000 }]);
  });

  it('sin cortes gratis freeCutsRedeemed es 0', async () => {
    mockPrisma.appointment.findMany
      .mockResolvedValueOnce([appt(10000, null)])
      .mockResolvedValueOnce([]);
    const r = await getReports('2026-06-01', '2026-06-30');
    expect(r.freeCutsRedeemed).toBe(0);
    expect(r.revenue).toBe(10000);
  });
});

describe('listAllAppointments', () => {
  it('devuelve pricePaid y loyaltyRewardId (escalares de la cita, sin select que los excluya)', async () => {
    const row = {
      id: 'a1', pricePaid: '0', loyaltyRewardId: 'r1',
      client: { name: 'Ana', email: 'ana@x.cl', phone: null },
    };
    mockPrisma.appointment.findMany.mockResolvedValue([row]);
    mockPrisma.appointment.count.mockResolvedValue(1);

    const res = await listAllAppointments({ page: 1, limit: 20 } as Parameters<typeof listAllAppointments>[0]);

    const args = mockPrisma.appointment.findMany.mock.calls[0][0];
    expect(args.select).toBeUndefined();
    expect(args.include).toBeDefined();
    expect(res.appointments[0]).toMatchObject({ pricePaid: '0', loyaltyRewardId: 'r1' });
  });
});

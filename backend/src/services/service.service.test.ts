import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: { service: { create: vi.fn(), update: vi.fn(), findUnique: vi.fn() } },
}));
vi.mock('../lib/prisma', () => ({ prisma: mockPrisma }));

import { createService, updateService } from './service.service';

beforeEach(() => vi.clearAllMocks());

describe('countsForLoyalty en servicios', () => {
  it('createService lo pasa a Prisma', async () => {
    const data = { name: 'Corte', durationMin: 30, price: 10000, countsForLoyalty: true };
    await createService(data);
    expect(mockPrisma.service.create).toHaveBeenCalledWith({ data });
  });

  it('updateService lo pasa a Prisma', async () => {
    mockPrisma.service.findUnique.mockResolvedValue({ id: 's1' });
    await updateService('s1', { countsForLoyalty: false });
    expect(mockPrisma.service.update).toHaveBeenCalledWith({ where: { id: 's1' }, data: { countsForLoyalty: false } });
  });
});

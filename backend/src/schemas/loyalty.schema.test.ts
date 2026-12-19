import { describe, expect, it } from 'vitest';
import { adjustStampsSchema, updateLoyaltySettingsSchema, userIdParamsSchema } from './loyalty.schema';
import { createServiceSchema, updateServiceSchema } from './service.schema';

const UUID = '3f2b8c1e-5a4d-4b6e-9c7a-1d2e3f4a5b6c';

describe('updateLoyaltySettingsSchema', () => {
  const ok = (body: unknown) => updateLoyaltySettingsSchema.safeParse({ body }).success;

  it('acepta los límites válidos', () => {
    expect(ok({ stampsRequired: 2 })).toBe(true);
    expect(ok({ stampsRequired: 20 })).toBe(true);
    expect(ok({ rewardValidityDays: 7 })).toBe(true);
    expect(ok({ rewardValidityDays: 365 })).toBe(true);
    expect(ok({ rewardValidityDays: null })).toBe(true);
    expect(ok({ isActive: false })).toBe(true);
  });

  it.each([
    [{ stampsRequired: 1 }],
    [{ stampsRequired: 21 }],
    [{ stampsRequired: 2.5 }],
    [{ rewardValidityDays: 6 }],
    [{ rewardValidityDays: 366 }],
    [{ isActive: 'si' }],
  ])('rechaza %j', (body) => {
    expect(ok(body)).toBe(false);
  });

  it('rechaza un body vacío con el mensaje esperado', () => {
    const res = updateLoyaltySettingsSchema.safeParse({ body: {} });
    expect(res.success).toBe(false);
    if (!res.success) expect(res.error.errors[0].message).toBe('Envía al menos un campo');
  });
});

describe('userIdParamsSchema', () => {
  it('exige uuid', () => {
    expect(userIdParamsSchema.safeParse({ params: { id: UUID } }).success).toBe(true);
    expect(userIdParamsSchema.safeParse({ params: { id: 'abc' } }).success).toBe(false);
  });
});

describe('adjustStampsSchema', () => {
  const parse = (body: unknown, id = UUID) => adjustStampsSchema.safeParse({ params: { id }, body });

  it('acepta delta en los límites y motivo válido', () => {
    expect(parse({ delta: 20, reason: 'Cortesía' }).success).toBe(true);
    expect(parse({ delta: -20, reason: 'Error de carga' }).success).toBe(true);
    expect(parse({ delta: 1, reason: 'abc' }).success).toBe(true);
  });

  it.each([0, -21, 21, 1.5])('rechaza delta %s', (delta) => {
    expect(parse({ delta, reason: 'Motivo válido' }).success).toBe(false);
  });

  it('mensaje de delta 0', () => {
    const res = parse({ delta: 0, reason: 'Motivo válido' });
    expect(res.success).toBe(false);
    if (!res.success) expect(res.error.errors[0].message).toBe('El ajuste no puede ser 0');
  });

  it.each(['', '  ', 'ab', ' a '])('rechaza motivo %j', (reason) => {
    const res = parse({ delta: 1, reason });
    expect(res.success).toBe(false);
    if (!res.success) expect(res.error.errors[0].message).toBe('El motivo es obligatorio (3 a 200 caracteres)');
  });

  it('rechaza motivo de más de 200 caracteres', () => {
    expect(parse({ delta: 1, reason: 'a'.repeat(201) }).success).toBe(false);
    expect(parse({ delta: 1, reason: 'a'.repeat(200) }).success).toBe(true);
  });

  it('rechaza id no uuid', () => {
    expect(parse({ delta: 1, reason: 'Motivo' }, 'xyz').success).toBe(false);
  });
});

describe('countsForLoyalty en servicios', () => {
  it('se acepta al crear y al editar', () => {
    const base = { name: 'Corte', durationMin: 30, price: 10000 };
    expect(createServiceSchema.parse({ body: { ...base, countsForLoyalty: true } }).body.countsForLoyalty).toBe(true);
    expect(updateServiceSchema.parse({ body: { countsForLoyalty: false } }).body.countsForLoyalty).toBe(false);
  });

  it('rechaza valores no booleanos', () => {
    expect(updateServiceSchema.safeParse({ body: { countsForLoyalty: 'si' } }).success).toBe(false);
  });
});

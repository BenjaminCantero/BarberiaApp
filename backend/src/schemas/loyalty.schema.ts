import { z } from 'zod';

// Los rangos coinciden con los CHECK de la tabla loyalty_settings.
export const updateLoyaltySettingsSchema = z.object({
  body: z
    .object({
      isActive: z.boolean().optional(),
      stampsRequired: z.number().int().min(2).max(20).optional(),
      rewardValidityDays: z.number().int().min(7).max(365).nullable().optional(),
    })
    .refine((b) => Object.values(b).some((v) => v !== undefined), 'Envía al menos un campo'),
});

export const userIdParamsSchema = z.object({
  params: z.object({ id: z.string().uuid('ID de usuario inválido') }),
});

export const adjustStampsSchema = z.object({
  params: userIdParamsSchema.shape.params,
  body: z.object({
    delta: z
      .number()
      .int()
      .min(-20)
      .max(20)
      .refine((v) => v !== 0, 'El ajuste no puede ser 0'),
    reason: z.string().trim().min(3, 'El motivo es obligatorio (3 a 200 caracteres)').max(200, 'El motivo es obligatorio (3 a 200 caracteres)'),
  }),
});

export type UpdateLoyaltySettingsInput = z.infer<typeof updateLoyaltySettingsSchema>['body'];
export type AdjustStampsInput = z.infer<typeof adjustStampsSchema>['body'];

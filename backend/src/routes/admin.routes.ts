import { Router } from 'express';
import { authenticate, authorize } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';
import {
  changeRoleSchema,
  changeStatusSchema,
  createBarberSchema,
  updateBarberAccountSchema,
  adminAppointmentQuerySchema,
  reportsQuerySchema,
} from '../schemas/admin.schema';
import { adjustStampsSchema, updateLoyaltySettingsSchema, userIdParamsSchema } from '../schemas/loyalty.schema';
import { createServiceSchema, updateServiceSchema } from '../schemas/service.schema';
import * as adminController from '../controllers/admin.controller';
import * as portfolioController from '../controllers/portfolio.controller';
import { portfolioReviewQuerySchema, portfolioReviewSchema } from '../schemas/portfolio.schema';

const router = Router();

// Todos los endpoints requieren ADMIN
router.use(authenticate, authorize('ADMIN'));

// Estadísticas
router.get('/stats', adminController.getStats);

// Reportes de negocio (ingresos, ocupación, top servicios/barberos)
router.get('/reports', validate(reportsQuerySchema), adminController.getReports);

// Usuarios
router.get('/users', adminController.listUsers);
router.patch('/users/:id/role', validate(changeRoleSchema), adminController.changeUserRole);
router.patch('/users/:id/status', validate(changeStatusSchema), adminController.changeUserStatus);

// Fidelidad
/**
 * @swagger
 * /admin/loyalty/settings:
 *   get:
 *     summary: Configuración del programa de fidelidad (solo admin)
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Configuración vigente
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 isActive: { type: boolean }
 *                 stampsRequired: { type: integer, minimum: 2, maximum: 20 }
 *                 rewardValidityDays: { type: integer, nullable: true, minimum: 7, maximum: 365 }
 */
router.get('/loyalty/settings', adminController.getLoyaltySettings);

/**
 * @swagger
 * /admin/loyalty/settings:
 *   patch:
 *     summary: Actualizar la configuración del programa de fidelidad (solo admin)
 *     description: >
 *       Envía al menos un campo. Bajar `stampsRequired` no genera recompensas al instante:
 *       se generan en el próximo sello o ajuste de cada cliente.
 *       `rewardValidityDays` en null significa que las recompensas no vencen.
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               isActive: { type: boolean }
 *               stampsRequired: { type: integer, minimum: 2, maximum: 20 }
 *               rewardValidityDays: { type: integer, nullable: true, minimum: 7, maximum: 365 }
 *     responses:
 *       200:
 *         description: Configuración actualizada
 *       400:
 *         description: Datos inválidos
 */
router.patch('/loyalty/settings', validate(updateLoyaltySettingsSchema), adminController.updateLoyaltySettings);

/**
 * @swagger
 * /admin/users/{id}/loyalty:
 *   get:
 *     summary: Tarjeta de fidelidad de un cliente con sus últimos sellos y ajustes (solo admin)
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Tarjeta (isActive, stampsRequired, freeStamps, rewards) más stamps y adjustments (últimos 50)
 *       400:
 *         description: ID inválido o el usuario no es cliente
 *       404:
 *         description: Usuario no encontrado
 */
router.get('/users/:id/loyalty', validate(userIdParamsSchema), adminController.getUserLoyalty);

/**
 * @swagger
 * /admin/users/{id}/loyalty/adjust:
 *   post:
 *     summary: Ajustar manualmente los sellos de un cliente (solo admin)
 *     description: >
 *       delta positivo suma sellos (y genera recompensas si el programa está activo);
 *       delta negativo resta sellos libres, los más recientes primero.
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [delta, reason]
 *             properties:
 *               delta:  { type: integer, minimum: -20, maximum: 20, description: "Distinto de 0" }
 *               reason: { type: string, minLength: 3, maxLength: 200 }
 *     responses:
 *       200:
 *         description: Ajuste aplicado (adjustment, rewardsCreated, card)
 *       400:
 *         description: Datos inválidos, usuario no cliente o ajuste que deja la tarjeta en negativo
 *       404:
 *         description: Usuario no encontrado
 *       409:
 *         description: La tarjeta cambió mientras tanto
 */
router.post('/users/:id/loyalty/adjust', validate(adjustStampsSchema), adminController.adjustUserLoyalty);

// Crear barbero desde usuario existente
router.post('/barbers', validate(createBarberSchema), adminController.createBarber);
router.patch('/barbers/:id/account', validate(updateBarberAccountSchema), adminController.updateBarberAccount);

// Todas las citas
router.get('/appointments', validate(adminAppointmentQuerySchema), adminController.listAppointments);

// Servicios (admin ve todos, incluso inactivos)
router.get('/services', adminController.listServices);
router.post('/services', validate(createServiceSchema), adminController.createService);
router.patch('/services/:id', validate(updateServiceSchema), adminController.updateService);
router.delete('/services/:id', adminController.deleteService);

// Moderación del portafolio
router.get('/portfolio', validate(portfolioReviewQuerySchema), portfolioController.listForReview);
router.patch('/portfolio/:photoId', validate(portfolioReviewSchema), portfolioController.review);

export default router;

import { Router } from 'express';
import { authenticate, authorize } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';
import { updateProfileSchema, changePasswordSchema } from '../schemas/user.schema';
import * as userController from '../controllers/user.controller';

const router = Router();

router.get('/me', authenticate, userController.getMe);
/**
 * @swagger
 * /users/me/loyalty:
 *   get:
 *     summary: Tarjeta de fidelidad del cliente (sellos libres y recompensas)
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Estado de la tarjeta
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 isActive:
 *                   type: boolean
 *                 stampsRequired:
 *                   type: integer
 *                 freeStamps:
 *                   type: integer
 *                 rewards:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                         format: uuid
 *                       status:
 *                         type: string
 *                         enum: [AVAILABLE, RESERVED, REDEEMED, EXPIRED]
 *                       earnedAt:
 *                         type: string
 *                         format: date-time
 *                       expiresAt:
 *                         type: string
 *                         format: date-time
 *                         nullable: true
 *       401:
 *         description: No autenticado
 *       403:
 *         description: Solo clientes
 */
router.get('/me/loyalty', authenticate, authorize('CLIENT'), userController.getMyLoyalty);
router.patch('/me', authenticate, validate(updateProfileSchema), userController.updateMe);
router.patch('/me/password', authenticate, validate(changePasswordSchema), userController.changePassword);

export default router;

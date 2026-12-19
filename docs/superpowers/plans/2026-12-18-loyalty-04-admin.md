# Ítem 4 — Backend de administración de fidelidad

Spec: `docs/superpowers/specs/2026-12-18-tarjeta-fidelidad-design.md`, secciones 2 (reglas 4, 8 y 9), 4.1, 4.4, 4.7 y 6.

- Rama: `feat/loyalty-04-admin`, creada desde `origin/pruebas/fidelidad`.
- El PR va contra `pruebas/fidelidad`, **nunca contra `main`**.
- No unir.

## Alcance

**Entra:**
- `GET /api/admin/loyalty/settings`
- `PATCH /api/admin/loyalty/settings`
- `GET /api/admin/users/:id/loyalty`
- `POST /api/admin/users/:id/loyalty/adjust`
- `countsForLoyalty` al crear y editar servicios.
- `pricePaid` y `loyaltyRewardId` en `listAllAppointments`, para la etiqueta del ítem 6.
- Corrección del Swagger de reservas.
- Swagger de los endpoints nuevos y sus tests.

**No entra:** frontend (ítems 5 y 6).

**Restricciones:**
- No se crean migraciones ni se toca `prisma/schema.prisma`.
- No se toca producción.
- No se unen PRs.

## Decisiones de Claude

1. **Refactor del bucle de recompensas.**
   - Extraer de `awardStampForCompletedAppointment` el bucle "mientras haya `stampsRequired` sellos libres, crear recompensa y asignar" a una función interna `generateRewards(tx, userId, settings)`, que devuelve las recompensas creadas.
   - La usan `awardStampForCompletedAppointment` y `adjustStamps`.
   - El comportamiento de `award` no cambia: sus tests actuales deben seguir pasando sin modificaciones de fondo.
2. **Bloqueo.** `adjustStamps` también bloquea la fila del cliente con `SELECT id FROM users WHERE id = $1 FOR UPDATE`, igual que `award`. Así los ajustes y los sellos por cita quedan en serie.
3. **Ajuste positivo (`delta > 0`).**
   - Crear el `LoyaltyAdjustment` y después `delta` sellos con `adjustmentId` y sin `appointmentId` ni `barberId`.
   - Luego, si el programa está activo, llamar a `generateRewards`. Si está inactivo, los sellos quedan libres y no se generan recompensas (regla 8).
4. **Ajuste negativo (`delta < 0`).**
   - Contar los sellos libres. Si son menos que `|delta|`: `AppError(400, 'El ajuste dejaría la tarjeta en negativo')`.
   - Si alcanzan, crear el `LoyaltyAdjustment` y borrar los `|delta|` sellos libres **más recientes** (`orderBy createdAt desc`) con `deleteMany where { id in ids, rewardId: null }`.
   - Si `count` no coincide con `|delta|`: `AppError(409, 'La tarjeta cambió mientras tanto. Inténtalo de nuevo.')`.
   - El rastro queda en `loyalty_adjustments`. Borrar un sello que venía de una cita es válido: la cita sigue `COMPLETED` y no puede volver a completarse.
5. **Destinatario del ajuste.**
   - El usuario debe existir y tener rol `CLIENT`.
   - Si no existe: `AppError(404, 'Usuario no encontrado')`.
   - Si no es cliente: `AppError(400, 'Solo los clientes tienen tarjeta de fidelidad')`.
   - La misma validación aplica a `GET /admin/users/:id/loyalty`.
6. **Correo.** Las recompensas generadas por un ajuste envían `notifyLoyaltyRewardEarned` después del commit, con `.catch` y log `[email:loyalty]`, igual que en `updateAppointmentStatus`.
7. **Bajar `stampsRequired`.** No genera recompensas al instante. Se generan en el próximo sello o ajuste de cada cliente; el bucle ya cubre el caso. Documentarlo en el Swagger del PATCH.
8. **Params.** Validar `:id` como uuid con un schema zod de `params`. El middleware `validate` ya parsea `params`.

## Tareas

### 1. `backend/src/services/loyalty.service.ts`

- **`generateRewards`:** según la decisión 1.
- **`getAdminCard(userId)`:**
  - Aplicar la validación de la decisión 5.
  - Devolver `{ ...getCard(userId), stamps, adjustments }`, donde:
    - `stamps`: últimos 50 por `createdAt desc`, con `select { id, createdAt, rewardId, adjustmentId, appointment: { select: { id, startAt, service: { select: { name } } } }, barber: { select: { id, user: { select: { name } } } } }`.
    - `adjustments`: últimos 50 por `createdAt desc`, con `select { id, delta, reason, createdAt, admin: { select: { id, name } } }`.
- **`adjustStamps(adminId, userId, delta, reason)`:**
  - Usar `prisma.$transaction` y aplicar las decisiones 2 a 5.
  - Devolver `{ adjustment, rewardsCreated, card }`, donde `card` es `getCard(userId)` leído después del commit.
  - Enviar los correos de la decisión 6 después del commit.
- **`updateSettings(data)`:**
  - `prisma.loyaltySettings.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } })`.
  - Devolver la fila.

### 2. Schemas (`backend/src/schemas/loyalty.schema.ts`, nuevo)

- **`updateLoyaltySettingsSchema`:**
  - `body` con `isActive: z.boolean().optional()`.
  - `stampsRequired: z.number().int().min(2).max(20).optional()`.
  - `rewardValidityDays: z.number().int().min(7).max(365).nullable().optional()`.
  - `.refine` que exija al menos un campo, con el mensaje "Envía al menos un campo".
  - Los rangos coinciden con los CHECK de la base.
- **`userIdParamsSchema`:** `params: { id: z.string().uuid('ID de usuario inválido') }`.
- **`adjustStampsSchema`:**
  - `params` igual a `userIdParamsSchema`.
  - `body` con `delta: z.number().int().min(-20).max(20).refine(v => v !== 0, 'El ajuste no puede ser 0')`.
  - `reason: z.string().trim().min(3).max(200)`, con el mensaje "El motivo es obligatorio (3 a 200 caracteres)".
- **Tests** en `loyalty.schema.test.ts`: límites válidos e inválidos de cada campo, body vacío en PATCH, `delta` 0, -21 y 21, y motivo vacío o de 2 caracteres.

### 3. Rutas y controlador

- **`backend/src/routes/admin.routes.ts`**, que ya usa `authenticate` y `authorize('ADMIN')`:
  - `router.get('/loyalty/settings', adminController.getLoyaltySettings)`
  - `router.patch('/loyalty/settings', validate(updateLoyaltySettingsSchema), adminController.updateLoyaltySettings)`
  - `router.get('/users/:id/loyalty', validate(userIdParamsSchema), adminController.getUserLoyalty)`
  - `router.post('/users/:id/loyalty/adjust', validate(adjustStampsSchema), adminController.adjustUserLoyalty)`. El `adminId` sale de `req.user!.userId`.
- **`backend/src/controllers/admin.controller.ts`:** el mismo patrón try/next.
- **Swagger:** los 4 endpoints con bloques `@swagger`, tag `Admin`, en el estilo de `appointment.routes.ts` y `user.routes.ts`.

### 4. Servicios (`countsForLoyalty`)

- **`backend/src/schemas/service.schema.ts`:** `countsForLoyalty: z.boolean().optional()` en el schema de crear y en el de editar.
- **`service.service.ts`:** no necesita cambios, porque pasa `data` directo. Confirmarlo con un test.
- **Swagger** de `service.routes.ts`: documentar el campo en el POST y el PATCH.

### 5. Otros

- **`admin.service.ts`, `listAllAppointments`:** agregar `pricePaid: true` y `loyaltyRewardId: true` al `select`.
- **`appointment.routes.ts`:** cambiar "Cita creada con estado PENDING" por "Cita creada con estado CONFIRMED".

### 6. Tests (vitest, Prisma mockeado)

**`loyalty.service.test.ts`:**
- **`adjustStamps`:**
  - Un ajuste +3 con 4 sellos libres y umbral 6 crea el ajuste y 3 sellos, genera 1 recompensa y envía el correo.
  - Un ajuste +2 con el programa inactivo no genera recompensa.
  - Un ajuste -2 con 3 sellos libres borra los 2 más recientes.
  - Un ajuste -4 con 3 sellos libres da 400 y no crea ningún ajuste.
  - Un usuario inexistente da 404; un usuario que no es `CLIENT` da 400.
  - Si `deleteMany` devuelve un `count` distinto, da 409.
- **`getAdminCard`:** devuelve la tarjeta con `stamps` y `adjustments`, y valida el rol.
- **`updateSettings`:** hace `upsert` con los datos recibidos.
- **Regresión:** los tests actuales de `award` siguen pasando después del refactor.

**`admin.service.test.ts`:** `listAllAppointments` incluye `pricePaid` y `loyaltyRewardId` en el `select`.

**Schemas:** los de la tarea 2.

## Verificación (evidencia en el PR)

- **Backend:**
  - `npm ci`
  - `npx prisma generate`
  - `npx tsc --noEmit`
  - `npm test`, con el conteo
  - `npm run build`
- **Frontend:** `npm ci && npm run build`.
- **CI del PR en verde:** `gh pr checks <n> --watch --interval 15`.
- **Prueba manual recomendada con Postgres local en Docker (puerto 55432):**
  - Preparar con `migrate deploy` + `db:seed`, y con el endpoint o el servicio poner `countsForLoyalty` del corte en `true`.
  - Pasos:
    1. Hacer un ajuste +6 a un cliente: 1 recompensa.
    2. Ajuste -1 con 0 sellos libres: 400.
    3. Hacer un PATCH a la configuración con `stampsRequired` en 1: 400. Con 4: OK.
    4. Hacer un GET de la tarjeta de admin: incluye sellos y ajustes.
  - Al terminar, borrar el contenedor.

## Entrega

- Commits en inglés, conventional commits. El plan va en el primer commit.
- `git push -u origin feat/loyalty-04-admin`.
- `gh pr create --base pruebas/fidelidad`, con el cuerpo en español: resumen, evidencia, decisiones y "No unir sin aprobación del dueño".
- No unir.

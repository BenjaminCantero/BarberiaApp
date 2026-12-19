# Ítem 2 — Otorgar sellos de fidelidad

Spec: `docs/superpowers/specs/2026-12-18-tarjeta-fidelidad-design.md` (secciones 2, 4.1, 4.2, 4.4, 4.5, 6).

- Rama: `feat/loyalty-02-sellos`, creada desde `origin/pruebas/fidelidad`.
- El PR va contra `pruebas/fidelidad`, **nunca contra `main`**.
- No unir. El dueño prueba y aprueba.

## Alcance

**Entra:**
- `loyalty.service.ts` con `getSettings`, `awardStampForCompletedAppointment` y `getCard`.
- La transacción en `updateAppointmentStatus`.
- `GET /api/users/me/loyalty`.
- El correo de recompensa ganada.
- Los tests.

**No entra (ítem 3 o posteriores):**
- `useLoyaltyRewardId` al reservar.
- `reserveReward`, `releaseRewardForCancelledAppointment` y `redeemRewardForCompletedAppointment`.
- Cambios en reportes o en `APPOINTMENT_SELECT`.
- Endpoints de admin.
- Frontend.

**Restricciones:**
- Sin migraciones. No tocar `prisma/schema.prisma`.
- Sin tocar producción (Supabase, Render, Vercel).
- Sin unir PRs.

## Desviaciones respecto de la spec (decididas por Claude)

1. **P2002 dentro de la transacción.** En PostgreSQL, un error dentro de una transacción interactiva la aborta, así que no se puede capturar `P2002` y seguir usando el mismo `tx`. Por eso:
   - `awardStampForCompletedAppointment` primero busca un sello existente con `tx.loyaltyStamp.findUnique({ where: { appointmentId } })` y, si existe, devuelve `{ stampAwarded: false, rewardsCreated: [] }`.
   - La restricción única sigue como red de seguridad. Si salta `P2002`, la transacción entera se revierte y la ruta responde el 409 de carrera que ya existe.
   - En la práctica no ocurre, porque el compare-and-set de `updateMany` deja que solo una petición complete la cita.
2. **Concurrencia entre citas del mismo cliente.** Si se completan dos citas del mismo cliente a la vez, las dos transacciones podrían ver los mismos sellos libres y generar dos recompensas. Para evitarlo, al inicio de `awardStampForCompletedAppointment` (solo cuando la cita es elegible) se bloquea la fila del cliente:
   ```ts
   await tx.$queryRaw`SELECT id FROM users WHERE id = ${clientId} FOR UPDATE`;
   ```
   Así las asignaciones de sellos a recompensas del mismo cliente quedan en serie.

## Tareas

### 1. `backend/src/services/loyalty.service.ts` (nuevo)

Tipos: usar `Prisma.TransactionClient` para `tx`.

- **`getSettings(tx = prisma)`:**
  - `tx.loyaltySettings.findUnique({ where: { id: 1 } })`.
  - Si no existe (no debería, la migración la crea), devolver los valores por defecto `{ isActive: true, stampsRequired: 6, rewardValidityDays: 90 }`. No crear la fila.
- **`awardStampForCompletedAppointment(tx, appt)`**, con `appt: { id, clientId, barberId, pricePaid, service: { countsForLoyalty } }`:
  1. Si `clientId` es nulo, o `!service.countsForLoyalty`, o `Number(pricePaid) <= 0`, devolver `{ stampAwarded: false, rewardsCreated: [] }`. `pricePaid` es `Prisma.Decimal`; compara con `new Prisma.Decimal(pricePaid).lte(0)` o con `Number(...)`.
  2. Leer la configuración con `getSettings(tx)`. Si `!isActive`, devolver lo mismo que en el paso 1.
  3. Bloquear la fila del cliente con `FOR UPDATE` (ver desviación 2).
  4. Si ya hay un sello para la cita, devolver no otorgado.
  5. Crear el sello: `tx.loyaltyStamp.create({ data: { userId: clientId, appointmentId: id, barberId } })`.
  6. Bucle:
     - Leer los sellos libres: `findMany({ where: { userId, rewardId: null }, orderBy: { createdAt: 'asc' }, take: stampsRequired, select: { id: true } })`.
     - Si son menos que `stampsRequired`, salir.
     - Si no, crear la recompensa con `expiresAt = rewardValidityDays == null ? null : now + rewardValidityDays días`.
     - Asignarla con `tx.loyaltyStamp.updateMany({ where: { id: { in: ids }, rewardId: null }, data: { rewardId: reward.id } })`.
     - Si `count !== stampsRequired`, lanzar `AppError(409, 'La tarjeta cambió mientras tanto. Inténtalo de nuevo.')`.
     - Agregar la recompensa a `rewardsCreated`.
  7. Devolver `{ stampAwarded: true, rewardsCreated }`.
- **`getCard(userId)`:**
  1. Marcar vencidas: `prisma.loyaltyReward.updateMany({ where: { userId, status: 'AVAILABLE', expiresAt: { lt: new Date() } }, data: { status: 'EXPIRED' } })`.
  2. Leer la configuración.
  3. Contar los sellos libres: `count({ where: { userId, rewardId: null } })`.
  4. Leer las recompensas: `findMany({ where: { userId }, orderBy: { earnedAt: 'desc' }, take: 20, select: { id, status, earnedAt, expiresAt } })`.
  5. Devolver `{ isActive, stampsRequired, freeStamps, rewards }`.

### 2. `backend/src/services/appointment.service.ts` — `updateAppointmentStatus`

- **Lectura inicial:** ampliar el `findUnique` para traer además `pricePaid` y `service: { select: { countsForLoyalty: true } }`.
- **Transacción:** envolver en `prisma.$transaction(async (tx) => { ... })` el compare-and-set (`tx.appointment.updateMany`, con el mismo 409 si `count === 0`). Si `newStatus === 'COMPLETED'`, llamar después a `loyalty.awardStampForCompletedAppointment(tx, appointment)` dentro de la misma transacción.
- **Después del commit:** leer `updated` igual que hoy. Enviar los correos actuales y, por cada recompensa de `rewardsCreated`, `notifications.notifyLoyaltyRewardEarned(...)` con `.catch((err) => console.error('[email:loyalty]', err))`.
  - El destinatario es el cliente (`updated.client`). Si no hay cliente, no se envía.
- **Contrato de la ruta:** no cambia la respuesta ni los mensajes de error existentes.

### 3. `backend/src/services/notification.service.ts`

`notifyLoyaltyRewardEarned(user: { name: string; email: string }, reward: { expiresAt: Date | null })`:
- Asunto: "¡Ganaste un corte gratis en ${SHOP_NAME}!".
- Cuerpo: usar `layout`, `paragraph` y `note` como en `sendPasswordResetEmail`, con `escapeHtml` para el nombre.
- Debe decir que puede usarlo al reservar un corte. Si `expiresAt` existe, mostrar "Válido hasta {formatDay(expiresAt)}"; si no, decir que no vence.

### 4. Endpoint `GET /api/users/me/loyalty`

- **Ruta:** en `user.routes.ts`, `router.get('/me/loyalty', authenticate, authorize('CLIENT'), userController.getMyLoyalty)`.
- **Controlador:** en `user.controller.ts`, con el mismo patrón try/next, llamar a `loyaltyService.getCard(req.user!.userId)`.
- **Swagger:** agregar un bloque `@swagger` con el mismo estilo que `appointment.routes.ts` (tag Users, bearerAuth, respuesta 200 con la forma de la tarjeta).

### 5. Tests (vitest, Prisma mockeado)

**`backend/src/services/loyalty.service.test.ts` (nuevo)**

Mockear `../lib/prisma` y pasar un `tx` mock con `loyaltySettings`, `loyaltyStamp`, `loyaltyReward` y `$queryRaw`. Casos:
- Una cita elegible crea 1 sello; con 5 sellos libres previos y umbral 6, crea 1 recompensa y asigna exactamente 6 sellos.
- Con umbral 3 y 7 sellos libres, el bucle crea 2 recompensas.
- Una cita que ya tiene sello devuelve no otorgado, sin `create`.
- No suman sello: un invitado (`clientId` nulo), un servicio que no suma, `pricePaid = 0` y el programa inactivo. En esos casos no hay `create` ni `$queryRaw`.
- Si `updateMany` devuelve un `count` distinto del umbral, lanza 409.
- `expiresAt` queda en 90 días con la configuración por defecto, y en `null` cuando `rewardValidityDays` es null.
- `getCard` marca vencidas antes de leer y devuelve la forma esperada.

**`backend/src/services/appointment.service.test.ts` (ampliar)**

Agregar `vi.mock('./loyalty.service')` y el mock de `notifyLoyaltyRewardEarned`. Casos:
- Completar llama a `awardStampForCompletedAppointment` dentro de `$transaction`.
- Confirmar o cancelar no lo llama.
- Si se crea una recompensa, envía `notifyLoyaltyRewardEarned` al cliente.
- Si `count === 0`, devuelve 409 y no otorga sello.
- Los tests existentes de `updateAppointmentStatus` siguen pasando; ajustar sus mocks a la transacción si hace falta.

## Verificación (evidencia obligatoria en el PR)

En `backend/`:
- `npm ci`
- `npx prisma generate`
- `npx tsc --noEmit`
- `npm test`, con el número de tests
- `npm run build`

En `frontend/`: `npm ci && npm run build`. No debería cambiar nada, pero es lo que corre la CI.

Opcional, recomendado: una prueba manual con Postgres local en Docker.
- Base: `docker run -d --name loyalty02-db -e POSTGRES_USER=barber -e POSTGRES_PASSWORD=barber -e POSTGRES_DB=barber_booking -p 55432:5432 postgres:16-alpine`.
- Preparar: `migrate deploy` y luego `db:seed`.
- Probar: completar 6 citas de un cliente y comprobar 6 sellos, 1 recompensa `AVAILABLE` y la respuesta de `GET /api/users/me/loyalty`.
- Al terminar, borrar el contenedor.

## Entrega

- Commits en inglés, conventional commits. Este plan entra en el primer commit.
- Push de `feat/loyalty-02-sellos` y PR contra `pruebas/fidelidad` con `gh pr create --base pruebas/fidelidad`. El cuerpo va en español, con un resumen, la evidencia de verificación y las desviaciones.
- No unir.

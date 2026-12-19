# Ítem 3 — Canje del corte gratis y reportes con `pricePaid`

Spec: `docs/superpowers/specs/2026-12-18-tarjeta-fidelidad-design.md`, secciones 2 (reglas 6 y 7), 4.1, 4.2, 4.3, 4.7 y 6.

- Rama: `feat/loyalty-03-canje`, creada desde `origin/pruebas/fidelidad`.
- PR contra `pruebas/fidelidad`, **nunca contra `main`**. No unir.

## Alcance

**Entra:**
- `useLoyaltyRewardId` al reservar.
- `reserveReward`, `releaseRewardForCancelledAppointment` y `redeemRewardForCompletedAppointment`.
- Los efectos de fidelidad en `updateAppointmentStatus`.
- `pricePaid` y `loyaltyRewardId` en `APPOINTMENT_SELECT`.
- Reportes que suman `pricePaid`, más `freeCutsRedeemed`.
- Swagger del `POST /appointments` y tests.

**No entra:**
- Endpoints de admin para fidelidad (ítem 4).
- Frontend (ítems 5 y 6).

**Restricciones:**
- Sin migraciones ni cambios en `prisma/schema.prisma`.
- Sin producción (Supabase, Render, Vercel).
- Sin unir PRs.

## Decisiones de Claude (además de la spec)

1. **Al cancelar una cita canjeada, poner su `loyaltyRewardId` en `null`** en la misma transacción. `appointments.loyalty_reward_id` es `UNIQUE`: si la recompensa vuelve a `AVAILABLE` y el cliente la usa en otra reserva, el `create` fallaría por la restricción única si la cita cancelada siguiera apuntando a ella. La cita cancelada conserva `pricePaid = 0`; no afecta reportes porque solo suman citas `COMPLETED`.
2. **Invitados:**
   - El `guestAppointmentSchema` rechaza `useLoyaltyRewardId`. Hay que omitir el campo heredado y redefinirlo como `z.never({ errorMap: () => ({ message: 'Las reservas de invitado no pueden usar recompensas' }) }).optional()`.
   - Además, `createAppointment` lanza `AppError(400, 'Las reservas de invitado no pueden usar recompensas')` si llega `useLoyaltyRewardId` sin `clientId`, como defensa en profundidad.
   - No volver `.strict()` ningún schema existente.
3. **Recompensa que vence estando `RESERVED`:** si la cita se completa, se canjea igual, porque estaba vigente al reservar. Solo al cancelar se evalúa el vencimiento (regla 7).
4. **`freeCutsRedeemed`** = citas `COMPLETED` del rango con `loyaltyRewardId` no nulo. Se calcula sobre la misma lista `completed` que ya se lee: agregar `loyaltyRewardId: true` al `select`.
5. **Choque de transacciones Serializable (`P2034`):** se mantiene el mensaje actual "El horario ya está ocupado". No hay que diferenciarlo.

## Tareas

### 1. `backend/src/services/loyalty.service.ts`

- **`reserveReward(tx, userId, rewardId, service: { countsForLoyalty: boolean })`:**
  1. `tx.loyaltyReward.findUnique({ where: { id: rewardId } })`. Si no existe o `userId` no coincide: `AppError(404, 'Recompensa no encontrada')`.
  2. Si `!service.countsForLoyalty`: `AppError(400, 'Esta recompensa no aplica a este servicio')`.
  3. Si está `AVAILABLE` con `expiresAt` en el pasado: pasarla a `EXPIRED` con `updateMany where { id, status: 'AVAILABLE' }` y lanzar `AppError(400, 'Tu recompensa venció')`.
     - Cuidado: lanzar revierte la transacción, así que ese `EXPIRED` no persiste. Está bien: `getCard` la marcará después. Lo importante es el 400.
  4. Si el estado no es `AVAILABLE`: `AppError(409, 'La recompensa ya fue usada en otra reserva')`.
  5. `updateMany({ where: { id: rewardId, status: 'AVAILABLE' }, data: { status: 'RESERVED' } })`. Si `count === 0`, el mismo 409.
- **`releaseRewardForCancelledAppointment(tx, appt: { id, loyaltyRewardId })`:**
  - Si no hay `loyaltyRewardId`, no hace nada.
  - Si no, leer la recompensa. Si está `RESERVED`: pasarla a `EXPIRED` si `expiresAt` existe y ya pasó, o a `AVAILABLE` si no. Usar `updateMany where { id, status: 'RESERVED' }`.
  - Después, `tx.appointment.update({ where: { id: appt.id }, data: { loyaltyRewardId: null } })` (decisión 1).
- **`redeemRewardForCompletedAppointment(tx, appt: { loyaltyRewardId })`:**
  - Si hay recompensa, `updateMany({ where: { id, status: 'RESERVED' }, data: { status: 'REDEEMED' } })`.
  - Si `count === 0`, registrar `console.warn('[loyalty] recompensa no estaba RESERVED', id)` sin fallar. No se debe bloquear que el barbero complete la cita.

### 2. `backend/src/schemas/appointment.schema.ts`

- `createAppointmentSchema.body`: agregar `useLoyaltyRewardId: z.string().uuid('ID de recompensa inválido').optional()`.
- `guestAppointmentSchema`: ver la decisión 2.
- Ampliar `appointment.schema.test.ts`: el cliente acepta un uuid válido y rechaza uno inválido. El invitado rechaza el campo con cualquier valor.

### 3. `backend/src/services/appointment.service.ts`

- **`APPOINTMENT_SELECT`:** agregar `pricePaid: true` y `loyaltyRewardId: true`.
- **`createAppointment`:**
  - Aplicar el guard de la decisión 2.
  - Dentro de la transacción Serializable, después de `assertClientFree` y antes del `create`: si viene `useLoyaltyRewardId`, llamar a `loyalty.reserveReward(tx, clientId, useLoyaltyRewardId, barberService.service)` y crear la cita con `loyaltyRewardId` y `pricePaid: 0`.
  - Si no viene, mantener `pricePaid: barberService.service.price`.
  - No pasar `useLoyaltyRewardId` al `data` del `create`, porque no es columna. Hoy se desestructura `data`: agregar el campo ahí.
- **`updateAppointmentStatus`:**
  - En la lectura inicial, agregar `loyaltyRewardId: true`.
  - Dentro de la transacción existente, después del compare-and-set:
    - Si `COMPLETED`: primero `redeemRewardForCompletedAppointment`, luego `awardStampForCompletedAppointment`. Esta última ya no da sello porque `pricePaid = 0`.
    - Si `CANCELLED`: `releaseRewardForCancelledAppointment`.
- **`rescheduleAppointment`:** sin cambios de lógica. Agregar un test que confirme que el `update` no toca `pricePaid` ni `loyaltyRewardId`.
- **Swagger** del `POST /appointments` en `appointment.routes.ts`: documentar `useLoyaltyRewardId` (uuid, opcional, solo clientes).

### 4. `backend/src/services/admin.service.ts` — `getReports`

- Reemplazar todo uso de `service.price` por `pricePaid` en ingresos, ingresos anteriores, `byService`, `byBarber` y `byDay`.
  - Agregar `pricePaid: true` a los dos `select`.
  - Quitar `price` del `select` de `service` si ya no se usa.
- Agregar `freeCutsRedeemed` al resultado (decisión 4).
- `getStats` no calcula ingresos: no cambia.
- Ampliar `admin.service.test.ts`: los ingresos suman `pricePaid`, incluido un corte gratis con valor 0, y `freeCutsRedeemed` cuenta bien.

### 5. Tests (vitest, Prisma mockeado; los de la spec sección 6 que aplican)

**`loyalty.service.test.ts`:**
- `reserveReward`:
  - Válida: queda `RESERVED`.
  - Ajena: 404.
  - Inexistente: 404.
  - Vencida: 400.
  - Ya `RESERVED` o `REDEEMED`: 409.
  - `count === 0`: 409.
  - Servicio que no suma: 400.
- `release`:
  - Vuelve a `AVAILABLE`.
  - Vencida: pasa a `EXPIRED`.
  - En ambos casos pone `loyaltyRewardId` en `null`.
  - Sin recompensa: no hace nada.
- `redeem`:
  - `RESERVED` pasa a `REDEEMED`.
  - Con `count === 0` no lanza.

**`appointment.service.test.ts`:**
- Reservar con una recompensa crea la cita con `pricePaid: 0` y `loyaltyRewardId`, y llama a `reserveReward`.
- Sin recompensa, el precio del servicio se mantiene.
- Un invitado con `useLoyaltyRewardId` recibe 400.
- Completar una cita canjeada llama a `redeem` y luego a `award`.
- Cancelar una cita canjeada llama a `release`.
- Reprogramar no toca `pricePaid` ni `loyaltyRewardId`.

**Schemas y admin:** según las secciones 2 y 4.

## Verificación (evidencia obligatoria en el PR)

**Backend:**
- `npm ci`
- `npx prisma generate`
- `npx tsc --noEmit`
- `npm test`, con el conteo de tests
- `npm run build`

**Frontend:** `npm ci && npm run build`.

La CI corre sola en el PR contra `pruebas/fidelidad`: confirmar que queda en verde.

**Prueba manual recomendada**, con Postgres local en Docker en el puerto 55432:
- Preparación: `docker run -d --name loyalty03-db -e POSTGRES_USER=barber -e POSTGRES_PASSWORD=barber -e POSTGRES_DB=barber_booking -p 55432:5432 postgres:16-alpine`, después `migrate deploy` y `db:seed`, y por último `UPDATE services SET counts_for_loyalty = true WHERE id = 'svc-corte'`.
- Ciclo completo:
  1. Ganar una recompensa.
  2. Reservar con ella: `pricePaid` 0 y la recompensa queda `RESERVED`.
  3. Cancelar: vuelve a `AVAILABLE` y la cita queda sin `loyaltyRewardId`.
  4. Reservar otra vez con la misma recompensa: debe funcionar (prueba de la decisión 1).
  5. Completar: la recompensa queda `REDEEMED` y no hay sello nuevo.
  6. `getReports`: suma 0 por esa cita y `freeCutsRedeemed = 1`.
- Al terminar, borrar el contenedor.

## Entrega

- Commits en inglés, con conventional commits. El plan va en el primer commit.
- `git push -u origin feat/loyalty-03-canje`.
- `gh pr create --base pruebas/fidelidad --head feat/loyalty-03-canje`, con el cuerpo en español: resumen, evidencia, decisiones y "No unir sin aprobación del dueño".
- No unir.

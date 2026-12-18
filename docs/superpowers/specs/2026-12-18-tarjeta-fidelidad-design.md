# Tarjeta de fidelidad — diseño (Fase 1)

- Fecha: 2026-12-18
- Estado: borrador, pendiente de revisión del dueño del producto
- Alcance: solo Fase 1 (tarjeta de fidelidad). La membresía (Fase 2) tendrá su propia spec; aquí solo se fijan las decisiones de la Fase 1 que la afectan.

## 1. Objetivo

Premiar a los clientes registrados que vuelven: cada 6 cortes completados obtienen 1 corte gratis. El cliente ve su progreso en su panel y canjea la recompensa al reservar. El admin configura el programa y puede revisar y ajustar tarjetas. Los reportes de ingresos no deben contar los cortes gratis como dinero cobrado.

## 2. Reglas de negocio (decididas)

1. **Qué suma sello.** Solo citas en estado `COMPLETED`, de un cliente registrado (`clientId` no nulo), de un servicio marcado `countsForLoyalty = true`, y con `pricePaid > 0`.
   - Por tanto, un corte gratis (canjeado) no suma sello. Esta misma regla cubrirá en la Fase 2 los cortes incluidos en una membresía.
2. **Invitados.** Las reservas de invitado (`guestEmail`, sin cuenta) no suman sellos. No se fusionan por correo al registrarse.
3. **Sin retroactividad.** Solo cuentan citas completadas después del lanzamiento. La migración no crea sellos para citas antiguas.
4. **Umbral.** Al acumular `stampsRequired` sellos libres (por defecto 6) se genera 1 recompensa y esos sellos quedan consumidos por ella. El valor se lee de `LoyaltySettings`, no está fijo en el código.
5. **Vencimiento.** Los sellos no vencen. La recompensa vence `rewardValidityDays` días después de ganada (por defecto 90). Si el valor es `null`, no vence.
6. **Qué se puede canjear.** La recompensa solo sirve para un servicio con `countsForLoyalty = true` (un corte). La cita canjeada tiene `pricePaid = 0`.
7. **Ciclo de la recompensa.**
   - `AVAILABLE` → `RESERVED` al reservar una cita usándola.
   - `RESERVED` → `REDEEMED` cuando esa cita pasa a `COMPLETED`.
   - `RESERVED` → `AVAILABLE` si la cita se cancela y la recompensa no ha vencido; `RESERVED` → `EXPIRED` si ya venció.
   - `AVAILABLE` → `EXPIRED` cuando pasa `expiresAt`. Se evalúa al leer, sin job (ver 4.6).
   - Reprogramar la cita no cambia la recompensa.
8. **Programa desactivado** (`isActive = false`): no se otorgan sellos nuevos ni se generan recompensas. Las recompensas `AVAILABLE` o `RESERVED` ya existentes se pueden seguir usando.
9. **Ajustes manuales.** El admin puede sumar o restar sellos a un cliente indicando un motivo obligatorio. Cada ajuste queda registrado. Si una suma alcanza el umbral, se genera la recompensa igual que con sellos normales. Restar solo afecta sellos libres (no consumidos) y nunca deja el saldo negativo.
10. **Un sello por cita.** Garantizado por una restricción única en la base de datos.

## 3. Modelo de datos (Prisma)

Cambios sobre `backend/prisma/schema.prisma`. Todo en **una sola migración** (ítem 1).

```prisma
enum LoyaltyRewardStatus {
  AVAILABLE
  RESERVED
  REDEEMED
  EXPIRED
}

model Service {
  // ...campos actuales
  countsForLoyalty Boolean @default(false) @map("counts_for_loyalty")
}

model Appointment {
  // ...campos actuales
  pricePaid       Decimal  @map("price_paid") @db.Decimal(10, 2)
  loyaltyRewardId String?  @unique @map("loyalty_reward_id")

  loyaltyReward LoyaltyReward? @relation("RewardAppointment", fields: [loyaltyRewardId], references: [id])
  loyaltyStamp  LoyaltyStamp?
}

model LoyaltyStamp {
  id            String   @id @default(uuid())
  userId        String   @map("user_id")
  appointmentId String?  @unique @map("appointment_id") // null = ajuste manual
  barberId      String?  @map("barber_id")
  adjustmentId  String?  @map("adjustment_id")
  rewardId      String?  @map("reward_id")              // null = sello libre
  createdAt     DateTime @default(now()) @map("created_at")

  user        User               @relation(fields: [userId], references: [id], onDelete: Cascade)
  appointment Appointment?       @relation(fields: [appointmentId], references: [id], onDelete: SetNull)
  barber      Barber?            @relation(fields: [barberId], references: [id], onDelete: SetNull)
  adjustment  LoyaltyAdjustment? @relation(fields: [adjustmentId], references: [id], onDelete: SetNull)
  reward      LoyaltyReward?     @relation(fields: [rewardId], references: [id], onDelete: SetNull)

  @@index([userId, rewardId])
  @@index([barberId, createdAt])
  @@map("loyalty_stamps")
}

model LoyaltyReward {
  id        String              @id @default(uuid())
  userId    String              @map("user_id")
  status    LoyaltyRewardStatus @default(AVAILABLE)
  earnedAt  DateTime            @default(now()) @map("earned_at")
  expiresAt DateTime?           @map("expires_at")
  updatedAt DateTime            @updatedAt @map("updated_at")

  user        User           @relation(fields: [userId], references: [id], onDelete: Cascade)
  stamps      LoyaltyStamp[]
  appointment Appointment?   @relation("RewardAppointment")

  @@index([userId, status])
  @@map("loyalty_rewards")
}

model LoyaltyAdjustment {
  id        String   @id @default(uuid())
  userId    String   @map("user_id")
  adminId   String   @map("admin_id")
  delta     Int      // positivo suma, negativo resta
  reason    String
  createdAt DateTime @default(now()) @map("created_at")

  user   User           @relation("AdjustmentTarget", fields: [userId], references: [id], onDelete: Cascade)
  admin  User           @relation("AdjustmentAuthor", fields: [adminId], references: [id])
  stamps LoyaltyStamp[]

  @@index([userId, createdAt])
  @@map("loyalty_adjustments")
}

model LoyaltySettings {
  id                 Int      @id @default(1) // fila única
  isActive           Boolean  @default(true) @map("is_active")
  stampsRequired     Int      @default(6) @map("stamps_required")
  rewardValidityDays Int?     @default(90) @map("reward_validity_days")
  updatedAt          DateTime @updatedAt @map("updated_at")

  @@map("loyalty_settings")
}
```

Las relaciones inversas en `User` y `Barber` se agregan según exija Prisma.

**Migración SQL (requisitos):**
1. Agregar `price_paid` como nullable, hacer el backfill `UPDATE appointments a SET price_paid = s.price FROM services s WHERE a.service_id = s.id` y después ponerla `NOT NULL`. Debe quedar en el mismo archivo de migración.
2. Insertar la fila de `loyalty_settings` (`id = 1`) con los valores por defecto.
3. Marcar `counts_for_loyalty = true` en `svc-corte` y `svc-combo`, los ids del seed. Se confirma con el dueño antes de unir el PR. Los servicios creados desde el panel quedan en `false` y el admin los marca.
4. La migración debe ser segura de aplicar con datos reales y no puede borrar columnas ni filas.

## 4. Backend

### 4.1 Servicio nuevo: `backend/src/services/loyalty.service.ts`

Funciones (reciben `tx` cuando corren dentro de otra transacción):

- `getSettings(tx?)`: lee la fila 1.
- `awardStampForCompletedAppointment(tx, appointment)`:
  - Aplica las reglas 1, 4 y 8.
  - Crea el sello. Si la cita ya tiene sello, la restricción única lo impide: capturar `P2002` y tratarlo como "ya otorgado", sin error.
  - Mientras los sellos libres sean ≥ `stampsRequired`, crea una recompensa y asigna su `rewardId` a los `stampsRequired` sellos libres más antiguos. Es un bucle porque el admin puede bajar el umbral y dejar más sellos libres que el nuevo mínimo.
  - Devuelve `{ stampAwarded: boolean, rewardsCreated: LoyaltyReward[] }`.
- `reserveReward(tx, userId, rewardId, service)`:
  - Valida que la recompensa pertenece al usuario, está `AVAILABLE`, no venció y que `service.countsForLoyalty` es verdadero.
  - Hace la transición con `updateMany where { id, status: 'AVAILABLE' }`. Si `count === 0`, lanza 409.
- `releaseRewardForCancelledAppointment(tx, appointment)`: aplica la regla 7 (vuelve a `AVAILABLE` o pasa a `EXPIRED`).
- `redeemRewardForCompletedAppointment(tx, appointment)`: `RESERVED` → `REDEEMED`.
- `getCard(userId)`: devuelve `{ isActive, stampsRequired, freeStamps, rewards: [{ id, status, earnedAt, expiresAt }] }`. Antes de responder, marca `EXPIRED` las `AVAILABLE` vencidas.
- `adjustStamps(adminId, userId, delta, reason)`: aplica la regla 9 dentro de una transacción.
- `updateSettings(data)`: actualiza la configuración.

### 4.2 Cambios en `appointment.service.ts`

- **`createAppointment`:**
  - Nuevo campo opcional en el body: `useLoyaltyRewardId` (uuid), validado en `createAppointmentSchema`. **No se acepta** en `guestAppointmentSchema`.
  - Dentro de la transacción `Serializable` existente, antes del `create`: si viene `useLoyaltyRewardId`, llamar a `reserveReward` y crear la cita con `loyaltyRewardId` y `pricePaid = 0`. Si no viene, `pricePaid = service.price`.
- **`updateStatus`:**
  - Mover la transición atómica actual y los efectos de fidelidad a una sola `prisma.$transaction`.
  - Si `newStatus === 'COMPLETED'`: llamar a `redeemRewardForCompletedAppointment` (si la cita tiene recompensa) y a `awardStampForCompletedAppointment`.
  - Si `newStatus === 'CANCELLED'` y la cita tiene recompensa: llamar a `releaseRewardForCancelledAppointment`.
  - Por cada recompensa creada, enviar el correo **después** del commit, con `.catch` como los correos actuales.
- **`rescheduleAppointment`:** sin cambios de fidelidad. Debe conservar `pricePaid` y `loyaltyRewardId`.
- **`APPOINTMENT_SELECT`:** agregar `pricePaid` y `loyaltyRewardId`.

### 4.3 Reportes: `admin.service.ts`

`getReports` y `getStats` suman `pricePaid` en lugar de `service.price` en todos los cálculos de ingresos (`admin.service.ts:203-260`). Agregar al reporte el contador `freeCutsRedeemed` en el rango pedido.

### 4.4 Endpoints

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| GET | `/api/users/me/loyalty` | CLIENT | Tarjeta del usuario (`getCard`) |
| GET | `/api/admin/loyalty/settings` | ADMIN | Leer configuración |
| PATCH | `/api/admin/loyalty/settings` | ADMIN | Actualizar `isActive`, `stampsRequired` (2–20) y `rewardValidityDays` (null o 7–365) |
| GET | `/api/admin/users/:id/loyalty` | ADMIN | Tarjeta de un cliente, sus últimos 50 sellos (con barbero y cita) y sus ajustes |
| POST | `/api/admin/users/:id/loyalty/adjust` | ADMIN | `{ delta: int ≠ 0, entre -20 y 20, reason: string 3–200 }` |

Además, el `PATCH` de servicios del admin acepta `countsForLoyalty`. Todo body y query se valida con zod siguiendo el patrón de `schemas/*.schema.ts`. Hay que documentar Swagger como en las rutas existentes.

### 4.5 Correo

Agregar `notifyLoyaltyRewardEarned(user, reward)` en `notification.service.ts` con el mismo estilo de plantilla. Debe incluir la fecha de vencimiento si existe.

### 4.6 Vencimiento

Sin job nuevo. El vencimiento se evalúa de forma perezosa en `getCard` y en `reserveReward`. Un reporte de recompensas vencidas no es parte de esta fase.

### 4.7 Errores (mensajes en español, con `AppError`)

- 400: "Esta recompensa no aplica a este servicio"
- 400: "Tu recompensa venció"
- 404: "Recompensa no encontrada" (incluye las que son de otro usuario; no se revela que existen)
- 409: "La recompensa ya fue usada en otra reserva"
- 400 en el ajuste: "El ajuste dejaría la tarjeta en negativo"

## 5. Frontend

- **`api/loyalty.api.ts` y `hooks/useLoyalty.ts`**, siguiendo el patrón de los hooks y APIs actuales.
- **`components/LoyaltyCard.tsx`:**
  - Muestra `stampsRequired` casillas, con las de `freeStamps` marcadas.
  - Si hay recompensas `AVAILABLE`, muestra el aviso "Tienes N corte(s) gratis" y la fecha de vencimiento.
  - Si el programa está inactivo y no hay recompensas, no se muestra.
  - Respeta el tema claro y oscuro y `DESIGN.md`.
- **`pages/ClientDashboard.tsx`:** mostrar `LoyaltyCard` arriba de la lista de citas.
- **`pages/BookingPage.tsx`:**
  - Si el usuario está autenticado, tiene una recompensa `AVAILABLE` y el servicio elegido tiene `countsForLoyalty`, mostrar un check "Usar mi corte gratis".
  - Cuando está marcado, el precio se ve tachado y aparece "Gratis".
  - Se envía `useLoyaltyRewardId` con la recompensa que vence antes.
- **`components/AppointmentCard.tsx`:** si `loyaltyRewardId` existe, mostrar la etiqueta "Gratis · fidelidad". Visible para cliente, barbero y admin.
- **`pages/AdminDashboard.tsx`:**
  - Sección "Fidelidad": formulario de configuración y buscador de cliente que muestra su tarjeta, sus sellos (con barbero), sus ajustes y un formulario de ajuste con motivo.
  - En la edición de servicios, un toggle "Suma para fidelidad".
  - Los reportes muestran "Cortes gratis canjeados".

## 6. Tests (obligatorios por ítem, con vitest y Prisma mockeado como en `appointment.service.test.ts`)

**Backend (`loyalty.service.test.ts` y ampliación de `appointment.service.test.ts` y `admin.service.test.ts`):**
- Completar una cita elegible crea 1 sello. El 6.º sello crea la recompensa y consume exactamente 6 sellos.
- Completar dos veces la misma cita: el `P2002` se trata como ya otorgado, sin segundo sello y sin error.
- No suman sello: un invitado, un servicio que no suma, una cita con `pricePaid = 0` y el programa inactivo.
- Reservar con una recompensa válida deja `pricePaid = 0` y la recompensa `RESERVED`.
- Reservar con una recompensa ajena da 404; con una vencida, 400; con una ya reservada (`count = 0`), 409; para un servicio que no suma, 400.
- Una reserva de invitado con `useLoyaltyRewardId` es rechazada por el schema.
- Cancelar una cita canjeada devuelve la recompensa a `AVAILABLE`, o a `EXPIRED` si ya venció.
- Completar una cita canjeada deja la recompensa `REDEEMED` y no suma sello.
- Reprogramar conserva la recompensa y `pricePaid`.
- Los reportes suman `pricePaid` y cuentan `freeCutsRedeemed`.
- Ajustes: suma que alcanza el umbral, resta válida, resta que dejaría negativo (400) y motivo obligatorio.

**Verificación manual antes de aprobar el ítem 1:** aplicar la migración en una base local (`docker-compose`) o en una rama de base de datos con una copia de datos, y comprobar el backfill de `price_paid`.

El frontend no tiene test runner. Para los ítems 5 y 6 la verificación es `npm run build` y una prueba manual del flujo con capturas en el PR.

## 7. Entregas (un ítem = un PR, en orden)

1. **Migración y modelo:** schema, migración con backfill, fila de configuración, y `createAppointment` guardando `pricePaid = service.price` (obligatorio para que compile, porque la columna pasa a NOT NULL). ⚠️ Al unirla se toca producción, porque Render ejecuta `prisma migrate deploy` al arrancar (`backend/Dockerfile:35`). Requiere un respaldo de la base y la aprobación explícita del dueño.
2. **Otorgar sellos:** `loyalty.service` (otorgar, tarjeta y configuración), transacción en `updateStatus`, `GET /users/me/loyalty`, correo de recompensa y tests.
3. **Canje:** `useLoyaltyRewardId` al reservar, liberar al cancelar, canjear al completar, `pricePaid = 0` al canjear, reportes con `pricePaid` y tests.
4. **Admin backend:** endpoints de configuración, consulta y ajuste, `countsForLoyalty` en servicios, Swagger y tests.
5. **Frontend cliente:** `LoyaltyCard`, dashboard y canje en `BookingPage`.
6. **Frontend barbero y admin:** etiqueta en `AppointmentCard`, sección de fidelidad, toggle de servicio y métrica en reportes.

Los ítems 2 a 6 no llevan migraciones. Si alguno la necesitara, vuelve a requerir respaldo y aprobación.

## 8. Flujo de trabajo por ítem

1. Claude redacta el ticket del ítem (alcance, archivos, criterios de aceptación y tests) a partir de esta spec.
2. Codex (modelos 6.1) implementa en la rama `feat/loyalty-0N-<tema>` y abre el PR contra `main`. Si se queda sin uso, sigue Antigravity, y después Claude Sonnet.
3. OpenCode hace la primera revisión de calidad y seguridad.
4. Claude revisa la corrección, la concurrencia y el cumplimiento de la spec, y entrega un informe en español.
5. El dueño aprueba la unión. Nada se une ni toca producción sin su aprobación.
6. Recién entonces empieza el siguiente ítem.

## 9. Fuera de alcance (Fase 1)

- Membresía y cobros (Fase 2). Decisión anticipada: cobro manual primero; los cortes cubiertos por la membresía tendrán `pricePaid = 0` y por la regla 1 no sumarán sellos.
- Fusionar el historial de invitados al registrarse.
- Job de vencimiento y avisos de "tu recompensa vence pronto".
- Límite de un sello por cliente por día (anti-fraude). Por ahora la auditoría es manual, usando el `barberId` de cada sello.
- Configurar distintos programas por barbero o por servicio.

## 10. Riesgos

- **Migración en producción:** el backfill toca todas las citas. Es de bajo volumen, pero se hace un respaldo antes de unir el ítem 1.
- **Concurrencia:** la doble otorgación la cubren la restricción única y el `P2002`; el doble canje, la transición condicionada `updateMany` dentro de la transacción `Serializable`. Los tests con mocks no prueban concurrencia real; queda como verificación manual opcional contra una base local.
- **Fraude interno:** un barbero podría completar citas falsas. Se mitiga con la auditoría por barbero en el panel admin.

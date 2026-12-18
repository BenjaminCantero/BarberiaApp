# Fidelidad · Ítem 1: migración y modelo — Plan de implementación

> **Para agentes ejecutores:** implementa este plan tarea por tarea, en orden. Los pasos usan checkbox (`- [ ]`). No hagas nada fuera de este alcance. **No hagas merge ni despliegues**: el PR lo aprueba el dueño.

**Objetivo:** agregar a la base de datos el modelo de la tarjeta de fidelidad y el campo `Appointment.pricePaid` (con backfill), sin lógica de negocio de fidelidad todavía.

**Arquitectura:** una sola migración Prisma escrita a mano sobre lo que genera `prisma migrate dev --create-only`, con el backfill de `price_paid`, la fila única de configuración y el marcado de los servicios de corte. El único cambio de código es que `createAppointment` guarde `pricePaid = service.price`, que es necesario porque la columna pasa a ser obligatoria.

**Tech stack:** Node 20, TypeScript, Express, Prisma 5 y PostgreSQL 16 (Supabase en producción), con vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-tarjeta-fidelidad-design.md` (secciones 2, 3 y 7, ítem 1).

## Restricciones globales

- Todo el código del backend vive en `backend/`. Los comandos se ejecutan desde `backend/` salvo que se indique otra cosa.
- Los nombres de tabla y columna van en `snake_case` con `@map`/`@@map`, como en el resto del schema.
- Los mensajes y comentarios del código van en español, como en el repo.
- La migración **no puede borrar** columnas, tablas ni filas, y debe funcionar con datos reales.
- **Nunca** ejecutar migraciones contra la base de producción ni usar el `.env` de producción. Solo se usa la base local de la Tarea 1.
- Rama: `feat/loyalty-01-migracion`, creada desde `main`. El PR va contra `main`.
- Mensajes de commit en inglés, con formato conventional commits.

---

### Tarea 0: rama y documentos

**Archivos:**
- Incluir en el PR: `docs/superpowers/specs/2026-12-18-tarjeta-fidelidad-design.md` y `docs/superpowers/plans/2026-12-18-loyalty-01-migracion.md`. Si no están en tu checkout, cópialos desde `/home/beeinx/Escritorio/github/BarberiaApp/docs/superpowers/`.

- [ ] **Paso 1: crear la rama**

```bash
git switch main && git pull --ff-only
git switch -c feat/loyalty-01-migracion
```

- [ ] **Paso 2: commitear los documentos**

```bash
git add docs/superpowers/specs/2026-12-18-tarjeta-fidelidad-design.md docs/superpowers/plans/2026-12-18-loyalty-01-migracion.md
git commit -m "docs: add loyalty card spec and item 1 plan"
```

---

### Tarea 1: base local desechable

El servicio `db` de `docker-compose.yml` no expone puerto, así que se usa un contenedor aparte.

- [ ] **Paso 1: levantar Postgres local**

```bash
docker run --rm -d --name loyalty-pg \
  -e POSTGRES_USER=barber -e POSTGRES_PASSWORD=barber -e POSTGRES_DB=barber_booking \
  -p 55432:5432 postgres:16-alpine
```

- [ ] **Paso 2: exportar las URLs locales (solo en esta shell)**

```bash
export DATABASE_URL="postgresql://barber:barber@localhost:55432/barber_booking"
export DIRECT_URL="$DATABASE_URL"
```

- [ ] **Paso 3: aplicar las migraciones existentes y el seed**

```bash
cd backend
npx prisma migrate deploy
npm run db:seed
```

Esperado: todas las migraciones aplicadas sin error y el seed completado.

- [ ] **Paso 4: insertar citas de prueba para verificar el backfill después**

```bash
docker exec -i loyalty-pg psql -U barber -d barber_booking <<'SQL'
INSERT INTO appointments (id, client_id, barber_id, service_id, start_at, end_at, status, created_at, updated_at)
SELECT 'appt-test-1', u.id, b.id, 'svc-corte', now() - interval '3 days', now() - interval '3 days' + interval '30 minutes', 'COMPLETED', now(), now()
FROM users u, barbers b WHERE u.role = 'CLIENT' LIMIT 1;
INSERT INTO appointments (id, guest_name, guest_email, barber_id, service_id, start_at, end_at, status, created_at, updated_at)
SELECT 'appt-test-2', 'Invitado', 'inv@test.cl', b.id, 'svc-combo', now() + interval '3 days', now() + interval '3 days' + interval '45 minutes', 'CONFIRMED', now(), now()
FROM barbers b LIMIT 1;
SELECT id, service_id FROM appointments;
SQL
```

Esperado: 2 filas (`appt-test-1` y `appt-test-2`). Si las columnas no coinciden con el schema, ajusta el INSERT a las columnas reales de `appointments`, sin cambiar la idea.

---

### Tarea 2: schema Prisma

**Archivos:**
- Modificar: `backend/prisma/schema.prisma`

- [ ] **Paso 1: agregar el enum** (después de `enum TokenType`)

```prisma
enum LoyaltyRewardStatus {
  AVAILABLE
  RESERVED
  REDEEMED
  EXPIRED
}
```

- [ ] **Paso 2: agregar las relaciones inversas en `User`** (dentro del bloque de relaciones, después de `reviews`)

```prisma
  loyaltyStamps          LoyaltyStamp[]
  loyaltyRewards         LoyaltyReward[]
  loyaltyAdjustments     LoyaltyAdjustment[] @relation("AdjustmentTarget")
  loyaltyAdjustmentsMade LoyaltyAdjustment[] @relation("AdjustmentAuthor")
```

- [ ] **Paso 3: agregar la relación inversa en `Barber`** (después de `portfolio`)

```prisma
  loyaltyStamps LoyaltyStamp[]
```

- [ ] **Paso 4: agregar el campo en `Service`** (después de `isActive`)

```prisma
  countsForLoyalty Boolean @default(false) @map("counts_for_loyalty")
```

- [ ] **Paso 5: agregar los campos en `Appointment`**

Después de `reminderSentAt`:

```prisma
  pricePaid       Decimal  @map("price_paid") @db.Decimal(10, 2)
  loyaltyRewardId String?  @unique @map("loyalty_reward_id")
```

Después de `review  Review?`:

```prisma
  loyaltyReward LoyaltyReward? @relation("RewardAppointment", fields: [loyaltyRewardId], references: [id], onDelete: SetNull)
  loyaltyStamp  LoyaltyStamp?
```

- [ ] **Paso 6: agregar los modelos nuevos al final del archivo**

```prisma
/// Un sello de la tarjeta de fidelidad. appointmentId null = sello de ajuste manual.
/// rewardId null = sello libre (aún no consumido por una recompensa).
model LoyaltyStamp {
  id            String   @id @default(uuid())
  userId        String   @map("user_id")
  appointmentId String?  @unique @map("appointment_id")
  barberId      String?  @map("barber_id")
  adjustmentId  String?  @map("adjustment_id")
  rewardId      String?  @map("reward_id")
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

/// Corte gratis ganado al completar la tarjeta.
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

/// Ajuste manual de sellos hecho por un admin (auditoría).
model LoyaltyAdjustment {
  id        String   @id @default(uuid())
  userId    String   @map("user_id")
  adminId   String   @map("admin_id")
  delta     Int
  reason    String
  createdAt DateTime @default(now()) @map("created_at")

  user   User           @relation("AdjustmentTarget", fields: [userId], references: [id], onDelete: Cascade)
  admin  User           @relation("AdjustmentAuthor", fields: [adminId], references: [id])
  stamps LoyaltyStamp[]

  @@index([userId, createdAt])
  @@map("loyalty_adjustments")
}

/// Configuración del programa de fidelidad. Fila única (id = 1).
model LoyaltySettings {
  id                 Int      @id @default(1)
  isActive           Boolean  @default(true) @map("is_active")
  stampsRequired     Int      @default(6) @map("stamps_required")
  rewardValidityDays Int?     @default(90) @map("reward_validity_days")
  updatedAt          DateTime @updatedAt @map("updated_at")

  @@map("loyalty_settings")
}
```

- [ ] **Paso 7: formatear y validar**

```bash
npx prisma format && npx prisma validate
```

Esperado: `The schema at prisma/schema.prisma is valid`.

---

### Tarea 3: migración con backfill

**Archivos:**
- Crear: `backend/prisma/migrations/<timestamp>_loyalty_program/migration.sql`

- [ ] **Paso 1: generar la migración sin aplicarla**

```bash
npx prisma migrate dev --create-only --name loyalty_program
```

Prisma avisará que agregar `price_paid NOT NULL` sin default falla si hay filas. Es esperado: el archivo se corrige en el paso siguiente.

- [ ] **Paso 2: reemplazar el contenido de `migration.sql` por lo siguiente**

Si Prisma generó nombres distintos de índices o constraints, conserva los nombres de Prisma. Lo obligatorio son los tres bloques marcados `-- [MANUAL]`.

```sql
-- CreateEnum
CREATE TYPE "LoyaltyRewardStatus" AS ENUM ('AVAILABLE', 'RESERVED', 'REDEEMED', 'EXPIRED');

-- AlterTable
ALTER TABLE "services" ADD COLUMN "counts_for_loyalty" BOOLEAN NOT NULL DEFAULT false;

-- [MANUAL] price_paid: se crea nullable, se rellena con el precio actual del servicio y luego se hace obligatoria.
ALTER TABLE "appointments" ADD COLUMN "price_paid" DECIMAL(10,2);
ALTER TABLE "appointments" ADD COLUMN "loyalty_reward_id" TEXT;
UPDATE "appointments" a SET "price_paid" = s."price" FROM "services" s WHERE a."service_id" = s."id";
ALTER TABLE "appointments" ALTER COLUMN "price_paid" SET NOT NULL;

-- CreateTable
CREATE TABLE "loyalty_stamps" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "appointment_id" TEXT,
    "barber_id" TEXT,
    "adjustment_id" TEXT,
    "reward_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "loyalty_stamps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_rewards" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "status" "LoyaltyRewardStatus" NOT NULL DEFAULT 'AVAILABLE',
    "earned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "loyalty_rewards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_adjustments" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "admin_id" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "loyalty_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "stamps_required" INTEGER NOT NULL DEFAULT 6,
    "reward_validity_days" INTEGER DEFAULT 90,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "loyalty_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "appointments_loyalty_reward_id_key" ON "appointments"("loyalty_reward_id");
CREATE UNIQUE INDEX "loyalty_stamps_appointment_id_key" ON "loyalty_stamps"("appointment_id");
CREATE INDEX "loyalty_stamps_user_id_reward_id_idx" ON "loyalty_stamps"("user_id", "reward_id");
CREATE INDEX "loyalty_stamps_barber_id_created_at_idx" ON "loyalty_stamps"("barber_id", "created_at");
CREATE INDEX "loyalty_rewards_user_id_status_idx" ON "loyalty_rewards"("user_id", "status");
CREATE INDEX "loyalty_adjustments_user_id_created_at_idx" ON "loyalty_adjustments"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_loyalty_reward_id_fkey" FOREIGN KEY ("loyalty_reward_id") REFERENCES "loyalty_rewards"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "loyalty_stamps" ADD CONSTRAINT "loyalty_stamps_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "loyalty_stamps" ADD CONSTRAINT "loyalty_stamps_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "loyalty_stamps" ADD CONSTRAINT "loyalty_stamps_barber_id_fkey" FOREIGN KEY ("barber_id") REFERENCES "barbers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "loyalty_stamps" ADD CONSTRAINT "loyalty_stamps_adjustment_id_fkey" FOREIGN KEY ("adjustment_id") REFERENCES "loyalty_adjustments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "loyalty_stamps" ADD CONSTRAINT "loyalty_stamps_reward_id_fkey" FOREIGN KEY ("reward_id") REFERENCES "loyalty_rewards"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "loyalty_rewards" ADD CONSTRAINT "loyalty_rewards_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "loyalty_adjustments" ADD CONSTRAINT "loyalty_adjustments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "loyalty_adjustments" ADD CONSTRAINT "loyalty_adjustments_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- [MANUAL] Fila única de configuración con los valores por defecto del programa.
INSERT INTO "loyalty_settings" ("id", "is_active", "stamps_required", "reward_validity_days", "updated_at")
VALUES (1, true, 6, 90, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

-- [MANUAL] Servicios que suman sello: corte y combo (ids del seed). Servicios creados
-- desde el panel quedan en false y el admin los marca (ítem 4).
UPDATE "services" SET "counts_for_loyalty" = true WHERE "id" IN ('svc-corte', 'svc-combo');
```

- [ ] **Paso 3: aplicar en la base local**

```bash
npx prisma migrate dev
```

Esperado: `Your database is now in sync with your schema.` sin pedir un reset. Si pide un reset, detente: el SQL no coincide con el schema. Corrige el SQL, no el schema.

- [ ] **Paso 4: verificar el backfill y los datos iniciales**

```bash
docker exec -i loyalty-pg psql -U barber -d barber_booking <<'SQL'
SELECT id, service_id, price_paid FROM appointments ORDER BY id;
SELECT count(*) AS sin_precio FROM appointments WHERE price_paid IS NULL;
SELECT * FROM loyalty_settings;
SELECT id, counts_for_loyalty FROM services ORDER BY id;
SQL
```

Esperado:
- `appt-test-1` con `price_paid` 15000.00 y `appt-test-2` con 22000.00;
- `sin_precio = 0`;
- 1 fila de configuración `(1, t, 6, 90, ...)`;
- `svc-corte` y `svc-combo` en `t`, `svc-barba` en `f`.

- [ ] **Paso 5: verificar que no hay drift**

```bash
npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "$DATABASE_URL"
```

Esperado: `No difference detected.` Si falla por la shadow DB, crea una base vacía `shadow` en el mismo contenedor (`docker exec loyalty-pg createdb -U barber shadow`) y úsala en `--shadow-database-url`.

- [ ] **Paso 6: commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat(db): add loyalty program schema and appointment price_paid backfill"
```

---

### Tarea 4: `createAppointment` guarda `pricePaid`

**Archivos:**
- Modificar: `backend/src/services/appointment.service.ts:65-69`
- Test: `backend/src/services/appointment.service.test.ts:200-213`

**Interfaces:**
- Produce: toda cita nueva tiene `pricePaid = barberService.service.price` (tipo `Prisma.Decimal`). El ítem 3 cambiará ese valor a 0 cuando se use una recompensa.

- [ ] **Paso 1: escribir el test que falla**

En `appointment.service.test.ts`, dentro de `describe('createAppointment')`, reemplazar el test `'crea la cita cuando no hay colisión'` por:

```ts
  it('crea la cita cuando no hay colisión y guarda el precio cobrado', async () => {
    mockPrisma.barber.findUnique.mockResolvedValue({ id: 'b1', isActive: true });
    mockPrisma.barberService.findUnique.mockResolvedValue({ service: { durationMin: 30, price: 15000 } });
    mockPrisma.schedule.findMany.mockResolvedValue([OPEN_SCHEDULE]);
    mockPrisma.appointment.findFirst.mockResolvedValue(null); // sin colisión
    mockPrisma.appointment.create.mockResolvedValue({ id: 'new', client: { email: 'x' }, barber: { user: {} }, service: {} });

    const result = await createAppointment('c1', baseData);
    expect(result).toMatchObject({ id: 'new' });
    expect(mockPrisma.appointment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'CONFIRMED', pricePaid: 15000 }), // confirmación automática + precio
    }));
  });
```

- [ ] **Paso 2: ejecutar el test y verificar que falla**

```bash
npx vitest run src/services/appointment.service.test.ts -t "guarda el precio cobrado"
```

Esperado: FAIL, porque `data` no contiene `pricePaid`.

- [ ] **Paso 3: implementación mínima**

En `appointment.service.ts`, en el `tx.appointment.create`, reemplazar el bloque `data` por:

```ts
          data: { clientId, barberId, serviceId, startAt, endAt, notes, status: 'CONFIRMED',
            // Precio cobrado en esta cita (snapshot): los reportes suman este valor.
            pricePaid: barberService.service.price,
            guestName: guest?.name, guestEmail: guest?.email, guestPhone: guest?.phone },
```

- [ ] **Paso 4: ejecutar los tests y el build**

```bash
npx vitest run && npm run build
```

Esperado: todos los tests en PASS (los existentes también) y `tsc` sin errores. Si algún otro test de `createAppointment` falla porque su mock de `service` no trae `price`, el valor solo se reenvía, así que no debería romper. Si rompe, agrega `price: 15000` a ese mock y no cambies la lógica.

- [ ] **Paso 5: buscar otros lugares que creen citas**

```bash
grep -rn "appointment.create\b\|appointment.createMany\|appointment.upsert" src prisma --include=*.ts | grep -v "\.test\.ts"
```

Esperado: solo `appointment.service.ts`. Si aparece otro (seed u otro servicio), ese lugar también debe pasar `pricePaid`; repórtalo en el PR.

- [ ] **Paso 6: commit**

```bash
git add src/services/appointment.service.ts src/services/appointment.service.test.ts
git commit -m "feat(appointments): store price_paid snapshot on booking"
```

---

### Tarea 5: limpiar, verificar y abrir el PR

- [ ] **Paso 1: verificación final completa** (desde `backend/`)

```bash
npx prisma validate && npx vitest run && npm run build
```

Esperado: todo en verde.

- [ ] **Paso 2: apagar la base local**

```bash
docker stop loyalty-pg
```

- [ ] **Paso 3: push y PR**

```bash
git push -u origin feat/loyalty-01-migracion
gh pr create --base main --title "feat(loyalty): item 1 — schema, migration and price_paid" --body-file -
```

Cuerpo del PR, en español:

```
## Fidelidad · Ítem 1: migración y modelo

Spec: docs/superpowers/specs/2026-12-18-tarjeta-fidelidad-design.md
Plan: docs/superpowers/plans/2026-12-18-loyalty-01-migracion.md

### Cambios
- Modelos LoyaltyStamp, LoyaltyReward, LoyaltyAdjustment y LoyaltySettings, y el enum LoyaltyRewardStatus.
- Service.countsForLoyalty, Appointment.pricePaid (con backfill) y Appointment.loyaltyRewardId.
- createAppointment guarda pricePaid = precio del servicio.

### ⚠️ Producción
Al hacer merge, Render ejecuta `prisma migrate deploy` (backend/Dockerfile:35) contra la base de producción.
Requiere un respaldo previo de la base y la aprobación explícita del dueño. NO hacer merge sin eso.

### Verificación local
- Salida de las consultas de la Tarea 3, Paso 4 (pegarla aquí).
- `prisma migrate diff`: No difference detected.
- vitest y build: OK.

### Por confirmar con el dueño
- Servicios marcados como que suman sello: svc-corte y svc-combo.
```

- [ ] **Paso 4: detenerse.** No hacer merge. Reportar la URL del PR.

---

## Ítems siguientes

Los ítems 2 a 6 de la spec (sección 7) tendrán cada uno su propio plan, `docs/superpowers/plans/2026-12-18-loyalty-0N-*.md`, escrito cuando el ítem anterior esté unido. Así cada plan parte del código real en `main`.

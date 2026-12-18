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
ALTER TABLE "loyalty_stamps" ADD CONSTRAINT "loyalty_stamps_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loyalty_stamps" ADD CONSTRAINT "loyalty_stamps_barber_id_fkey" FOREIGN KEY ("barber_id") REFERENCES "barbers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "loyalty_stamps" ADD CONSTRAINT "loyalty_stamps_adjustment_id_fkey" FOREIGN KEY ("adjustment_id") REFERENCES "loyalty_adjustments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "loyalty_stamps" ADD CONSTRAINT "loyalty_stamps_reward_id_fkey" FOREIGN KEY ("reward_id") REFERENCES "loyalty_rewards"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "loyalty_rewards" ADD CONSTRAINT "loyalty_rewards_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "loyalty_adjustments" ADD CONSTRAINT "loyalty_adjustments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "loyalty_adjustments" ADD CONSTRAINT "loyalty_adjustments_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- [MANUAL] Reglas de dominio (Prisma no modela CHECK).
ALTER TABLE "loyalty_settings" ADD CONSTRAINT "loyalty_settings_singleton_chk" CHECK ("id" = 1);
ALTER TABLE "loyalty_settings" ADD CONSTRAINT "loyalty_settings_stamps_required_chk" CHECK ("stamps_required" BETWEEN 2 AND 20);
ALTER TABLE "loyalty_settings" ADD CONSTRAINT "loyalty_settings_reward_validity_days_chk" CHECK ("reward_validity_days" IS NULL OR "reward_validity_days" BETWEEN 7 AND 365);
ALTER TABLE "loyalty_adjustments" ADD CONSTRAINT "loyalty_adjustments_delta_chk" CHECK ("delta" <> 0 AND "delta" BETWEEN -20 AND 20);

-- [MANUAL] RLS activado sin políticas, igual que el resto de tablas en Supabase: bloquea la API pública; Prisma usa el rol dueño y no se ve afectado.
ALTER TABLE "loyalty_stamps" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "loyalty_rewards" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "loyalty_adjustments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "loyalty_settings" ENABLE ROW LEVEL SECURITY;

-- [MANUAL] Fila única de configuración con los valores por defecto del programa.
INSERT INTO "loyalty_settings" ("id", "is_active", "stamps_required", "reward_validity_days", "updated_at")
VALUES (1, true, 6, 90, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

-- [MANUAL] Servicios que suman sello: corte y combo (ids del seed). Servicios creados
-- desde el panel quedan en false y el admin los marca (ítem 4).
UPDATE "services" SET "counts_for_loyalty" = true WHERE "id" IN ('svc-corte', 'svc-combo');

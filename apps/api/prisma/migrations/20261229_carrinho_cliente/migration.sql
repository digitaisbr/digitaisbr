-- CreateEnum
CREATE TYPE "TipoTokenEmail" AS ENUM ('CONFIRMAR_EMAIL', 'REDEFINIR_SENHA');

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'CLIENTE';

-- AlterTable
ALTER TABLE "usuarios" ADD COLUMN     "cpfCnpj" TEXT,
ADD COLUMN     "emailConfirmadoEm" TIMESTAMP(3),
ADD COLUMN     "telefone" TEXT;

-- AlterTable
ALTER TABLE "vendas" ADD COLUMN     "compraId" TEXT;

-- CreateTable
CREATE TABLE "tokens_email" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "tipo" "TipoTokenEmail" NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "expiraEm" TIMESTAMP(3) NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tokens_email_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compras" (
    "id" TEXT NOT NULL,
    "acesso" TEXT NOT NULL,
    "usuarioId" TEXT,
    "lojaId" TEXT,
    "total" DECIMAL(10,2) NOT NULL,
    "pagamentoRef" TEXT,
    "pagamentoPix" TEXT,
    "expiraEm" TIMESTAMP(3),
    "pagoEm" TIMESTAMP(3),
    "canceladaEm" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compras_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tokens_email_tokenHash_key" ON "tokens_email"("tokenHash");

-- CreateIndex
CREATE INDEX "tokens_email_usuarioId_tipo_idx" ON "tokens_email"("usuarioId", "tipo");

-- CreateIndex
CREATE UNIQUE INDEX "compras_acesso_key" ON "compras"("acesso");

-- CreateIndex
CREATE UNIQUE INDEX "compras_pagamentoRef_key" ON "compras"("pagamentoRef");

-- CreateIndex
CREATE INDEX "compras_usuarioId_criadoEm_idx" ON "compras"("usuarioId", "criadoEm");

-- CreateIndex
CREATE INDEX "compras_expiraEm_idx" ON "compras"("expiraEm");

-- CreateIndex
CREATE INDEX "vendas_compraId_idx" ON "vendas"("compraId");

-- AddForeignKey
ALTER TABLE "tokens_email" ADD CONSTRAINT "tokens_email_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compras" ADD CONSTRAINT "compras_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compras" ADD CONSTRAINT "compras_lojaId_fkey" FOREIGN KEY ("lojaId") REFERENCES "lojas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendas" ADD CONSTRAINT "vendas_compraId_fkey" FOREIGN KEY ("compraId") REFERENCES "compras"("id") ON DELETE SET NULL ON UPDATE CASCADE;


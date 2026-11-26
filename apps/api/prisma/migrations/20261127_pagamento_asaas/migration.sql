-- CreateEnum
CREATE TYPE "StatusContaPagamento" AS ENUM ('EM_ANALISE', 'APROVADA', 'RECUSADA');

-- AlterTable
ALTER TABLE "vendas" ADD COLUMN     "divisaoNoPagamento" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "garantiaLiberadaEm" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "contas_pagamento" (
    "id" TEXT NOT NULL,
    "parceiroId" TEXT,
    "associadoId" TEXT,
    "meio" TEXT NOT NULL,
    "contaId" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "chaveCifrada" TEXT NOT NULL,
    "status" "StatusContaPagamento" NOT NULL DEFAULT 'EM_ANALISE',
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contas_pagamento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eventos_pagamento" (
    "id" TEXT NOT NULL,
    "meio" TEXT NOT NULL,
    "evento" TEXT NOT NULL,
    "cobrancaRef" TEXT,
    "payload" JSONB NOT NULL,
    "erro" TEXT,
    "recebidoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processadoEm" TIMESTAMP(3),

    CONSTRAINT "eventos_pagamento_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "contas_pagamento_parceiroId_key" ON "contas_pagamento"("parceiroId");

-- CreateIndex
CREATE UNIQUE INDEX "contas_pagamento_associadoId_key" ON "contas_pagamento"("associadoId");

-- CreateIndex
CREATE UNIQUE INDEX "contas_pagamento_contaId_key" ON "contas_pagamento"("contaId");

-- CreateIndex
CREATE UNIQUE INDEX "contas_pagamento_walletId_key" ON "contas_pagamento"("walletId");

-- CreateIndex
CREATE INDEX "eventos_pagamento_cobrancaRef_idx" ON "eventos_pagamento"("cobrancaRef");

-- AddForeignKey
ALTER TABLE "contas_pagamento" ADD CONSTRAINT "contas_pagamento_parceiroId_fkey" FOREIGN KEY ("parceiroId") REFERENCES "parceiros"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contas_pagamento" ADD CONSTRAINT "contas_pagamento_associadoId_fkey" FOREIGN KEY ("associadoId") REFERENCES "associados"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A conta é de um parceiro ou de um associado, nunca dos dois nem de ninguém
ALTER TABLE "contas_pagamento" ADD CONSTRAINT "contas_pagamento_titular_check"
    CHECK (("parceiroId" IS NULL) <> ("associadoId" IS NULL));

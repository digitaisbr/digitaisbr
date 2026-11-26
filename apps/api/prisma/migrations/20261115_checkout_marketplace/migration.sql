-- CreateEnum
CREATE TYPE "ModeloVenda" AS ENUM ('CHECKOUT', 'AFILIADO');

-- CreateEnum
CREATE TYPE "MotivoReclamacao" AS ENUM ('ARREPENDIMENTO', 'DEFEITO', 'NAO_RECEBIDO', 'OUTRO');

-- CreateEnum
CREATE TYPE "StatusReclamacao" AS ENUM ('ABERTA', 'RESOLVIDA', 'REEMBOLSADA', 'RECUSADA');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "StatusVenda" ADD VALUE 'ENVIADA';
ALTER TYPE "StatusVenda" ADD VALUE 'ENTREGUE';

-- AlterTable
ALTER TABLE "categorias_produto" ADD COLUMN     "taxaAssociacaoPct" DECIMAL(5,2) NOT NULL DEFAULT 10;

-- AlterTable
ALTER TABLE "comissoes" ADD COLUMN     "liberaEm" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "parceiros" ADD COLUMN     "carenciaDias" INTEGER NOT NULL DEFAULT 7,
ADD COLUMN     "modeloVenda" "ModeloVenda" NOT NULL DEFAULT 'CHECKOUT';

-- AlterTable
ALTER TABLE "vendas" ADD COLUMN     "acesso" TEXT,
ADD COLUMN     "clienteCpf" TEXT,
ADD COLUMN     "clienteTelefone" TEXT,
ADD COLUMN     "entrega" JSONB,
ADD COLUMN     "entregueEm" TIMESTAMP(3),
ADD COLUMN     "enviadaEm" TIMESTAMP(3),
ADD COLUMN     "expiraEm" TIMESTAMP(3),
ADD COLUMN     "liberaEm" TIMESTAMP(3),
ADD COLUMN     "modelo" "ModeloVenda" NOT NULL DEFAULT 'AFILIADO',
ADD COLUMN     "pagamentoPix" TEXT,
ADD COLUMN     "pagamentoRef" TEXT,
ADD COLUMN     "pagoEm" TIMESTAMP(3),
ADD COLUMN     "parceiroId" TEXT,
ADD COLUMN     "rastreio" TEXT,
ADD COLUMN     "valorAssociacao" DECIMAL(10,2),
ADD COLUMN     "valorParceiro" DECIMAL(10,2);

-- CreateTable
CREATE TABLE "reclamacoes" (
    "id" TEXT NOT NULL,
    "vendaId" TEXT NOT NULL,
    "motivo" "MotivoReclamacao" NOT NULL,
    "descricao" TEXT NOT NULL,
    "status" "StatusReclamacao" NOT NULL DEFAULT 'ABERTA',
    "prazoEm" TIMESTAMP(3) NOT NULL,
    "resolucao" TEXT,
    "abertaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvidaEm" TIMESTAMP(3),

    CONSTRAINT "reclamacoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "repasses_parceiro" (
    "id" TEXT NOT NULL,
    "parceiroId" TEXT NOT NULL,
    "valor" DECIMAL(12,2) NOT NULL,
    "referencia" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "repasses_parceiro_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "reclamacoes_status_prazoEm_idx" ON "reclamacoes"("status", "prazoEm");

-- CreateIndex
CREATE INDEX "repasses_parceiro_parceiroId_criadoEm_idx" ON "repasses_parceiro"("parceiroId", "criadoEm");

-- CreateIndex
CREATE UNIQUE INDEX "vendas_acesso_key" ON "vendas"("acesso");

-- CreateIndex
CREATE UNIQUE INDEX "vendas_pagamentoRef_key" ON "vendas"("pagamentoRef");

-- CreateIndex
CREATE INDEX "vendas_modelo_status_idx" ON "vendas"("modelo", "status");

-- CreateIndex
CREATE INDEX "vendas_parceiroId_liberaEm_idx" ON "vendas"("parceiroId", "liberaEm");

-- AddForeignKey
ALTER TABLE "vendas" ADD CONSTRAINT "vendas_parceiroId_fkey" FOREIGN KEY ("parceiroId") REFERENCES "parceiros"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reclamacoes" ADD CONSTRAINT "reclamacoes_vendaId_fkey" FOREIGN KEY ("vendaId") REFERENCES "vendas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repasses_parceiro" ADD CONSTRAINT "repasses_parceiro_parceiroId_fkey" FOREIGN KEY ("parceiroId") REFERENCES "parceiros"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Decisão de 12/11: a associação recebe o dinheiro da venda. Quem já integra
-- por webhook segue no modelo antigo até migrar, para não quebrar o que funciona.
UPDATE "parceiros" SET "modeloVenda" = 'AFILIADO' WHERE "webhookSecret" IS NOT NULL;

-- O parceiro de cada venda passa a ficar na própria venda.
UPDATE "vendas" v SET "parceiroId" = p."parceiroId" FROM "produtos" p WHERE p.id = v."produtoId";

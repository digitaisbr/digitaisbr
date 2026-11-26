-- AlterTable
ALTER TABLE "parceiros" ADD COLUMN     "pedidosUrl" TEXT;

-- AlterTable
ALTER TABLE "vendas" ADD COLUMN     "parceiroAvisadoEm" TIMESTAMP(3),
ADD COLUMN     "parceiroConsultadoEm" TIMESTAMP(3),
ADD COLUMN     "parceiroErro" TEXT;


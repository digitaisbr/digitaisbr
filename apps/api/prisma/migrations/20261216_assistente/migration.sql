-- CreateTable
CREATE TABLE "conversas_assistente" (
    "id" TEXT NOT NULL,
    "publico" TEXT NOT NULL,
    "usuarioId" TEXT,
    "vendaId" TEXT,
    "mensagens" JSONB NOT NULL DEFAULT '[]',
    "ticketId" TEXT,
    "tokensEntrada" INTEGER NOT NULL DEFAULT 0,
    "tokensCache" INTEGER NOT NULL DEFAULT 0,
    "tokensSaida" INTEGER NOT NULL DEFAULT 0,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "conversas_assistente_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "conversas_assistente_publico_criadoEm_idx" ON "conversas_assistente"("publico", "criadoEm");

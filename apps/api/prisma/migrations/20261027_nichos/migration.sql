-- Lista oficial de nichos, em dois níveis (categoria e subcategoria).
--
-- Até aqui o nicho era texto livre, e cada associado escrevia do seu jeito:
-- "Fitness", "fitness e saúde" e "Academia/Treino" viravam três nichos e o
-- filtro só encontrava um. A coluna "nicho" continua guardando o rótulo
-- exibido; "nichoId" aponta para o item da lista. Texto sem "nichoId" é
-- sugestão (quem escolheu "Outro"), à espera da curadoria no painel.

CREATE TABLE "nichos" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "ordem" INTEGER NOT NULL DEFAULT 0,
    "paiId" TEXT,

    CONSTRAINT "nichos_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "nichos_paiId_nome_key" ON "nichos"("paiId", "nome");
CREATE INDEX "nichos_paiId_ordem_idx" ON "nichos"("paiId", "ordem");

ALTER TABLE "nichos" ADD CONSTRAINT "nichos_paiId_fkey"
    FOREIGN KEY ("paiId") REFERENCES "nichos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "associados" ADD COLUMN "nichoId" TEXT;
CREATE INDEX "associados_nichoId_idx" ON "associados"("nichoId");
ALTER TABLE "associados" ADD CONSTRAINT "associados_nichoId_fkey"
    FOREIGN KEY ("nichoId") REFERENCES "nichos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Lista inicial: os nichos que já estavam em uso viram subcategorias,
-- agrupados em categorias. A associação ajusta tudo pela tela.
INSERT INTO "nichos" ("id", "nome", "ordem")
SELECT gen_random_uuid()::text, nome, ordem
FROM (VALUES
  ('Moda e Beleza', 1),
  ('Saúde e Bem-estar', 2),
  ('Estilo de Vida', 3),
  ('Família e Pets', 4),
  ('Entretenimento', 5),
  ('Negócios e Finanças', 6),
  ('Educação e Tecnologia', 7)
) AS c(nome, ordem);

INSERT INTO "nichos" ("id", "nome", "ordem", "paiId")
SELECT gen_random_uuid()::text, s.nome, s.ordem, pai."id"
FROM (VALUES
  ('Moda e Beleza', 'Moda', 1),
  ('Moda e Beleza', 'Beleza', 2),
  ('Saúde e Bem-estar', 'Fitness', 1),
  ('Saúde e Bem-estar', 'Saúde', 2),
  ('Saúde e Bem-estar', 'Esportes', 3),
  ('Estilo de Vida', 'Lifestyle', 1),
  ('Estilo de Vida', 'Viagens', 2),
  ('Estilo de Vida', 'Gastronomia', 3),
  ('Estilo de Vida', 'DIY & Decor', 4),
  ('Estilo de Vida', 'Fotografia', 5),
  ('Estilo de Vida', 'Sustentabilidade', 6),
  ('Família e Pets', 'Maternidade', 1),
  ('Família e Pets', 'Pets', 2),
  ('Entretenimento', 'Humor', 1),
  ('Entretenimento', 'Games', 2),
  ('Entretenimento', 'Música', 3),
  ('Negócios e Finanças', 'Finanças', 1),
  ('Negócios e Finanças', 'Empreendedorismo', 2),
  ('Educação e Tecnologia', 'Educação', 1),
  ('Educação e Tecnologia', 'Tech', 2)
) AS s(categoria, nome, ordem)
JOIN "nichos" pai ON pai."nome" = s.categoria AND pai."paiId" IS NULL;

-- Classifica quem já escreveu exatamente um nome da lista (sem diferenciar
-- maiúsculas nem espaços nas pontas). O resto fica como sugestão.
UPDATE "associados" a
SET "nichoId" = n."id", "nicho" = n."nome"
FROM "nichos" n
WHERE n."paiId" IS NOT NULL
  AND lower(trim(a."nicho")) = lower(n."nome");

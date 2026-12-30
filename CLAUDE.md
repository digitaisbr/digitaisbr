# DigitaisBR

Plataforma da associação de criadores digitais. Os associados vendem produtos de empresas parceiras pela própria loja e recebem comissão. A associação recebe o dinheiro, divide entre as partes e repassa depois da carência.

- `apps/api`: NestJS 11, Prisma 6 e PostgreSQL 16 (porta local 5434).
- `apps/web`: React 19, Vite e Ant Design 5.
- `docs/`: guias e decisões. Quem chega começa por `docs/MANUTENCAO.md`.

O `context_digitaisbr.md` conta a história e as decisões até 28/08. O pagamento (Asaas), o carrinho e o assistente vieram depois. Quando o arquivo e o código discordarem, vale o código.

## Comandos

```bash
./iniciar.sh                          # banco, API (:3000) e interface (:5173)
cd apps/api && npm run seed           # recria os dados de exemplo; APAGA o banco local

cd apps/api && npx tsc --noEmit -p .  # compila a API
cd apps/api && npx jest               # testes rápidos
cd apps/api && npm run test:e2e       # ponta a ponta; refaz o seed antes e depois
cd apps/web && npx tsc --noEmit -p .  # compila a interface
cd apps/api && npx prisma migrate dev --name descreve-a-mudanca
```

Antes de dar uma mudança por pronta, compile as duas partes e rode o `jest`. Quando ela mexer em regra de venda, comissão, pagamento ou permissão, rode também o `test:e2e` e faça o caminho na tela.

## Regras que não se quebram

**Segredos.** Chaves, senhas, tokens e o código de acesso de produção ficam só nos `.env` (que o git ignora) e no `.env.production` do servidor. Não vão para o código, para a documentação, para a base do assistente (`docs/chatbot/base-de-conhecimento.md`) nem para mensagens. Antes de um commit, confira que nenhum `.env` entrou.

**Produção.** Publicar, mexer no servidor (`digitaisbr-prod`, código em `/root/app`) ou no `.env.production` só com o OK explícito de quem pediu. Antes de publicar uma migration, faça backup do banco (o passo a passo está no `DEPLOY.md`). Só o que está no `main` vai para o ar.

**Migrations.** Nunca apague nem edite uma migration que já foi para o ar. Para desfazer algo, crie uma nova.

**Fluxo.** Faça cada mudança numa branch a partir do `main` atualizado e abra um pull request. Antes de pedir revisão, rode `/code-review` e corrija o que ele achar. Mudanças em autenticação, permissão, pagamento ou dados pessoais passam também por `/security-review`.

**Modo de demonstração.** Hoje a produção roda com `PAGAMENTO_GATEWAY=simulado` (nada é cobrado, e há botões "Simular pagamento" e "Simular entrega") e com `VITE_DEMO=1` (atalhos com as senhas das contas de exemplo na tela de entrar). As duas coisas precisam ser desligadas antes de entrar qualquer dado real.

## Dinheiro

- Valores em `Decimal`, nunca em `float`. O preço é gravado na venda (`precoUnitario`): mudar o produto não muda o histórico.
- Preço, desconto e comissão são sempre calculados no servidor. O que vem do navegador é só a escolha: produto, quantidade, cupom.
- A cobrança sai em nome do fornecedor, com split para o associado e para a associação, e o dinheiro fica retido na conta de quem emitiu a cobrança (decisão de 26/11).
- A comissão só é liberada depois da entrega mais a carência do parceiro, de no mínimo 7 dias e no máximo 90, sem reclamação aberta.
- A confirmação de pagamento tem de ser idempotente, porque o meio de pagamento reenvia o aviso.
- Uma transição fora da máquina de estados da venda responde `409`. Cada mudança de estado leva junto a comissão, o estoque e os avisos.
- As decisões, com data e motivo, estão em `docs/chatbot/base-de-conhecimento.md`. O que ainda não foi decidido fica na seção "Perguntas ainda sem resposta": nesses casos, pergunte em vez de escolher.

## Padrões do código

- **Português** nos nomes, nas mensagens e nos comentários, seguindo o que já existe (`confirmarPagamento`, `registrarEntrega`). Mensagens para o usuário em português do Brasil, dizendo o que aconteceu e o que fazer.
- **Comentários dizem o porquê**: a regra de negócio, a decisão, o risco evitado. O que o código já diz não precisa de comentário.
- **Autorização em duas camadas.** Os guards decidem pelo metadado da rota (`@Public()`, `@Roles(...)`, `@PlanoMinimo(...)`). O que depende do dado (este pedido é desta pessoa? esta loja passou do limite?) é verificado no service. Esquecer a segunda camada abre brecha de um usuário ver ou mexer nos dados de outro.
- **Entrada validada por DTO** com `class-validator` e `class-transformer`. Uma regra que o banco consegue garantir (unicidade, chave estrangeira) fica no banco, não só no código.
- **Rota pública só com código secreto** (o `acesso` do pedido), nunca com o id. Resposta pública nunca traz CPF, e-mail completo, endereço ou chave Pix de outra pessoa.
- **Integração externa (Asaas, parceiros) por trás de uma interface**, como `GatewayPagamento`, com uma versão simulada para desenvolvimento e testes.
- **Na interface:**
  - reaproveitar `TabelaRecurso`, `Cartoes`, `Pagina`, `Estado` e `Logo`;
  - filtrar, ordenar e paginar no servidor;
  - cores e fontes vêm de `apps/web/src/marca.ts`.
- **Mudou o que a pessoa vê ou uma regra?** Atualize a entrada correspondente da base do assistente, para ele não responder com a regra antiga.
- Prefira o que já existe no projeto a uma dependência nova. Se precisar de uma, diga por quê no pull request.

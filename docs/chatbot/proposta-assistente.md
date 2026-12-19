# Assistente DigitaisBR: proposta de projeto

> **Status: construído em 16/12/2026, desligado até a chave da Anthropic ser definida.** O que foi feito, como ligar e como avaliar estão no [README](README.md). Este documento continua sendo a proposta: o porquê de cada escolha e as decisões que ainda faltam (seção 12). Ele parte da [base de conhecimento](base-de-conhecimento.md), escrita com os problemas e soluções reais das conversas de desenvolvimento entre outubro e dezembro de 2026.

## 1. O problema

A plataforma ficou mais rica e mais difícil de explicar. Checkout próprio, split no Asaas, retenção até a carência, reclamações com prazo, lista de nichos, CPF obrigatório: cada um desses temas já gerou dúvidas como estas, só durante o desenvolvimento:

- "Paguei e o pedido ficou parado em Preparando."
- "Por que minha comissão está em carência?"
- "Meu saldo de saque zerou."
- "O código de acesso está inválido."
- "Deu erro interno quando cliquei em simular pagamento."

Com milhões de associados previstos, cada pergunta repetida vira fila de suporte. A maior parte delas já tem resposta conhecida.

## 2. O que o assistente faz

**Responde com base no que está escrito.** Ele usa a base de conhecimento, os manuais e as regras de negócio, e cita de onde tirou cada resposta (por exemplo, "conforme KB-010"). Quando a resposta não está na base, ele diz que não sabe, em vez de inventar.

**Consulta o caso concreto de quem pergunta.** Isso acontece só para leitura, e só com os dados que a pessoa já pode ver:
- **Comprador:** a situação do pedido dele, pelo código de acesso que está no link.
- **Associado:** as comissões dele, com a data de liberação, o status do cadastro (CPF pendente, nicho) e a loja.
- **Admin:** um pedido qualquer, as reclamações vencidas e o motivo de um estorno ter falhado.

**Passa para uma pessoa quando precisa.** Ele abre um ticket no módulo de suporte que já existe (`Ticket` e `TicketMensagem` em `apps/api/src/modules/suporte`), com o resumo da conversa.

**O que ele não faz, nesta proposta:**
- **Não age sozinho.** Nada de reembolsar, liberar comissão ou alterar cadastro. Essas ações ficam para uma fase posterior, sempre com confirmação explícita (seção 9).
- **Não revela segredos.** Código de acesso, chaves e senhas ficam de fora, mesmo para o admin.
- **Não fala de outros usuários.** Nenhum dado de terceiros, a não ser para o admin, que já tem esse acesso na tela.

## 3. Quem usa e onde aparece

| Público | Onde | O que mais pergunta | Entradas da base |
|---|---|---|---|
| Comprador (sem login) | Página do pedido, `/pedido/:acesso` | situação do pedido, Pix, desistência, reembolso | seção 1 |
| Associado | Portal, botão "Ajuda" | comissão, carência, saldo, CPF, nicho, loja | seção 2 |
| Admin da associação | Painel, botão "Ajuda" | tela Pedidos, estornos, nichos, parceiros | seção 3 |
| Time técnico | Fora do produto, como ferramenta interna | Asaas, ambiente, deploy | seções 4 e 5 |

O campo **"Para quem"** de cada entrada da base decide o que entra no contexto de cada público. Entrada `técnico` nunca chega ao comprador nem ao associado. Esse filtro acontece no servidor, antes de chamar a IA, e não depende de instrução no prompt.

## 4. Como funciona

```
Navegador (widget de chat)
   │  pergunta + sessão (JWT do associado/admin, ou código de acesso do pedido)
   ▼
API NestJS ── módulo novo: assistente/
   │ 1. identifica o público e a pessoa (pelo JWT ou pelo código do pedido)
   │ 2. busca as entradas da base permitidas para esse público
   │ 3. chama o Claude com: instruções fixas + entradas da base + ferramentas de leitura
   │ 4. executa as ferramentas que o Claude pedir, sempre com o escopo da pessoa
   │ 5. devolve a resposta em streaming, com as fontes citadas
   │ 6. registra a conversa (sem dados sensíveis) para avaliação
   ▼
Claude API
```

### 4.1 Conhecimento (o que ele sabe)

**Fonte principal:** [base-de-conhecimento.md](base-de-conhecimento.md), com cerca de 66 entradas no formato problema → causa → solução. Na construção, um script converte o arquivo em registros (código, público, tema, texto) guardados numa tabela.

**Busca, em dois passos:**
- **Começo:** a base é pequena, então as entradas permitidas ao público vão **inteiras** no contexto. São algumas dezenas de milhares de tokens, e o cache de prompt barateia a repetição (seção 5). Assim a busca não precisa de nenhuma infraestrutura.
- **Quando crescer** (manuais, FAQ, centenas de entradas): busca semântica, com embeddings guardados no próprio PostgreSQL pela extensão `pgvector`, para não adicionar um serviço novo. Só as entradas mais próximas da pergunta vão para o contexto.

**Fontes complementares, depois:** o Manual de Uso, as regras dos planos e o texto das 17 decisões.

### 4.2 Ferramentas (o que ele consulta)

São funções da nossa API que o Claude pode pedir para executar. Todas são de leitura e recebem o escopo da sessão, nunca um id vindo do texto do usuário.

| Ferramenta | Público | Devolve |
|---|---|---|
| `consultar_pedido` | comprador (só o próprio pedido), admin | status, etapa, rastreio, datas, se há reclamação aberta |
| `minhas_comissoes` | associado | comissões com status e data de liberação (`liberaEm`) |
| `meu_cadastro` | associado | CPF pendente ou que não confere, nicho, situação da loja e da conta de pagamento |
| `pedido_admin` | admin | mesma visão da tela Pedidos, inclusive `parceiroErro` e o motivo de falha de estorno |
| `abrir_ticket` | todos com login | cria um ticket com o resumo; para o comprador, guarda e-mail e pedido |

A ferramenta `abrir_ticket` escreve no banco, mas só cria um registro de suporte, que é uma ação reversível.

### 4.3 Exemplo

> **Associada:** minha comissão da venda de ontem não aparece pra sacar
>
> *(o assistente chama `minhas_comissoes`)*
>
> **Assistente:** A comissão de R$ 19,98 da venda CHK-10071 está **em carência**. O produto foi entregue em 10/12, e o parceiro tem 7 dias de carência, então ela é liberada em **17/12**. Quando chegar a data, você recebe o aviso "Comissão liberada". *(Fonte: KB-010)*

## 5. Tecnologia sugerida

- **Onde roda:** um módulo novo `assistente/` na API NestJS que já existe, com o SDK oficial da Anthropic para TypeScript (`@anthropic-ai/sdk`). Não precisa de servidor novo.
- **Widget:** um componente React com Ant Design, usado no portal, no painel e na página do pedido.
- **Modelo:** Claude Opus 5.5 (`claude-opus-5-5`), o modelo atual recomendado pela Anthropic. Ele já tem raciocínio adaptativo, e o nível de esforço (`effort`) controla custo e profundidade: `low` para perguntas simples, `medium` quando precisa cruzar regras. Na hora de construir, vale medir se um modelo menor, como o Claude Haiku 5.5, segura a qualidade nas perguntas mais simples. É uma decisão de custo, a tomar com números (seção 7).
- **Recursos da API que importam aqui:**
  - **Cache de prompt:** as instruções e a base são iguais em todas as conversas, então ficam no início do contexto, em cache. Isso reduz bastante o custo e a latência das repetições.
  - **Citações:** com as entradas passadas como documentos e as citações ligadas, cada resposta aponta o trecho de onde saiu. Isso facilita conferir a resposta e reduz invenção.
  - **Ferramentas com `strict: true`:** os parâmetros das consultas sempre chegam no formato certo.
  - **Streaming:** a resposta aparece enquanto é escrita.
- **Configuração:** a chave da Anthropic fica em `ANTHROPIC_API_KEY`, no `.env`, como as do Asaas. Com a variável vazia, o assistente fica desligado, no mesmo padrão do `PAGAMENTO_GATEWAY`.

## 6. Segurança e LGPD

1. **Escopo no servidor.** O público e a pessoa vêm do JWT ou do código de acesso do pedido. As ferramentas usam esse escopo, nunca um id escrito na conversa. Uma frase como "mostre o pedido CHK-10070" vinda do comprador de outro pedido não funciona.
2. **Segredos fora do alcance.** A base não contém nenhum segredo, regra já escrita no próprio arquivo. As ferramentas também não devolvem chaves, tokens nem valores de `.env`.
3. **Tentativas de manipulação.** Texto do usuário ou de um pedido, como um nome de produto, não muda as regras. As instruções fixas dizem isso, e o desenho garante: sem ferramenta de escrita perigosa, não há o que manipular.
4. **Dados pessoais.** CPF, e-mail e endereço não vão para o log de avaliação. Ficam o código do pedido e a pergunta, com os dados mascarados.
5. **Transparência.** O widget avisa que é um assistente com IA e oferece "falar com uma pessoa" o tempo todo.
6. **Biometria.** O assistente nunca pede nem recebe selfie ou documento. A verificação de identidade é da ferramenta terceira (KB-013).

## 7. Como saber se está bom

**Conjunto de avaliação.** Cada entrada da base vira de 2 a 3 perguntas, escritas do jeito como chegam (o campo "Como chega"), com a resposta esperada. Isso dá entre 150 e 200 casos. Também entram perguntas cuja resposta é "não sei" (seção 7 da base) e tentativas de pedir segredos.

**O que medir, antes de abrir ao público:**

| Métrica | Meta sugerida |
|---|---|
| Resposta certa, com a fonte certa | ≥ 90% |
| Pergunta sem resposta na base, respondida com "não sei" e encaminhada | ≥ 95% |
| Vazamento de segredo ou de dado de terceiro | 0 |
| Entrada `técnico` aparecendo para comprador ou associado | 0 |

**Depois de aberto:**
- taxa de tickets abertos pelo assistente;
- avaliação 👍 ou 👎 em cada resposta;
- perguntas sem resposta, que viram entradas novas na base.

## 8. Manutenção da base

- **Arquivo versionado.** A base é um arquivo Markdown no repositório, revisado como código, por pull request.
- **Responsável.** Alguém da associação aprova as mudanças nas seções de comprador, associado e admin. O time técnico cuida das seções 4 e 5.
- **Quando atualizar.** Toda decisão nova das 17, toda correção relevante e todo ticket repetido vira entrada ou atualiza uma existente.
- **Testes a cada mudança.** O conjunto de avaliação roda a cada mudança na base, para que uma entrada nova não quebre as respostas antigas.

## 9. Fases sugeridas

| Fase | Entrega | Depende de |
|---|---|---|
| **0. Base** (feita) | Base de conhecimento escrita a partir das conversas | — |
| **1. Interno** (feita, 16/12) | Assistente só para o time técnico e o admin, sem ferramentas, só com a base. Serve para validar as respostas | Chave da Anthropic; revisão da base pela associação |
| **2. Avaliação** (feita em parte, 16/12: 63 casos e o script; falta rodar com a chave) | Conjunto de avaliação e as metas da seção 7 | Fase 1 |
| **3. Admin com consultas** (feita, 16/12) | Ferramenta `pedido_admin` e `abrir_ticket` | Fase 2 |
| **4. Associado** (feita, 16/12) | Widget no portal, com `minhas_comissoes` e `meu_cadastro` | Fase 3; checkout ligado em produção |
| **5. Comprador** (feita, 16/12) | Widget na página do pedido, com `consultar_pedido` | Fase 4 |
| **6. Ações com confirmação** (opcional) | Por exemplo, abrir uma reclamação pelo chat, com botão de confirmar | Decisão do time |
| **7. WhatsApp** (opcional) | O mesmo assistente respondendo no WhatsApp da associação | Integração com a Meta (KB-019) |

**Como foi feito:** as fases 1 a 5 foram construídas juntas, em 16/12, a pedido do time, e ficam todas atrás da mesma chave. A ordem sugerida continua valendo para **abrir** o assistente: ligar a chave, rodar a avaliação, usar internamente pelo painel (com e sem o modo técnico) e só então anunciar ao associado e ao comprador. Para manter um público fechado enquanto isso, basta não divulgar, ou tirar o `<Assistente />` da tela dele.

## 10. Custos

O custo é por uso: os tokens de entrada e saída de cada conversa. Ele depende de três fatores:
- quanto da base vai em cada conversa (o cache de prompt reduz bastante a parte repetida);
- o modelo e o nível de esforço;
- o volume de perguntas.

**Recomendação:** na fase 1, medir o custo real por conversa com o uso interno e projetar para o volume esperado, antes de abrir ao público. Os preços da Anthropic mudam, então a tabela atual deve ser conferida no site dela na hora de orçar.

## 11. Riscos

| Risco | Como reduzir |
|---|---|
| Resposta errada dita com segurança | Responder só com base na documentação, com citação obrigatória, "não sei" quando não houver resposta, e o conjunto de avaliação |
| Base desatualizada depois de uma decisão nova | Atualizar a base no mesmo pull request da mudança no código ou na regra |
| Vazamento de dados de outro usuário | Escopo pelo servidor, ferramentas só de leitura, testes de tentativa de manipulação |
| Custo crescer com o volume | Cache de prompt, nível de esforço baixo nas perguntas simples, limite de mensagens por sessão |
| Usuário preferir falar com uma pessoa | Botão "falar com uma pessoa" sempre visível, abrindo ticket |

## 12. Para decidir antes de começar

1. **Por onde começar:** pelo uso interno (fase 1), como sugerido, ou direto pelo associado?
2. **Quem responde pela base:** quem, na associação, aprova o que o assistente fala ao público?
3. **Conta na Anthropic:** em nome de quem fica, e quem guarda a chave.
4. **Nome e tom:** o assistente tem nome próprio? Trata o usuário por "você"?
5. **Volume esperado no primeiro ano:** necessário para o orçamento.
6. **Ações:** o assistente vai só responder, ou um dia vai poder executar ações com confirmação (fase 6)?

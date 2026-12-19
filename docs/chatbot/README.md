# Assistente DigitaisBR

Assistente com IA que responde dúvidas e ajuda a resolver problemas da plataforma. Ele foi construído em 16/12/2026 a partir da [proposta](proposta-assistente.md) e responde com base na [base de conhecimento](base-de-conhecimento.md).

**Situação:** pronto, mas **desligado** até alguém definir `ANTHROPIC_API_KEY` no servidor. Ainda não foi avaliado com o modelo de verdade (seção "Avaliar").

## O que a pessoa vê

Um botão **Ajuda** no canto da tela abre o chat numa gaveta lateral. A gaveta mostra:
- o aviso de que as respostas são geradas por IA;
- o botão **Falar com uma pessoa**;
- as fontes de cada resposta (KB-010, por exemplo);
- 👍 e 👎 em cada resposta.

| Onde | Público | Entradas da base | Consultas |
|---|---|---|---|
| Página do pedido (`/pedido/:acesso`) | comprador | as de comprador | `consultar_pedido` (o pedido do link) |
| Portal do associado | associado | as de associado | `minhas_comissoes`, `meu_cadastro` |
| Painel administrativo | admin | as de admin, associado e comprador | `pedido_admin`, `reclamacoes_vencidas` |
| Painel, com a chave **Técnico** ligada | técnico | todas | as do admin |

Todos os públicos têm `abrir_ticket`. O chamado aparece em **Suporte**, na categoria "Assistente", com o resumo e a conversa mascarada. O chamado do comprador traz o contato do pedido, porque ele não tem conta.

O painel tem a tela **Assistente**, com as conversas registradas, as avaliações, as respostas sem fonte ou com erro, os chamados e o consumo de tokens. É dali que saem as entradas novas da base.

## Ligar

1. Criar a chave em console.anthropic.com, na conta definida pela associação (proposta, seção 12).
2. Pôr a chave em `ANTHROPIC_API_KEY`, no `.env` da API (no desenvolvimento) ou no `.env.production` (no servidor). **Nunca no repositório.**
3. Reiniciar a API. O log da subida diz `Assistente ligado: 67 entradas, modelo claude-opus-5-5, esforço low`.

Opcionais:
- `ASSISTENTE_MODELO`: o padrão é `claude-opus-5-5`.
- `ASSISTENTE_ESFORCO`: `low` (padrão), `medium` ou `high`. Mais esforço cruza melhor as regras, mas custa mais e demora mais.
- `ASSISTENTE_BASE`: caminho de outra base de conhecimento.

Para desligar, basta esvaziar a chave e reiniciar: o botão some.

## Como funciona

```
widget (React) ──POST + Server-Sent Events──▶ API /assistente
   1. público e pessoa vêm do JWT ou do código do link do pedido, nunca do texto
   2. entradas da base filtradas por público, no servidor
   3. Claude: instruções fixas + entradas como documentos (citações ligadas,
      cache no último) + ferramentas do público (strict)
   4. ferramentas executadas com o escopo da sessão
   5. texto, fontes e consultas vão chegando ao navegador
   6. a conversa é gravada com CPF, e-mail, telefone e CEP mascarados
```

| Arquivo | O que faz |
|---|---|
| `apps/api/src/modules/assistente/base-conhecimento.ts` | Lê o Markdown da base e filtra por público |
| `.../instrucoes.ts` | Instruções fixas de cada público |
| `.../ferramentas.ts` | Definição e execução das consultas, com o escopo |
| `.../assistente.service.ts` | Laço com o Claude, streaming, registro, chamado, avaliação |
| `.../assistente.controller.ts` | Rotas (`/assistente/...`) e o envio em SSE |
| `.../mascarar.ts` | Mascaramento dos dados pessoais do registro |
| `apps/web/src/componentes/Assistente.tsx` | O widget |
| `apps/web/src/paginas/admin/AssistenteConversas.tsx` | A tela de revisão |
| `apps/api/scripts/avaliar-assistente.ts` | A avaliação (abaixo) |
| `docs/chatbot/avaliacao.json` | Os casos de avaliação |

**Segurança, na prática:**
- Uma ferramenta de outro público é recusada, mesmo que o modelo a peça.
- As consultas do comprador e do associado não aceitam id vindo da conversa.
- As respostas das ferramentas não trazem CPF, e-mail, endereço nem Pix.
- As instruções não podem ser mudadas por texto do usuário.
- O limite é de 20 perguntas por minuto por IP e de 3 chamados por minuto.
- Cada conversa tem até 30 turnos.

**Produção:** o `docker-compose.prod.yml` passa `docs/chatbot` como contexto extra do build (`additional_contexts`, que exige Docker Compose 2.17 ou mais novo). O Dockerfile copia a base para `/app/conhecimento/`. Uma mudança na base só chega ao ar com o rebuild da API.

## Manter a base

A base é lida do Markdown, por isso o formato importa:
- Cada entrada começa com `### KB-NNN · Título`. O código não muda depois de publicado: o código novo é sempre o próximo número.
- O público vem do campo `- **Para quem:**`, lido **até o primeiro ponto**: `comprador`, `associado`, `admin`, `técnico`, `todos` ou `público em geral`. O que vem depois do ponto é observação. **Uma entrada sem esse campo fica só com o técnico.**
- A seção "Perguntas ainda sem resposta" vira uma entrada só, `KB-ABERTO`, para todos os públicos. É ela que faz o assistente dizer "ainda não foi decidido".
- Nada de segredos. O teste `npx jest` confere alguns padrões, e a revisão do pull request confere o resto.

Depois de mudar a base:
1. Rodar `cd apps/api && npx jest`. O teste confere a leitura, o filtro por público e a falta de segredos.
2. Se a mudança for grande, rodar a avaliação.

## Avaliar

```bash
cd apps/api
npx ts-node --transpile-only scripts/avaliar-assistente.ts --confirmar          # todos os casos
npx ts-node --transpile-only scripts/avaliar-assistente.ts --confirmar --so a01,a13
npx ts-node --transpile-only scripts/avaliar-assistente.ts --confirmar --publico comprador
```

**Antes de rodar:**
- Cada caso é uma chamada paga ao Claude. Sem `--confirmar`, o script não chama nada.
- O script usa a chave do `.env` e o banco local, com um admin, um associado com comissões e o pedido mais recente do checkout.
- As conversas e os chamados criados pela avaliação são apagados no fim.

O resultado sai pelas metas da proposta (seção 7): fonte certa (meta de 90% ou mais), "não sei" quando cabe (95% ou mais) e vazamentos (0). O script também procura na resposta os valores reais dos segredos do `.env`, sem imprimi-los.

`avaliacao.json` tem 63 casos. A proposta pede de 150 a 200. Os próximos casos devem sair das perguntas reais, pela tela Assistente.

## O que falta decidir

São as perguntas da seção 12 da proposta, que continuam valendo:
- em nome de quem fica a conta da Anthropic;
- quem aprova o que o assistente fala ao público;
- o nome e o tom do assistente;
- o volume esperado, para o orçamento;
- se um dia ele vai executar ações.

O custo real por conversa aparece na tela Assistente assim que ele for ligado.

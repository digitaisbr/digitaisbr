# Base de conhecimento do assistente DigitaisBR

Problemas e soluções reunidos das conversas de desenvolvimento entre 20/10 e 16/12/2026. É a matéria-prima do assistente proposto em [proposta-assistente.md](proposta-assistente.md). O assistente que usa esta base foi implementado em 16/12; veja [README.md](README.md).

## Como ler cada entrada

Cada entrada tem um código fixo (`KB-NNN`), que o assistente vai citar como fonte. Os campos:

- **Para quem:** o público que pode receber essa resposta.
  - `comprador`: quem compra na loja de um associado, sem login.
  - `associado`: o creator, com acesso ao portal.
  - `admin`: a equipe da associação, no painel administrativo.
  - `técnico`: o time de desenvolvimento. **Nunca vai para o público.**
- **Como chega:** o jeito como a pergunta costuma aparecer, nas palavras de quem pergunta.
- **Causa:** o que está por trás do problema.
- **Solução:** o que responder ou fazer.
- **Situação:** `resolvido`, `decidido`, `conhecido` (existe, sem correção), `em aberto` ou `histórico`, com a data.
- **Fonte:** a data da conversa, o commit ou o arquivo.

**Regras para quem mantiver este arquivo:**
- Não pode entrar segredo de espécie alguma: chaves do Asaas, código de acesso, `JWT_SECRET`, senhas. As entradas que tratam desses assuntos dizem **onde** o valor está, nunca qual é.
- Entrada que mudou de situação é atualizada no lugar, sem duplicar.
- Entrada superada fica marcada como `histórico`, junto com o código da que a substitui.

---

## 1. Comprador: pedido e pagamento

### KB-001 · O pedido parou em "Preparando" depois do pagamento
- **Para quem:** comprador, admin
- **Como chega:** "Paguei e o pedido ficou parado em 2, Preparando."
- **Causa:** está funcionando como deveria. Na etapa 2, o pedido já está pago e o parceiro já o recebeu. O pedido fica ali até o parceiro informar o envio ou a entrega.
- **Solução:**
  - **Ao comprador:** o pagamento foi confirmado e a empresa responsável já está preparando o pedido. A página atualiza sozinha quando ela informar o envio.
  - **Na demonstração com o sandbox:** quem faz o papel do parceiro é o script, com `npx ts-node scripts/demo-asaas.ts entregar CHK-…`. Depois, clicar em **Atualizar** na tela Pedidos.
- **Situação:** resolvido, é o comportamento esperado (15/12)
- **Fonte:** conversa de 15/12, pedido CHK-10073

### KB-002 · Erro interno ao clicar em "Simular pagamento (teste)"
- **Para quem:** admin, técnico
- **Como chega:** "Deu erro interno do servidor quando cliquei em simular pagamento."
- **Causa:** o sandbox do Asaas levou mais de 15 segundos para responder e a plataforma desistiu de esperar. Mesmo assim, o Asaas registrou o pagamento. Um segundo clique era recusado, porque a cobrança já estava paga.
- **Solução:**
  - Quando o Asaas demora ou recusa, a plataforma agora consulta a cobrança. Se ela estiver paga, confirma o pedido.
  - Se não estiver paga, aparece a mensagem "O sandbox do Asaas não confirmou o pagamento. Tente de novo em instantes."
  - Ao usuário, basta dizer para clicar de novo.
- **Situação:** resolvido no commit `251af66` (15/12)
- **Fonte:** `apps/api/src/modules/pedidos/gateway/gateway-asaas.ts` (construtor, `pagarNoTeste`)

### KB-003 · Mensagem "entrega.numero must be longer than or equal to 1 characters"
- **Para quem:** comprador, admin
- **Como chega:** a mensagem técnica, em inglês, aparece ao finalizar a compra.
- **Causa:** o CEP foi preenchido e o campo **Número** ficou vazio. A tela deixa passar, e a validação da API devolve a mensagem crua.
- **Solução:**
  - **Ao comprador:** "Preencha o número do endereço. Se não houver, use S/N."
  - Uma melhoria possível é a tela avisar "Informe o número" antes de enviar. Em 15/12 o usuário disse que já tinha resolvido e pediu para não mexer.
- **Situação:** conhecido (15/12)
- **Fonte:** conversa de 15/12

### KB-004 · O Pix expirou
- **Para quem:** comprador
- **Como chega:** "Não paguei a tempo." / "O pedido foi cancelado sozinho."
- **Causa:** o Pix do pedido vale 30 minutos. Depois disso o pedido é cancelado e a cobrança é apagada no Asaas. Se o produto for da própria associação, o estoque reservado volta.
- **Solução:** fazer um pedido novo. Se o pagamento cair depois de o pedido vencer, ele é estornado automaticamente.
- **Situação:** resolvido (15/11)
- **Fonte:** `MINUTOS_PARA_PAGAR` em `gateway-simulado.ts`; `expirarPendentes` em `pedidos.service.ts`

### KB-005 · Como desistir ou relatar um problema
- **Para quem:** comprador
- **Como chega:** "Quero cancelar." / "O produto veio com defeito." / "Não chegou."
- **Causa:** não se aplica.
- **Solução:**
  1. Na página do pedido, o comprador usa **"Relatar um problema ou desistir"**.
  2. O parceiro tem **5 dias úteis** para resolver.
  3. Se não resolver, a associação reembolsa o comprador e desconta do parceiro.
  - Pelo Código de Defesa do Consumidor, o comprador pode desistir em até 7 dias da entrega.
- **Situação:** decidido e implementado (15/11)
- **Fonte:** regra de disputa inspirada na Fnac, conversa de 13/11 a 15/11

### KB-006 · Quando o reembolso cai
- **Para quem:** comprador, admin
- **Como chega:** "Pedi reembolso e o dinheiro não voltou."
- **Causa:**
  - O reembolso é sempre feito pela plataforma, que pede o estorno ao Asaas.
  - Em alguns casos o Asaas segura o estorno até alguém aprovar no painel dele. É o status "aguardando autorização de ação crítica" (ver KB-043).
- **Solução:**
  - **Ao comprador:** o reembolso foi pedido e volta para a mesma conta que fez o Pix.
  - **Ao admin:** se apareceu o aviso "O Asaas aceitou o estorno, mas só devolve o dinheiro depois da aprovação no painel dele", é preciso aprovar no painel do Asaas.
- **Situação:** conhecido. A aprovação manual some quando o IP do servidor for autorizado (15/12)
- **Fonte:** `apps/web/src/paginas/admin/Pedidos.tsx`

### KB-007 · O parceiro cancelou o pedido
- **Para quem:** comprador
- **Como chega:** "Meu pedido foi cancelado pela loja."
- **Causa:** o parceiro informou CANCELADO pela API dele, por exemplo por falta de estoque.
- **Solução:** o comprador é reembolsado automaticamente, sem precisar pedir.
- **Situação:** resolvido (15/11)
- **Fonte:** `aplicarSituacao` em `pedidos.service.ts`

### KB-008 · Preciso de conta para acompanhar o pedido?
- **Para quem:** comprador
- **Como chega:** "Como vejo meu pedido?"
- **Solução:**
  - Não precisa de conta. Depois do pagamento, o comprador recebe um link (`/pedido/<código>`) que mostra pagamento, envio, rastreio e entrega.
  - O endereço só é pedido quando o produto é físico, porque muitos são digitais.
- **Situação:** resolvido (15/11)

### KB-009 · Quem processa o pagamento
- **Para quem:** comprador
- **Como chega:** "Que empresa é essa no Pix?" / "Asaas é confiável?"
- **Solução:**
  - O pagamento é processado pelo **Asaas**. A menção na página do pedido é obrigatória pelo contrato com eles.
  - A cobrança sai em nome da empresa dona do produto (o fornecedor), e a DigitaisBR recebe só a taxa dela.
- **Situação:** decidido (26/11)

---

## 2. Associado (creator)

### KB-010 · A comissão aparece "em carência"
- **Para quem:** associado
- **Como chega:** "Vendi, mas a comissão não está disponível." / "Quando recebo?"
- **Causa:**
  - A comissão só é liberada depois da **entrega mais a carência do parceiro**, sem reclamação aberta.
  - A carência é definida por cada parceiro, com **mínimo de 7 dias** (prazo de arrependimento do CDC) e máximo de 90.
  - A carência conta a partir da entrega, não da compra.
- **Solução:**
  - O portal mostra a data em que a comissão será liberada.
  - Com o Asaas, a liberação é automática: a plataforma confere a cada 30 minutos e manda o Asaas soltar o valor.
  - Quando liberada, a comissão vira "Paga" e o associado recebe o aviso "Comissão liberada".
- **Situação:** decidido em 20/10 (#5) e 15/11, implementado
- **Fonte:** `vendaLiberada` e `liberarGarantias` em `pedidos.service.ts`

### KB-011 · Meu saldo de saque zerou
- **Para quem:** associado, admin
- **Como chega:** "Meu saldo disponível sumiu."
- **Causa:**
  - O saldo para saque conta só as comissões de **vendas feitas pelo checkout da plataforma**, depois de liberadas.
  - As comissões antigas foram pagas diretamente pelo parceiro, e esse dinheiro nunca passou pela associação. Por isso saíram do saldo.
  - Nas vendas com split do Asaas, a comissão cai direto na conta Asaas do associado e também não entra nesse saldo.
- **Solução:** o histórico de comissões continua no portal. O saldo mostra apenas o que a associação tem de fato para pagar.
- **Situação:** decidido (15/11 e 26/11)
- **Fonte:** `saldoDisponivel` em `comissoes.service.ts`

### KB-012 · A venda foi reembolsada depois de a comissão ser paga
- **Para quem:** associado, admin
- **Como chega:** "A comissão sumiu do meu histórico."
- **Causa:**
  - No modelo antigo, o reembolso marcava como CANCELADA até uma comissão já paga, sem deixar registro.
  - Com a carência, o reembolso costuma acontecer antes da liberação, e a comissão é cancelada antes de ser paga.
  - Com o Asaas, o estorno devolve explicitamente a parte de cada um, inclusive a comissão.
- **Solução:** explicar a carência (KB-010). Se a comissão já tinha sido liberada, o estorno a devolve pela conta Asaas do associado.
- **Situação:** decidido (#5, 20/10)

### KB-013 · Existe mínimo de seguidores para se associar?
- **Para quem:** associado, público em geral
- **Solução:**
  - Não existe. A pessoa pode entrar com zero seguidores e começar a carreira com a associação.
  - O filtro é ser uma **pessoa real**, confirmada por biometria facial com CPF, numa ferramenta terceira.
  - A ferramenta ainda não foi escolhida. As candidatas são unico check, idwall, CAF e Serpro Datavalid.
- **Situação:** decidido (#2, 20/10). Ferramenta em aberto.

### KB-014 · CPF obrigatório: "Informe o CPF/CNPJ", "CPF/CNPJ inválido" e CPF repetido
- **Para quem:** associado, admin
- **Como chega:** "Não consigo salvar o cadastro." / "Diz que o CPF é inválido, mas está certo."
- **Causa:**
  - O CPF é obrigatório em todo cadastro novo.
  - Os dígitos verificadores são conferidos: `111.111.111-11` é recusado.
  - O mesmo CPF não pode estar em dois cadastros; com ou sem pontos, conta como o mesmo número.
  - Apagar o CPF de quem já tem é bloqueado, mas corrigir é permitido.
  - CNPJ válido ainda é aceito no lugar do CPF, enquanto a decisão #9 (associado pessoa jurídica) não sai.
- **Solução:**
  - Conferir os números digitados.
  - Os associados antigos sem CPF continuam funcionando. No detalhe deles aparece **"Pendente"**, com o botão **"Informar"**.
  - **"Não confere"** indica um CPF gravado com dígitos errados.
- **Situação:** resolvido (12/11, commit `37d69f7`)

### KB-015 · Nicho: a opção "Outro" não aparece, ou o campo ainda é texto livre
- **Para quem:** associado, admin
- **Como chega:** "A opção Outro não aparece." / "O nicho ainda é campo de texto."
- **Causa:**
  - **Texto livre:** a tela aberta era de uma versão antiga, ainda não publicada.
  - **"Outro" escondido:** a lista abria com as 27 subcategorias à mostra, e o "Outro" ficava no fim.
- **Solução:**
  - Hoje a lista abre com as **7 categorias recolhidas** e o **"Outro (não está na lista)"** logo abaixo.
  - As subcategorias abrem pela setinha ou aparecem ao digitar na busca.
  - Ao escolher "Outro", abre uma caixa para escrever o nicho.
  - Está em produção desde 15/12.
- **Situação:** resolvido (27/10 e 12/11; deploy em 15/12)

### KB-016 · Quantos produtos posso ter na loja?
- **Para quem:** associado
- **Solução:**
  - Não há limite de produtos em nenhum plano, porque mais vendas significam mais receita para todos.
  - Os planos se diferenciam por outros benefícios: suporte jurídico e contábil, personalização da loja, relatórios, produtos exclusivos e consultoria.
- **Situação:** decidido (#6, 20/10). Tirar o limite do código e dos textos dos planos ainda não foi feito; confirmar antes de responder.

### KB-017 · Quando a loja do associado fica no ar?
- **Para quem:** associado
- **Solução:**
  - A loja é criada quando o pagamento da adesão é confirmado.
  - O endereço da loja é o próprio `@` do associado, que fica reservado desde o cadastro.
- **Situação:** decidido (#3, 20/10). A adesão pelo site ainda não foi construída.

### KB-018 · Preciso ser MEI ou ter CNPJ para vender?
- **Para quem:** associado
- **Causa:**
  - O estudo do time sugeria MEI, por causa de impostos sobre a comissão.
  - No sandbox, uma subconta Asaas aberta com **CPF** funcionou normalmente.
- **Solução:** tecnicamente o CPF basta. A exigência de MEI é decisão de negócio e fiscal, ainda em aberto.
- **Situação:** em aberto (15/12)

### KB-019 · Vou receber avisos pelo WhatsApp?
- **Para quem:** associado
- **Solução:**
  - Está decidido que os avisos vão sair pelo WhatsApp, pela API oficial da Meta.
  - Antes disso, a associação precisa de:
    - um número dedicado;
    - a verificação do negócio na Meta;
    - os modelos de mensagem aprovados pela Meta;
    - o consentimento registrado do associado.
  - Com isso, o telefone passa a ser obrigatório.
  - O sininho dentro da plataforma continua como histórico dos avisos.
- **Situação:** decidido (#8, 27/10), não implementado

### KB-020 · Dá para entrar com biometria ou com a voz?
- **Para quem:** associado, admin
- **Solução:**
  - Hoje o acesso é só por e-mail e senha.
  - A proposta é usar **passkey**: o rosto ou a digital do próprio aparelho, sem custo e sem guardar biometria na plataforma.
  - Login por voz não é recomendado, porque a voz de creators é fácil de clonar.
- **Situação:** proposto, não implementado (26/11)

### KB-021 · Por que um produto mostra "Adicionar" e outro manda para o site do parceiro?
- **Para quem:** associado, admin
- **Causa:** o botão **Adicionar** (carrinho) só aparece quando duas condições se cumprem:
  1. existe um meio de pagamento configurado;
  2. o produto é da associação, ou o parceiro tem a API de pedidos cadastrada.

  Em qualquer outro caso, o produto continua sendo vendido pelo link do parceiro, como antes.
- **Solução:** explicar a regra. Em produção o checkout ainda está desligado (KB-055).
- **Situação:** resolvido (15/11 e 29/12)
- **Fonte:** `vendePeloCheckout` em `pedidos.service.ts`

---

## 3. Admin: operação da associação

### KB-022 · O que a tela Pedidos permite fazer
- **Para quem:** admin
- **Solução:** a tela tem três abas.
  - **Pedidos.** Nos pedidos de parceiro, a associação só acompanha: o botão **Atualizar** consulta a API do parceiro, e a tela mostra a situação ou o erro da integração. Os botões "Informar envio" e "Confirmar entrega" existem só para produtos da própria associação. Para reembolsar, use **Reembolsar** na linha do pedido (aparece nos pedidos pagos, enviados ou entregues), escreva o motivo e confirme: o valor volta ao comprador pelo meio de pagamento. Antes da liberação, a comissão e a parte do parceiro são canceladas; depois dela, a comissão sai do saldo do associado e a parte do parceiro é descontada do próximo repasse.
  - **Reclamações.** Quando o prazo de 5 dias úteis do parceiro vence, a reclamação fica em vermelho, e a associação pode reembolsar e descontar do parceiro: ao decidir a reclamação, escolha o desfecho "Reembolsar o comprador".
  - **Repasses.** Mostra os saldos de cada parceiro. Para as vendas com split do Asaas, a aba ficou obsoleta, porque o repasse acontece pelo próprio Asaas (KB-028).
- **Situação:** resolvido (15/11)

### KB-023 · Diferença entre "Atualizar" e "Atualizar em andamento"
- **Para quem:** admin
- **Solução:**
  - **Atualizar,** em um pedido, consulta a situação dele no parceiro.
  - **Atualizar em andamento** roda a rodada completa:
    - consulta todos os pedidos abertos;
    - libera no Asaas as vendas cuja entrega mais carência venceu;
    - avisa os associados que tiveram comissão liberada.
  - A mesma rodada acontece sozinha a cada 30 minutos, e também quando o comprador abre a página do pedido, se a última consulta tiver mais de 10 minutos.
- **Situação:** resolvido
- **Fonte:** `rodada()`, `POST /pedidos/sincronizar`

### KB-024 · Reembolso recusado: "A conta do vendedor tem R$ X livres…"
- **Para quem:** admin, técnico
- **Causa:** o Asaas só estorna quando a subconta do fornecedor tem saldo livre para o valor **inteiro** da venda. O valor retido na garantia não conta como saldo.
- **Solução:**
  - Nada é liberado nem estornado, e o admin vê a mensagem clara.
  - O fornecedor precisa ter saldo na conta dele. Isso deve constar do contrato com os parceiros.
- **Situação:** resolvido no código (15/12). A regra contratual está em aberto.
- **Fonte:** `estornar` em `gateway-asaas.ts`

### KB-025 · Parceiro aparece como "Checkout · falta a API"
- **Para quem:** admin
- **Causa:** o parceiro está no modelo de checkout, mas o campo "API de pedidos" está vazio.
- **Solução:**
  - Preencher a API de pedidos no cadastro do parceiro.
  - Enquanto o campo estiver vazio, os produtos dele continuam sendo vendidos pelo link.
  - O contrato que o parceiro precisa implementar está descrito em KB-047.
- **Situação:** resolvido (15/11)

### KB-026 · Nichos: sugestões, "Encaixar em…", "Adotar" e remoção recusada
- **Para quem:** admin
- **Solução:** a gestão fica no botão **Nichos**, na tela de Associados.
  - **Aba Lista:** cria, renomeia, reordena e remove categorias e subcategorias. São só dois níveis.
  - **Aba Sugestões:** reúne o que os associados escreveram em "Outro".
    - "Encaixar em…" põe a sugestão num item existente.
    - "Adotar" transforma a sugestão em item novo.
    - Nos dois casos, todos que escreveram aquele texto passam a ser classificados.
  - **Remoção recusada:** um item com associados ou com subcategorias não pode ser removido.
  - **Renomear:** o nome novo aparece em todos os associados que usam o item.
  - **Filtro:** filtrar por uma categoria traz também as subcategorias. "Outro (a classificar)" lista quem ainda não foi classificado.
- **Situação:** resolvido (27/10, commit `3e6062b`). A lista inicial ainda precisa ser revisada pelo time.

### KB-027 · Taxa da associação e carência do parceiro: onde configurar
- **Para quem:** admin
- **Solução:**
  - **Taxa:** percentual por **categoria de produto**, no painel de categorias do Catálogo. Hoje está em 10% em todas, valor provisório, com limite entre 0 e 50%.
  - **Carência:** no cadastro do parceiro, entre 7 e 90 dias.
- **Situação:** implementado. O valor definitivo da taxa está em aberto.

### KB-028 · Como o dinheiro de uma venda se divide
- **Para quem:** admin, associado
- **Solução:**
  - A cobrança sai da subconta Asaas do **fornecedor**, que é a empresa dona do produto e na plataforma se chama "parceiro".
  - Pelo split, a **comissão** vai para a conta do associado e a **taxa** para a conta da associação. O restante fica com o fornecedor, já descontada a tarifa do Asaas.
  - O Asaas **retém tudo** até a plataforma mandar liberar.
  - **Exemplo do sandbox, venda de R$ 79,90:** associada R$ 19,98, associação R$ 7,99, fornecedor R$ 50,94 (descontada a tarifa de R$ 0,99 do sandbox).
- **Situação:** decidido em 26/11 e ajustado em 15/12
- **Fonte:** commits `05dd214` e `8347aa3`

### KB-029 · O código de acesso do site não funciona
- **Para quem:** admin, técnico. **Nunca dizer o valor do código ao público.**
- **Como chega:** "O código está inválido."
- **Causa:**
  - O código do repositório vale só no ambiente local. O site publicado tem um código próprio, na variável `ACCESS_CODE` do `.env` do servidor.
  - O código local tem `#` e `$`, que o Docker Compose pode interpretar mal. Essa suspeita nunca foi confirmada.
  - Se a variável estiver vazia, nenhum código funciona.
- **Solução:**
  - Quem tem acesso ao servidor confere o valor em uso com `docker compose -f docker-compose.prod.yml exec api printenv ACCESS_CODE`.
  - Para corrigir, colocar o valor entre aspas simples, ou usar só letras e números, e reiniciar a API.
  - Mandar o código por canal privado.
- **Situação:** conhecido (27/10 e 30/11)

### KB-030 · Qual é o endereço do site?
- **Para quem:** todos
- **Solução:**
  - A plataforma está em **https://www.digitaisbr.com.br**.
  - O `digitaisbr.com`, sem o `.br`, é outro site, sem relação com a plataforma.
  - O `localhost:5173` só abre no computador de quem roda o ambiente local.
- **Situação:** resolvido (30/11)

### KB-031 · O link localhost não abre
- **Para quem:** técnico
- **Causa:** o sistema não está rodando, ou o link está sendo aberto em outra máquina.
- **Solução:** rodar `./iniciar.sh` na raiz do projeto. Os endereços `localhost` não funcionam no celular nem em outro computador. Para mostrar a alguém de fora, é preciso um túnel ou o servidor.
- **Situação:** resolvido (26/11)

### KB-032 · Parceiro que não tem sistema próprio
- **Para quem:** admin
- **Como chega:** "Esse parceiro vende pelo WhatsApp; como ele entra no checkout?"
- **Causa:** o checkout depende de o parceiro receber o pedido e informar envio e entrega pela API dele.
- **Solução:** há três caminhos:
  1. **painel simples para o parceiro** informar envio e entrega, que é a recomendação;
  2. **o parceiro continua no link de afiliado**, que é o que acontece hoje;
  3. **a associação marca por ele**, o que o time não quer.
- **Situação:** em aberto (desde 15/11)

---

## 4. Técnico: Asaas (sandbox e produção)

> Esta seção é só para o time de desenvolvimento.

### KB-033 · Conta Asaas com CPF não cria subcontas
- **Para quem:** técnico
- **Como chega:** "Contas de pessoa física (CPF) não podem criar subcontas. Apenas contas de pessoa jurídica (CNPJ)."
- **Solução:**
  - A conta principal precisa ser **CNPJ**. Em produção, é o CNPJ da associação.
  - No sandbox, um CNPJ de teste serve.
  - Para não precisar de outro e-mail, usar um apelido com `+`, como `email+asaas@…`.
- **Situação:** resolvido (15/12)

### KB-034 · "A criação de Split de pagamento está desabilitada"
- **Para quem:** técnico
- **Solução:** na conta principal, ir em **Integrações → Segurança → Habilitar Split**.
- **Situação:** resolvido (15/12)

### KB-035 · O QR Code do Pix não sai: falta chave Pix
- **Para quem:** técnico
- **Causa:** toda conta que emite cobrança Pix precisa de uma chave Pix.
- **Solução:**
  - Criar com `POST /pix/addressKeys {"type":"EVP"}`. O caminho `/pixAddressKeys` não existe e dá 404.
  - Esperar pelo menos 1 minuto entre chaves na mesma conta, por causa do limite de taxa.
  - Uma subconta nova pode levar **de 20 a mais de 50 minutos** para liberar o Pix depois de aprovada.
  - O `demo-asaas.ts preparar` pode ser rodado de novo e continua de onde parou.
- **Situação:** resolvido (15/12)

### KB-036 · Se o QR Code falha, a cobrança fica aberta no Asaas
- **Para quem:** técnico
- **Solução:** se a chamada `pixQrCode` falhar, o conector apaga a cobrança (`DELETE /payments/{id}`) antes de devolver o erro.
- **Situação:** resolvido (15/12)

### KB-037 · A retenção na conta do associado não retém nada
- **Para quem:** técnico. A explicação simplificada também serve ao admin.
- **Causa:** a Conta Escrow do Asaas só retém cobranças **emitidas** pela própria conta. O valor que chega pelo split de outra conta cai livre na hora.
- **Solução:**
  - Ligar a retenção na subconta do **fornecedor**, que emite a cobrança.
  - Assim o Asaas retém a venda inteira, com as partes do split, até a plataforma liberar.
  - É até melhor que o plano original: ninguém recebe antes de a venda estar garantida.
- **Situação:** resolvido (15/12, commit `8347aa3`). Superou o desenho de 26/11.

### KB-038 · Liberar a retenção dá 404
- **Para quem:** técnico
- **Causa:** a retenção é lida com a chave do emissor, mas a liberação só aceita a **chave da conta principal**.
- **Solução:** `POST /escrow/{id}/finish` com a chave principal. A liberação solta todas as partes de uma vez.
- **Situação:** resolvido (15/12)

### KB-039 · O Asaas retém por no máximo 45 dias
- **Para quem:** técnico, admin
- **Causa:** o `daysToExpire` aceita no máximo 45. Passado esse prazo, o Asaas libera sozinho.
- **Solução:**
  - Configurar 45.
  - Se o prazo de entrega somado à carência passar de 45 dias, a liberação acontece antes da hora.
  - Uma opção é limitar a carência dos parceiros para que a soma caiba nos 45 dias.
- **Situação:** em aberto (15/12)

### KB-040 · Estorno recusado por "saldo insuficiente" com a venda ainda retida
- **Para quem:** técnico
- **Causa:** o valor retido não serve para estornar.
- **Solução:** o conector faz quatro passos:
  1. confere o saldo livre do emissor;
  2. libera a retenção;
  3. estorna em seguida;
  4. se não houver saldo, não libera nada (KB-024).
- **Situação:** resolvido (15/12)

### KB-041 · Estorno sem `splitRefunds` tira tudo do fornecedor
- **Para quem:** técnico
- **Causa:** sem `splitRefunds`, o Asaas tira o valor inteiro do emissor, e a comissão e a taxa ficam com quem recebeu.
- **Solução:** mandar `splitRefunds: [{id, value}]` para cada parte com status DONE.
- **Situação:** resolvido (15/12)

### KB-042 · A tarifa do Pix não volta no estorno
- **Para quem:** técnico, admin
- **Solução:** o fornecedor arca com a tarifa. No sandbox ele devolveu R$ 51,93 tendo recebido R$ 50,94. O comprador recebe o valor inteiro.
- **Situação:** conhecido (15/12)

### KB-043 · Estorno "aguardando autorização de ação crítica"
- **Para quem:** técnico, admin
- **Causa:** sem IP autorizado na conta principal, o Asaas exige aprovação manual de estornos. As subcontas herdam essa regra.
- **Solução:**
  - Em produção, cadastrar o IP do servidor na lista de autorizados da conta principal e desligar o evento crítico. Isso é feito no painel, com token.
  - A plataforma já não marca o pedido como reembolsado antes da hora e avisa o admin.
  - No sandbox, o estorno pendente se confirma com `POST /sandbox/payment/{id}/refund/confirm`.
- **Situação:** em aberto para produção (15/12)

### KB-044 · Retenção desligada não religa
- **Para quem:** técnico
- **Causa:** desligar a retenção dispara encerramentos, e enquanto eles durarem ela não pode ser religada.
- **Solução:** não desligar a retenção de uma subconta em uso. Se acontecer, usar outra subconta.
- **Situação:** conhecido (15/12)

### KB-045 · Detalhes da API do Asaas que pegam de surpresa
- **Para quem:** técnico
- **Solução:**
  - O cabeçalho `user-agent` é obrigatório para contas criadas desde 13/06/2024.
  - O split percentual incide sobre o valor **líquido**, depois da tarifa. Por isso a plataforma calcula e envia `fixedValue`.
  - O webhook entrega cada aviso pelo menos uma vez, então a plataforma ignora avisos repetidos pelo id do evento. A fila pausa depois de 15 falhas.
  - O token do webhook chega no cabeçalho `asaas-access-token` e é comparado de forma segura (403 se não bater).
  - As chaves das subcontas ficam cifradas no banco (AES-256-GCM, com a variável `CHAVE_CIFRA`).
- **Situação:** resolvido (26/11)

### KB-046 · Testar o Asaas sem webhook nem túnel
- **Para quem:** técnico
- **Causa:** o sandbox precisa alcançar a máquina local para avisar o pagamento.
- **Solução:**
  - Na demonstração, o "Simular pagamento" chama `POST /sandbox/payment/{id}/confirm` e confirma o pedido direto. Não precisa de túnel.
  - Para testar o webhook de verdade, é preciso um túnel, como `cloudflared` ou `ngrok`.
- **Situação:** resolvido (15/12)

### KB-047 · O contrato da API de pedidos do parceiro ("padrão nosso")
- **Para quem:** técnico, admin
- **Solução:**
  - **Aviso do pedido pago:** a plataforma faz um POST na API de pedidos do parceiro, com comprador, endereço, valor do parceiro e link de acompanhamento. A chamada vai assinada com HMAC-SHA256 no cabeçalho `x-digitaisbr-assinatura: sha256=<hex>`, usando o segredo de integração do parceiro.
  - **Consulta da situação:** a plataforma faz `GET {url}/{ref}` com os cabeçalhos `x-digitaisbr-momento` e assinatura sobre `momento.ref`.
  - **Resposta esperada:** `situacao`, que pode ser RECEBIDO, ENVIADO, ENTREGUE ou CANCELADO, e opcionalmente `rastreio`, `enviadoEm`, `entregueEm` e `motivo`.
  - O tempo limite é de 10 segundos. Com o parceiro fora do ar, a plataforma registra o erro e tenta de novo.
- **Situação:** resolvido (15/11)
- **Fonte:** `cliente-parceiro.ts`

### KB-048 · O valor enviado ao parceiro é bruto
- **Para quem:** técnico
- **Causa:** o `valorParceiro` da mensagem do pedido é calculado antes da tarifa do Asaas. Num teste ele foi R$ 51,93, e o parceiro recebeu de fato R$ 49,94.
- **Solução:** ainda não corrigido.
- **Situação:** conhecido (26/11)

### KB-049 · Produto da própria associação não tem retenção
- **Para quem:** técnico
- **Causa:** a cobrança de um produto da associação sai da conta principal, e a Conta Escrow só existe para subcontas.
- **Solução:** não testado. Na demonstração, usar um produto de parceiro, como a Hospedagem Cloud VPS.
- **Situação:** em aberto (15/12)

### KB-050 · Dados para criar a conta de testes do Asaas
- **Para quem:** técnico
- **Solução:**
  - A conta de testes (sandbox) é gratuita e separada da conta real.
  - Nome, documento e endereço podem ser fictícios. CPF e CNPJ precisam ter dígitos verificadores válidos, então usar um gerador.
  - O **e-mail** precisa ser real, porque o login e a confirmação chegam por ele. De preferência, um e-mail do time.
  - A chave da API aparece uma vez só. Ela vai direto no `apps/api/.env`, entre aspas simples por causa do `$`, e nunca em chat.
  - A conta de produção é outra, com os dados verdadeiros da associação.
- **Situação:** resolvido (15/12)

### KB-051 · Roteiro da demonstração ao vivo do checkout com o Asaas
- **Para quem:** técnico, admin
- **Solução:**
  - **Antes de começar:** `./iniciar.sh`, `node scripts/parceiro-teste.mjs` e `PAGAMENTO_GATEWAY=asaas` no `.env`.
  - **Passos:**
    1. Adicionar a **Hospedagem Cloud VPS** ao carrinho em `/loja/ana-silva` e finalizar com uma conta de cliente.
    2. Clicar em "Simular pagamento".
    3. Rodar `entregar CHK-…` e clicar em **Atualizar**.
    4. Rodar `pular-carencia CHK-…` e clicar em **Atualizar em andamento**.
  - **Depois:** rodar `demo-asaas.ts limpar`, comentar `PAGAMENTO_GATEWAY` e reiniciar.
- **Situação:** resolvido (15/12)
- **Fonte:** `apps/api/scripts/demo-asaas.ts`

---

## 5. Técnico: ambiente, git e deploy

### KB-052 · Montar o ambiente do zero (novo desenvolvedor)
- **Para quem:** técnico
- **Solução:**
  - **Pré-requisitos:** Git com SSH no GitHub, Node 22 (o 20 também funciona), Docker com Compose e, no Windows, WSL2. As portas 3000, 5173, 5434 e 8082 precisam estar livres.
  - **Comandos:**
    1. `git clone` e `git checkout` da branch de trabalho.
    2. `docker compose up -d`.
    3. Em `apps/api`: `npm install`, `cp .env.example .env`, `npx prisma migrate deploy` e `npm run seed`.
    4. Em `apps/web`: `npm install` e `cp .env.example .env`.
    5. Na raiz: `./iniciar.sh`.
  - **Pagamento:** sem `PAGAMENTO_GATEWAY`, o checkout local usa o pagamento simulado.
  - **Acessos de desenvolvimento:** estão no README.
  - **Dados:** o seed não traz os dados criados à mão por outra pessoa. Um dump do banco não vai para o repositório, porque tem CPFs e e-mails.
- **Situação:** resolvido (27/11)

### KB-053 · `npm run test:e2e` apagou meus dados
- **Para quem:** técnico
- **Causa:** os testes e2e apagam o banco e recriam os dados de exemplo.
- **Solução:** não rodar com dados locais que precisam ser mantidos. O checkout ainda não tem teste automático no projeto.
- **Situação:** conhecido (26/11)

### KB-054 · Migração vazia registrada depois do `prisma format`
- **Para quem:** técnico
- **Causa:** o `prisma format` realinhou o schema, uma edição não aplicou, e uma migração vazia foi registrada como aplicada.
- **Solução:** apagar a linha da migração em `_prisma_migrations` e a pasta dela, e então refazer a edição. Conferir com `prisma migrate diff --from-schema-datasource`, que precisa sair vazio.
- **Situação:** resolvido (15/11)

### KB-055 · Em produção o checkout está desligado
- **Para quem:** técnico, admin
- **Causa:** sem `PAGAMENTO_GATEWAY` em produção, não há meio de pagamento, e as lojas seguem vendendo pelo link do parceiro.
- **Solução:**
  - Para ligar: conta Asaas de produção, as variáveis `ASAAS_*` e `CHAVE_CIFRA`, o webhook cadastrado e o IP autorizado (KB-043).
  - Com `PAGAMENTO_GATEWAY=asaas` e alguma variável faltando, o checkout fica desligado e o log mostra o erro.
- **Situação:** conhecido (15/12)

### KB-056 · Como foi o deploy de 15/12
- **Para quem:** técnico
- **Solução:**
  1. Backup do banco antes de tudo, em `/root/backups/antes-deploy-2026-12-15-1733.sql.gz`.
  2. A `main` foi avançada até `8347aa3`.
  3. Foram aplicadas as 4 migrações. Todas só acrescentam colunas e tabelas.
- **Situação:** resolvido (15/12)

### KB-057 · `git push` bloqueado nas permissões do assistente
- **Para quem:** técnico
- **Solução:** a própria pessoa roda o push, por exemplo `git push origin nichos-lista-oficial && git push origin nichos-lista-oficial:main`, ou libera o push nas permissões. O commit `251af66` ficou só local em 15/12.
- **Situação:** conhecido (15/12)

### KB-058 · `pkill` derrubou o próprio terminal
- **Para quem:** técnico
- **Causa:** `pkill -f "node dist/main.js"` também casou com o shell que rodava o comando.
- **Solução:** encerrar os processos pelo PID.
- **Situação:** conhecido

### KB-059 · O limite de 10 compras por minuto
- **Para quem:** técnico
- **Causa:** o `POST /compras` tem limite de 10 por minuto, como proteção contra robôs, e devolve 429.
- **Solução:** nos testes, esperar um minuto antes de repetir.
- **Situação:** conhecido (26/11)

### KB-060 · Login e tokens da plataforma
- **Para quem:** técnico. **Nunca dizer valores.**
- **Solução:**
  - **JWT:** o token de acesso vale 15 minutos e o de renovação 7 dias. Os prazos vêm de `JWT_EXPIRES_IN` e `JWT_REFRESH_EXPIRES_IN`. No navegador, os dois ficam no `localStorage`.
  - **Integrações dos parceiros:** usam assinatura HMAC, com um segredo mostrado uma única vez quando é gerado.
  - **Segredos:** os valores ficam no `.env` do servidor.
- **Situação:** resolvido (27/10)

### KB-067 · O botão "Ajuda" do assistente não aparece
- **Para quem:** técnico, admin
- **Como chega:** "Não vejo o assistente no painel." ou "O chat sumiu."
- **Causa:** o assistente só liga com a chave da Anthropic configurada no servidor. Sem ela, a API responde que ele está desligado e o botão não aparece em nenhuma tela.
- **Solução:**
  - **Ao admin:** o assistente depende de uma configuração do servidor; peça ao time técnico. A tela **Assistente** do painel mostra se ele está ligado.
  - **Técnico:** definir `ANTHROPIC_API_KEY` no `.env` da API e reiniciar. O log da subida diz "Assistente ligado" ou o motivo de estar desligado. Detalhes em `docs/chatbot/README.md`.
- **Situação:** resolvido (16/12)
- **Fonte:** `apps/api/src/modules/assistente/`

---

## 6. Decisões de negócio: como chegamos ao modelo atual

Estas entradas respondem "por que é assim?". O documento do time tem o detalhe de cada uma das 17 decisões: https://claude.ai/artifact/8YPzDQgNXETp4PNLDVoLUJ. Esse documento ainda não tem as decisões do Asaas.

### KB-061 · Como a plataforma fica sabendo de uma venda (#1 e #7)
- **Para quem:** admin
- **Causa:** no modelo de afiliado, o pagamento acontece no checkout do parceiro, e a plataforma só vê o clique. Se o parceiro não avisa, ninguém fica sabendo da venda.
- **Solução:**
  - O pagamento passa pela plataforma, com split no Asaas. Isso garante as comissões da associação e do associado e dispensa a planilha de fechamento.
  - A aba Saques ficou.
- **Situação:** decidido (12/11)

### KB-062 · O modelo de marketplace (referências: Amazon, Fnac e Worten)
- **Para quem:** admin
- **Solução:** foram adotadas seis regras:
  1. repasse depois da entrega mais a carência;
  2. 5 dias úteis para o parceiro resolver uma reclamação;
  3. taxa da associação por categoria;
  4. reembolso sempre feito pela plataforma;
  5. etiqueta de devolução numa fase 2;
  6. sem armazém próprio e sem Mirakl.

  **Correção do usuário em 15/11:** estoque, envio, entrega e nota fiscal são **do parceiro**. A associação cuida só do dinheiro e acompanha o pedido pela API do parceiro.
- **Situação:** decidido (15/11)

### KB-063 · Por que o Asaas (e não PayApp nem iugu)
- **Para quem:** admin
- **Solução:**
  - **PayApp:** não foi identificada. O `payapp.com.br` estava fora do ar.
  - **yugu.com:** é um domínio estacionado. A empresa provável era a iugu.
  - **iugu:** descartada, porque manter subcontas para cerca de 30 milhões de associados não funciona lá.
  - **Asaas:** escolhido pelo estudo do time, por ter a Conta Escrow e um sandbox simples.
- **Situação:** decidido (26/11)

### KB-064 · Por que a cobrança sai do fornecedor e não da associação
- **Para quem:** admin
- **Causa:** quem recebe o dinheiro e repassa pode ser enquadrado pelo Banco Central como subcredenciador (Res. BCB 150).
- **Solução:** a cobrança nasce na subconta do fornecedor, e a associação recebe só a taxa pelo split. Uma consulta jurídica continua recomendada, porque a associação participa da venda ao consumidor.
- **Situação:** decidido (26/11)

### KB-065 · Lista oficial de nichos (#4)
- **Para quem:** admin
- **Causa:** com texto livre, "Fitness", "fitness e saúde" e "Academia/Treino" viravam três nichos diferentes, e o filtro achava só um.
- **Solução:** lista em dois níveis (categoria e subcategoria), com "Outro" e a curadoria das sugestões pelo admin (KB-026). Os segmentos dos parceiros continuam como texto livre.
- **Situação:** decidido e implementado (27/10)

### KB-066 · Situação das 17 decisões em 16/12
- **Para quem:** admin
- **Solução:**
  - **Decididas:**
    - #1 e #7: pagamento pela plataforma;
    - #2: sem mínimo de seguidores, com biometria e CPF;
    - #3: a loja nasce no pagamento;
    - #4: lista de nichos;
    - #5: carência por parceiro;
    - #6: sem limite de produtos;
    - #8: avisos pelo WhatsApp da Meta.
  - **Em parte:** #9. O CPF está obrigatório; associado pessoa jurídica e CNPJ do parceiro seguem em aberto.
  - **De #10 a #17:** abertas. As opções de cada uma estão no documento do time.
- **Situação:** atualizada em 16/12

---

## 7. Perguntas ainda sem resposta

O assistente deve responder "isso ainda não foi decidido" e encaminhar para uma pessoa:

- a ferramenta de biometria na adesão (KB-013);
- o limite de 45 dias da retenção (KB-039);
- a autorização do IP para estornos em produção (KB-043);
- o parceiro sem sistema (KB-032);
- MEI ou CPF para o associado (KB-018);
- o valor definitivo da taxa da associação (KB-027);
- a retenção em produtos da própria associação (KB-049);
- o contrato com os fornecedores: saldo para estorno e responsabilidade perante o consumidor (KB-024, KB-064);
- o prazo de reserva do `@` para cadastros não pagos (KB-017);
- as decisões #10 a #17 (KB-066).

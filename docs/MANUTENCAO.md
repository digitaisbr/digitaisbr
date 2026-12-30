# Manutenção da DigitaisBR: guia de quem chega

Este guia leva uma pessoa nova do zero até publicar uma correção no ar. Ele segue a ordem do primeiro dia:
1. pedir os acessos;
2. instalar as ferramentas;
3. rodar o projeto na própria máquina;
4. mudar algo e testar;
5. publicar.

Quem já sabe uma parte pode pular para a seção seguinte.

Os outros documentos entram em pontos específicos:
- [`context_digitaisbr.md`](../context_digitaisbr.md): as decisões, armadilhas e pendências do projeto. Leia no primeiro dia.
- [`DEPLOY.md`](../DEPLOY.md): como o servidor foi montado.
- [`docs/chatbot/README.md`](chatbot/README.md): o assistente com IA.

> Os trechos marcados **[preencher]** dependem da associação: quem dá cada acesso e com que e-mail. Preencha uma vez e mantenha em dia.

---

## 1. Os acessos que você precisa pedir

Peça tudo no primeiro dia. Sem o GitHub, você não começa; os outros acessos podem chegar depois.

| Serviço | Para quê | Quem libera |
|---|---|---|
| **GitHub**, repositório `digitaisbr/digitaisbr` | Baixar e enviar o código | [preencher] |
| **DigitalOcean** | Entrar no servidor e ver o painel, os custos e os backups | [preencher] |
| **Asaas** (sandbox e produção) | Ver as cobranças, o split e os webhooks dos pagamentos | [preencher] |
| **Anthropic**, em platform.claude.com | A chave do assistente com IA e os créditos | [preencher] |
| **registro.br** | O domínio e o DNS. Quase nunca é preciso mexer aqui. | [preencher] |

Cada pessoa tem o próprio login. **Nunca use uma conta compartilhada nem passe senha por chat ou e-mail.** Se alguém sair da equipe, tire os acessos dessa pessoa no mesmo dia.

---

## 2. Instalar as ferramentas

Você vai precisar destas ferramentas:
- **Git**;
- **Node 22**;
- **Docker**;
- um editor (**Cursor** ou **VS Code**);
- o **Claude Code**;
- o **GitHub CLI**, que é opcional.

### Se você usa Windows

O projeto roda em Linux. No Windows, use o **WSL** (um Ubuntu dentro do Windows):

1. Abra o PowerShell **como administrador** e rode `wsl --install`. Reinicie o computador quando ele pedir.
2. Abra o **Ubuntu** pelo menu Iniciar e crie um usuário e uma senha.
3. Daqui em diante, **todos os comandos deste guia são rodados no terminal do Ubuntu**. Clone o projeto dentro dele (em `~/`, e não em `C:\`), senão tudo fica lento.

### Git

| Sistema | Como instalar |
|---|---|
| Ubuntu / WSL | `sudo apt update && sudo apt install -y git` |
| macOS | `xcode-select --install` |

Depois, diga ao Git quem é você:

```bash
git config --global user.name "Seu Nome"
git config --global user.email "seu-email@exemplo.com"
```

### Node 22

O servidor usa Node 22. Instale a mesma versão pelo **nvm**, que permite trocar de versão sem bagunçar o sistema:

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
# feche e abra o terminal
nvm install 22
node -v        # deve mostrar v22.x
```

### Docker

O banco de dados roda no Docker.

| Sistema | Como instalar |
|---|---|
| Windows | Instale o [Docker Desktop](https://www.docker.com/products/docker-desktop/). Em **Settings → Resources → WSL integration**, ligue o Ubuntu. |
| macOS | Instale o [Docker Desktop](https://www.docker.com/products/docker-desktop/). |
| Ubuntu | `sudo apt install -y docker.io docker-compose-v2 && sudo usermod -aG docker $USER`. Depois, saia e entre de novo na sessão. |

Para conferir, rode `docker run --rm hello-world`. Ele deve imprimir "Hello from Docker!".

### Editor: Cursor ou VS Code

- **Cursor** ([cursor.com](https://cursor.com)): é o VS Code com IA embutida.
- **VS Code** ([code.visualstudio.com](https://code.visualstudio.com)): funciona igual. Instale a extensão do Claude Code.

No Windows, instale a extensão **WSL** no editor e abra o projeto pelo terminal do Ubuntu com `cursor .` ou `code .`.

### Claude Code

O Claude Code é o assistente que lê o projeto, explica o código, faz alterações e roda os testes. A maior parte deste projeto foi feita com ele.

```bash
curl -fsSL https://claude.ai/install.sh | bash
```

Depois, dentro da pasta do projeto, rode `claude` e entre com a sua conta do Claude (um plano Pro ou Max), ou com uma conta da Anthropic com créditos. Também dá para usá-lo de dentro do Cursor ou do VS Code, pela extensão.

Como pedir as coisas a ele:
- **Comece pelo contexto:** "leia o context_digitaisbr.md e me explique como funcionam as comissões".
- **Descreva o problema, não a solução:** "o associado não recebe o aviso de comissão liberada; descubra por quê".
- **Peça para ele testar antes de terminar:** "rode os testes e me mostre o resultado".
- **Revise o que ele mudou antes do commit**, com `git diff`. Quem responde pela mudança é você.

### GitHub CLI (opcional)

O GitHub CLI abre pull requests pelo terminal. Instale seguindo [cli.github.com](https://cli.github.com) e rode `gh auth login`.

---

## 3. Baixar o projeto

### Cadastrar a sua chave SSH no GitHub

O repositório é privado. O GitHub reconhece a sua máquina por uma chave SSH:

```bash
ssh-keygen -t ed25519 -C "seu-email@exemplo.com"    # Enter em tudo
cat ~/.ssh/id_ed25519.pub                             # copie a linha inteira
```

Cole essa linha em **github.com → foto do perfil → Settings → SSH and GPG keys → New SSH key**. Para conferir, rode `ssh -T git@github.com`. Ele deve responder "Hi seu-usuario!".

### Clonar e subir

```bash
git clone git@github.com:digitaisbr/digitaisbr.git digitaisbr
cd digitaisbr
./iniciar.sh
```

Na primeira vez, o script instala as dependências e cria os arquivos `.env`, por isso demora alguns minutos. Em outro terminal, popule o banco com os dados de exemplo:

```bash
cd apps/api && npm run seed
```

Abra **http://localhost:5173**. O código de acesso e as contas de teste estão no [`README.md`](../README.md). São dados só de desenvolvimento.

| O quê | Onde |
|---|---|
| A plataforma | http://localhost:5173 |
| A API e a documentação das rotas | http://localhost:3000/api/docs |
| O banco, visto pelo navegador (Adminer) | http://localhost:8082 (servidor `db`, usuário e senha `digitaisbr`) |

Para parar, aperte **Ctrl+C** no terminal do `iniciar.sh`.

---

## 4. Como o projeto está organizado

```
apps/api/    o servidor: NestJS, Prisma e PostgreSQL
  src/modules/       um módulo por assunto (vendas, comissões, pagamentos, suporte, assistente…)
  prisma/schema.prisma   as tabelas do banco
  prisma/migrations/     cada mudança no banco, em ordem
apps/web/    a interface: React e Ant Design
  src/paginas/admin/     as telas do painel da associação
  src/paginas/portal/    as telas do portal do associado
  src/paginas/publico/   loja, checkout e a página do pedido
docs/        manuais, decisões e a base de conhecimento do assistente
```

Para entender um assunto, peça ao Claude Code: "onde fica a regra da carência da comissão?". Ou procure no `context_digitaisbr.md`.

---

## 5. Fazer uma mudança

### 1. Partir do `main` atualizado

```bash
git checkout main && git pull
git checkout -b corrige-aviso-comissao      # um nome curto que diga o que é
```

### 2. Mudar o código

Mude você mesmo ou com o Claude Code. Com o `iniciar.sh` rodando, a interface e a API recarregam sozinhas a cada arquivo salvo.

**Se a mudança mexe no banco** (um campo ou uma tabela nova), altere `apps/api/prisma/schema.prisma` e gere a migration:

```bash
cd apps/api && npx prisma migrate dev --name descreve-a-mudanca
```

Envie a pasta criada em `prisma/migrations/` junto com o código. **Nunca apague nem edite uma migration que já foi para o ar.** Para desfazer algo, crie uma migration nova.

### 3. Testar

Antes de subir, rode tudo isto:

```bash
cd apps/api
npx tsc --noEmit -p .        # o servidor compila
npx jest                     # testes rápidos
npm run test:e2e             # testes de ponta a ponta (precisam do banco no ar)

cd ../web
npx tsc --noEmit -p .        # a interface compila
```

Depois, abra a tela que você mudou no navegador e faça o caminho que a pessoa faria.

### 3.1 Revisar com o Claude Code

No Claude Code, dentro da pasta do projeto, rode:

```
/code-review
```

Ele procura erros na mudança: um caso esquecido, uma regra quebrada, uma permissão faltando. Corrija o que ele apontar antes de pedir revisão a uma pessoa. Se a mudança mexe em login, permissão, pagamento ou dados pessoais, rode também `/security-review`.

O Claude Code segue as regras do projeto, que estão no `CLAUDE.md` da raiz e valem para quem usar o Claude neste repositório. Se uma regra mudar, atualize esse arquivo no mesmo pull request.

### 4. Enviar e pedir revisão

```bash
git add -A
git status                   # confira se nenhum .env entrou
git commit -m "Aviso de comissão liberada chega ao associado"
git push -u origin corrige-aviso-comissao
gh pr create                 # ou abra o pull request pelo site do GitHub
```

Outra pessoa revisa o pull request e aprova a junção no `main`. Só o que está no `main` vai para o ar.

---

## 6. Publicar no ar

A plataforma roda num **Droplet** da DigitalOcean (um servidor Linux), com Docker, em **https://www.digitaisbr.com.br**. O código fica em `/root/app` e o acesso é pelo usuário `root`. A montagem do servidor está em [`DEPLOY.md`](../DEPLOY.md), que descreve um usuário `digitaisbr`; o servidor real ficou com `root`. Aqui fica só o uso de todo dia.

### Entrar no painel da DigitalOcean

Entre em [cloud.digitalocean.com](https://cloud.digitalocean.com) com o seu login e ligue a verificação em duas etapas. Em **Droplets** aparecem o servidor, o IP, os gráficos de uso e os backups. Em **Billing** aparecem os custos.

### Entrar no servidor

Alguém que já tem acesso precisa cadastrar a sua chave SSH, a mesma do GitHub (`~/.ssh/id_ed25519.pub`). Ela entra no arquivo `/root/.ssh/authorized_keys`, no servidor. Depois disso:

```bash
ssh root@159.223.143.229
cd /root/app
```

Se o SSH não funcionar, o painel da DigitalOcean tem o botão **Console**, que abre um terminal do servidor no navegador.

### Publicar uma versão nova

Depois que o pull request entrou no `main`:

```bash
cd /root/app && git pull
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

Antes de publicar, faça um backup do banco (o comando está logo abaixo). A publicação leva de 5 a 10 minutos, porque o servidor é pequeno, e deixa o site fora do ar por um instante. Se a conexão SSH cair no meio, o build continua no servidor: entre de novo e confira com `$C ps`. As migrations do banco são aplicadas sozinhas. Para conferir, abra o site e veja os logs:

```bash
docker compose -f docker-compose.prod.yml logs -f api      # Ctrl+C sai
```

### Voltar atrás, se algo quebrar

```bash
cd /root/app && git log --oneline -5                 # ache o commit anterior, que funcionava
git checkout <commit>
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

Depois, corrija no `main` e publique de novo com `git checkout main && git pull`. Se a versão que quebrou tinha uma migration, avise a equipe antes de voltar: a migration não é desfeita sozinha.

### Comandos do dia a dia no servidor

```bash
C="docker compose -f docker-compose.prod.yml --env-file .env.production"
$C ps                     # o que está rodando
$C logs -f api            # os logs da API
$C restart api            # reiniciar a API
$C exec -T db pg_dump -U digitaisbr digitaisbr | gzip > backup-$(date +%F).sql.gz   # backup do banco
```

---

## 7. Segredos: as regras

As senhas e as chaves de produção ficam **só** no arquivo `/root/app/.env.production`, no servidor:
- os segredos do JWT;
- a senha do banco;
- o código de acesso;
- a chave do Asaas;
- a chave da Anthropic.

Regras:
- **Nunca no repositório, no chat, no e-mail ou num documento.** O que está no `README` e no `.env.example` vale só para desenvolvimento.
- **Para trocar um segredo:** edite o `.env.production` no servidor e reinicie com `$C up -d`.
- **Se um segredo vazar** (por exemplo, num print ou num commit), troque-o na hora, no servidor e no serviço de origem (Asaas, Anthropic). Apagar o commit não basta.
- **O seed nunca roda em produção:** ele apaga o banco inteiro antes de carregar os dados de exemplo.

---

## 8. Serviços externos

| Serviço | O que olhar | Onde está explicado |
|---|---|---|
| **Asaas** | Cobranças, split, estornos e webhooks. No sandbox dá para testar sem dinheiro. | `docs/DIGITAIS BR · Pagamentos com Asaas.pdf` |
| **Anthropic** | A chave e os créditos do assistente (platform.claude.com → Billing). Sem crédito, o assistente responde "indisponível". | [`docs/chatbot/README.md`](chatbot/README.md) |
| **registro.br** | O DNS aponta o domínio para o IP do Droplet. Só se mexe aqui se o servidor mudar. | [`DEPLOY.md`](../DEPLOY.md), passo 2 |

### O assistente com IA

As respostas do assistente saem da base de conhecimento, em [`docs/chatbot/base-de-conhecimento.md`](chatbot/base-de-conhecimento.md). Quando uma regra da plataforma muda, atualize a entrada correspondente na base, rode `cd apps/api && npx jest` e publique. Sem isso, o assistente continua falando da regra antiga. As perguntas que ele não soube responder aparecem no painel, em **Assistente**.

---

## 9. Problemas comuns

| Sintoma | O que fazer |
|---|---|
| `iniciar.sh` diz que a porta está em uso | Outro programa usa a porta 3000, 5173 ou 5434. Feche-o, ou rode `docker ps` para achar o contêiner antigo. |
| `permission denied` ao usar o Docker no Linux | Faltou entrar no grupo docker: rode `sudo usermod -aG docker $USER`, depois saia e entre de novo. |
| `Permission denied (publickey)` no `git clone` | A chave SSH não está no GitHub (passo 3), ou o seu usuário ainda não tem acesso ao repositório. |
| A API não sobe e reclama do banco | Suba o banco com `docker compose up -d` na raiz e rode `cd apps/api && npx prisma migrate deploy`. |
| Na sua máquina, a tela abre sem dados | Faltou o seed: `cd apps/api && npm run seed`. |
| O site no ar está fora | Entre no servidor, rode `$C ps` e `$C logs --tail 100 api`, e depois `$C up -d`. |
| O botão Ajuda sumiu | A chave da Anthropic está vazia ou sem crédito. Veja o KB-067 na base de conhecimento. |

Se nada disso resolver, abra o Claude Code na pasta do projeto, cole a mensagem de erro e peça: "descubra a causa e me explique antes de mudar qualquer coisa".

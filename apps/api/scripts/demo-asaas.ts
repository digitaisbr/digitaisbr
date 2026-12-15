/**
 * Demonstração do checkout com o sandbox do Asaas, para mostrar ao time.
 *
 *   npx ts-node scripts/demo-asaas.ts preparar          contas no sandbox + parceiro de teste
 *   npx ts-node scripts/demo-asaas.ts entregar CHK-...   o parceiro avisa que entregou
 *   npx ts-node scripts/demo-asaas.ts pular-carencia CHK-...
 *   npx ts-node scripts/demo-asaas.ts limpar            desfaz o preparar no banco
 *
 * Só para o sandbox: recusa rodar com ASAAS_API_URL de produção. O parceiro de
 * teste (scripts/parceiro-teste.mjs) faz o papel do sistema do fornecedor.
 */
import 'dotenv/config';
import { PrismaClient, StatusContaPagamento } from '@prisma/client';
import { cifrar, decifrar } from '../src/common/utils/cifra';

const LOJA = 'ana-silva';
const PARCEIRO = 'Canva Pro';
const PRODUTO = 'Hospedagem Cloud VPS';
const PARCEIRO_URL = 'http://localhost:4010';
const SEGREDO = 'segredo-demo-asaas';
const RETENCAO_DIAS = 45; // o máximo que o Asaas aceita

const prisma = new PrismaClient();
const url = process.env.ASAAS_API_URL ?? '';
const chavePrincipal = process.env.ASAAS_API_KEY ?? '';
const chaveCifra = process.env.CHAVE_CIFRA ?? '';

async function asaas<T = any>(chave: string, metodo: string, caminho: string, corpo?: unknown): Promise<T> {
  const r = await fetch(url + caminho, {
    method: metodo,
    headers: { access_token: chave, 'user-agent': 'DigitaisBR/1.0 (Node.js)', 'content-type': 'application/json' },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  const dados: any = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`Asaas ${r.status} em ${metodo} ${caminho}: ${JSON.stringify(dados?.errors ?? dados)}`);
  return dados as T;
}

/** CPF fictício com dígitos válidos: o sandbox confere o formato. */
function cpfDeTeste(): string {
  const d = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  for (const n of [10, 11]) {
    const r = (d.reduce((s, x, i) => s + x * (n - i), 0) * 10) % 11;
    d.push(r === 10 ? 0 : r);
  }
  return d.join('');
}

async function subconta(nome: string, tipo: string) {
  const conta = await asaas(chavePrincipal, 'POST', '/accounts', {
    name: nome,
    email: `${tipo}.demo.${Date.now()}@example.com`,
    cpfCnpj: cpfDeTeste(),
    birthDate: '1990-05-10',
    mobilePhone: '11987654321',
    incomeValue: 10000,
    address: 'Av. Paulista',
    addressNumber: '1000',
    province: 'Bela Vista',
    postalCode: '01310100',
  });
  await asaas(conta.apiKey, 'POST', '/sandbox/myAccount/approve');
  console.log(`  subconta ${tipo}: ${conta.walletId}`);
  return conta as { id: string; walletId: string; apiKey: string };
}

/** Quem emite cobrança Pix precisa de uma chave Pix na conta. */
async function chavePix(chave: string) {
  const { data } = await asaas<{ data: unknown[] }>(chave, 'GET', '/pix/addressKeys');
  if (data.length) return;
  // logo depois de aprovada, a conta leva alguns segundos para poder usar o Pix
  for (let tentativa = 1; ; tentativa++) {
    try {
      await asaas(chave, 'POST', '/pix/addressKeys', { type: 'EVP' });
      return;
    } catch (e) {
      if (tentativa >= 6 || !/aprovada|excesso/.test((e as Error).message)) throw e;
      await new Promise((r) => setTimeout(r, 10_000));
    }
  }
}

async function preparar() {
  const loja = await prisma.loja.findFirstOrThrow({ where: { slug: LOJA } });
  const parceiro = await prisma.parceiro.findFirstOrThrow({ where: { nome: PARCEIRO } });
  const produto = await prisma.produto.findFirstOrThrow({ where: { nome: PRODUTO } });

  await chavePix(chavePrincipal);
  const contas = await prisma.contaPagamento.findMany({
    where: { OR: [{ parceiroId: parceiro.id }, { associadoId: loja.associadoId }] },
  });
  // cada conta é gravada assim que nasce: se algo falhar depois, rodar de novo retoma daqui
  let fornecedor = contas.find((c) => c.parceiroId === parceiro.id);
  if (!fornecedor) {
    const f = await subconta(`${PARCEIRO} (demo)`, 'fornecedor');
    // a retenção fica na conta que emite: segura a venda inteira, com o split
    await asaas(chavePrincipal, 'POST', `/accounts/${f.id}/escrow`, { daysToExpire: RETENCAO_DIAS, enabled: true });
    fornecedor = await prisma.contaPagamento.create({
      data: {
        parceiroId: parceiro.id, meio: 'asaas', contaId: f.id, walletId: f.walletId,
        chaveCifrada: cifrar(f.apiKey, chaveCifra), status: StatusContaPagamento.APROVADA,
      },
    });
  }
  if (!contas.some((c) => c.associadoId === loja.associadoId)) {
    const a = await subconta('Associada (demo)', 'associado');
    await prisma.contaPagamento.create({
      data: {
        associadoId: loja.associadoId, meio: 'asaas', contaId: a.id, walletId: a.walletId,
        chaveCifrada: cifrar(a.apiKey, chaveCifra), status: StatusContaPagamento.APROVADA,
      },
    });
  }
  try {
    await chavePix(decifrar(fornecedor.chaveCifrada, chaveCifra));
  } catch (e) {
    throw new Error(
      `${(e as Error).message}\nConta nova do fornecedor leva alguns minutos para poder usar o Pix. ` +
        'Rode "preparar" de novo daqui a pouco: ele continua de onde parou.',
    );
  }
  await prisma.parceiro.update({
    where: { id: parceiro.id },
    data: { pedidosUrl: `${PARCEIRO_URL}/pedidos`, webhookSecret: SEGREDO },
  });
  await prisma.produto.update({ where: { id: produto.id }, data: { parceiroId: parceiro.id } });
  console.log(`Pronto. Produto "${PRODUTO}" da loja /${LOJA} vende pelo checkout, fornecido por ${PARCEIRO}.`);
  console.log(`Deixe o parceiro de teste rodando: node scripts/parceiro-teste.mjs`);
}

async function entregar(ref: string) {
  const r = await fetch(`${PARCEIRO_URL}/teste/${encodeURIComponent(ref)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ situacao: 'ENTREGUE', rastreio: 'BR' + Date.now().toString().slice(-9) + 'BR' }),
  });
  if (!r.ok) throw new Error(`O parceiro de teste não conhece ${ref} (${r.status}). Ele estava rodando quando o pedido foi pago?`);
  console.log(`${ref} entregue no parceiro. Na tela Pedidos, clique em "Atualizar" no pedido.`);
}

async function pularCarencia(ref: string) {
  const v = await prisma.venda.findFirstOrThrow({ where: { ref } });
  if (!v.entregueEm) throw new Error(`${ref} ainda não foi entregue.`);
  const ontem = new Date(Date.now() - 60_000);
  await prisma.$transaction([
    prisma.venda.update({ where: { id: v.id }, data: { liberaEm: ontem } }),
    prisma.comissao.updateMany({ where: { vendaId: v.id }, data: { liberaEm: ontem } }),
  ]);
  console.log(`Carência de ${ref} vencida. Na tela Pedidos, clique em "Atualizar em andamento".`);
}

async function limpar() {
  const loja = await prisma.loja.findFirstOrThrow({ where: { slug: LOJA } });
  const parceiro = await prisma.parceiro.findFirstOrThrow({ where: { nome: PARCEIRO } });
  await prisma.contaPagamento.deleteMany({ where: { OR: [{ parceiroId: parceiro.id }, { associadoId: loja.associadoId }] } });
  await prisma.parceiro.update({ where: { id: parceiro.id }, data: { pedidosUrl: null, webhookSecret: null } });
  await prisma.produto.updateMany({ where: { nome: PRODUTO, parceiroId: parceiro.id }, data: { parceiroId: null } });
  console.log('Contas de demonstração removidas do banco. As subcontas continuam no sandbox do Asaas.');
}

async function main() {
  if (!/sandbox/.test(url)) throw new Error('ASAAS_API_URL não é o sandbox: a demonstração só roda em teste.');
  if (!chavePrincipal || !chaveCifra) throw new Error('Faltam ASAAS_API_KEY e CHAVE_CIFRA no .env.');
  const [comando, ref] = process.argv.slice(2);
  if (comando === 'preparar') return preparar();
  if (comando === 'entregar' && ref) return entregar(ref);
  if (comando === 'pular-carencia' && ref) return pularCarencia(ref);
  if (comando === 'limpar') return limpar();
  console.log('Uso: preparar | entregar <CHK-...> | pular-carencia <CHK-...> | limpar');
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

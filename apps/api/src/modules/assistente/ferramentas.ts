import type Anthropic from '@anthropic-ai/sdk';
import { StatusReclamacao } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { num } from '../../common/utils/query.util';
import { ComissoesService } from '../comissoes/comissoes.service';
import { PedidosService } from '../pedidos/pedidos.service';
import type { Publico } from './base-conhecimento';

/**
 * Quem está conversando, decidido pelo servidor: pelo JWT ou pelo código de
 * acesso do link do pedido. As ferramentas só enxergam o que este escopo
 * alcança; nenhuma recebe da conversa um id de pedido, associado ou usuário,
 * a não ser o admin, que já vê qualquer pedido na tela Pedidos.
 */
export type Escopo =
  | { publico: 'comprador'; acesso: string; vendaId: string }
  | { publico: 'associado'; usuarioId: string; associadoId: string }
  | { publico: 'admin' | 'tecnico'; usuarioId: string };

const SEM_PARAMETROS: Anthropic.Tool.InputSchema = { type: 'object', properties: {}, additionalProperties: false };

const ABRIR_TICKET: Anthropic.Tool = {
  name: 'abrir_ticket',
  description:
    'Abre um chamado no suporte da DigitaisBR para uma pessoa da equipe atender. Use quando a pessoa pedir ' +
    'atendimento humano, quando a pergunta não tiver resposta na base, ou quando o problema exigir uma ação ' +
    'que você não pode fazer (reembolso, correção de cadastro, liberação). Pergunte antes de abrir. ' +
    'O resumo deve dizer o problema em 2 a 4 frases, sem repetir dados pessoais.',
  strict: true,
  input_schema: {
    type: 'object',
    properties: {
      assunto: { type: 'string', description: 'Título curto do chamado, até 80 caracteres.' },
      resumo: { type: 'string', description: 'O problema e o que já foi tentado, em 2 a 4 frases.' },
    },
    required: ['assunto', 'resumo'],
    additionalProperties: false,
  },
};

const DEFINICOES: Record<string, Anthropic.Tool> = {
  consultar_pedido: {
    name: 'consultar_pedido',
    description:
      'Situação do pedido de quem está conversando (o do link aberto): etapa, datas de pagamento, envio e ' +
      'entrega, rastreio, prazo de arrependimento, reembolso e reclamações. Não recebe parâmetros: o pedido ' +
      'é sempre o da sessão.',
    strict: true,
    input_schema: SEM_PARAMETROS,
  },
  minhas_comissoes: {
    name: 'minhas_comissoes',
    description:
      'Comissões do associado logado (as 20 mais recentes), com o status, a situação da venda, a data de ' +
      'liberação (liberaEm) e se a venda foi dividida no pagamento; e o saldo: ganho, em carência, sacado e ' +
      'disponível para saque. Não recebe parâmetros.',
    strict: true,
    input_schema: SEM_PARAMETROS,
  },
  meu_cadastro: {
    name: 'meu_cadastro',
    description:
      'Situação do cadastro do associado logado: se o CPF/CNPJ foi informado, nicho (da lista ou "Outro"), ' +
      'endereço completo ou não, plano, loja (no ar ou não) e conta de pagamento (em análise, aprovada, ' +
      'recusada ou inexistente). Nunca devolve o número do documento. Não recebe parâmetros.',
    strict: true,
    input_schema: SEM_PARAMETROS,
  },
  pedido_admin: {
    name: 'pedido_admin',
    description:
      'Um pedido do checkout pelo código (CHK-10071), como na tela Pedidos: status, valores e divisão, ' +
      'parceiro e carência, último erro ao falar com o parceiro (parceiroErro), reclamações, comissão e se ' +
      'as partes já foram liberadas.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { ref: { type: 'string', description: 'Código do pedido, no formato CHK-10071.' } },
      required: ['ref'],
      additionalProperties: false,
    },
  },
  reclamacoes_vencidas: {
    name: 'reclamacoes_vencidas',
    description:
      'Reclamações de compradores ainda abertas e com o prazo do parceiro vencido (até 20), as mais antigas ' +
      'primeiro. Não recebe parâmetros.',
    strict: true,
    input_schema: SEM_PARAMETROS,
  },
  abrir_ticket: ABRIR_TICKET,
};

const POR_PUBLICO: Record<Publico, string[]> = {
  comprador: ['consultar_pedido', 'abrir_ticket'],
  associado: ['minhas_comissoes', 'meu_cadastro', 'abrir_ticket'],
  admin: ['pedido_admin', 'reclamacoes_vencidas', 'abrir_ticket'],
  tecnico: ['pedido_admin', 'reclamacoes_vencidas', 'abrir_ticket'],
};

/** As ferramentas desse público, sempre na mesma ordem: a ordem faz parte do cache. */
export function ferramentasPara(publico: Publico): Anthropic.Tool[] {
  return POR_PUBLICO[publico].map((n) => DEFINICOES[n]);
}

export class ErroDeFerramenta extends Error {}

/** O que abre o chamado; fica no serviço, que sabe da conversa. */
export type AbrirTicket = (assunto: string, resumo: string) => Promise<{ numero: string }>;

export class Ferramentas {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pedidos: PedidosService,
    private readonly comissoes: ComissoesService,
  ) {}

  /** Executa a ferramenta pedida, se ela for deste público. A resposta é o que vai para o Claude. */
  async executar(nome: string, entrada: unknown, escopo: Escopo, abrirTicket: AbrirTicket): Promise<unknown> {
    if (!POR_PUBLICO[escopo.publico].includes(nome)) throw new ErroDeFerramenta(`Ferramenta indisponível: ${nome}`);
    const e = (entrada ?? {}) as Record<string, unknown>;

    switch (nome) {
      case 'consultar_pedido':
        if (escopo.publico !== 'comprador') break;
        return this.consultarPedido(escopo.acesso);
      case 'minhas_comissoes':
        if (escopo.publico !== 'associado') break;
        return this.minhasComissoes(escopo.associadoId);
      case 'meu_cadastro':
        if (escopo.publico !== 'associado') break;
        return this.meuCadastro(escopo.associadoId);
      case 'pedido_admin':
        if (escopo.publico !== 'admin' && escopo.publico !== 'tecnico') break;
        return this.pedidoAdmin(texto(e.ref, 'ref', 20));
      case 'reclamacoes_vencidas':
        if (escopo.publico !== 'admin' && escopo.publico !== 'tecnico') break;
        return this.reclamacoesVencidas();
      case 'abrir_ticket': {
        const t = await abrirTicket(texto(e.assunto, 'assunto', 200), texto(e.resumo, 'resumo', 2000));
        return { aberto: true, numero: t.numero };
      }
    }
    throw new ErroDeFerramenta(`Ferramenta indisponível: ${nome}`);
  }

  // ---------------------------------------------------------------- comprador

  /** A mesma visão da página do pedido, sem nome, e-mail, endereço nem Pix: o assistente não precisa deles. */
  private async consultarPedido(acesso: string) {
    const p = await this.pedidos.acompanhar(acesso);
    return {
      ref: p.ref,
      status: p.status,
      produto: p.produto.nome,
      loja: p.loja?.nome ?? null,
      quantidade: p.quantidade,
      total: p.total,
      aguardandoPix: Boolean(p.pix),
      expiraEm: p.expiraEm,
      criadoEm: p.criadoEm,
      pagoEm: p.pagoEm,
      enviadaEm: p.enviadaEm,
      rastreio: p.rastreio,
      entregueEm: p.entregueEm,
      arrependimentoAte: p.arrependimentoAte,
      reembolsadaEm: p.reembolsadaEm,
      podeReclamar: p.podeReclamar,
      reclamacoes: p.reclamacoes.map((r) => ({
        motivo: r.motivo,
        status: r.status,
        abertaEm: r.abertaEm,
        resolucao: r.resolucao,
      })),
    };
  }

  // ---------------------------------------------------------------- associado

  private async minhasComissoes(associadoId: string) {
    const [comissoes, saldo] = await Promise.all([
      this.prisma.comissao.findMany({
        where: { associadoId },
        orderBy: { criadoEm: 'desc' },
        take: 20,
        include: {
          venda: {
            select: {
              ref: true, status: true, modelo: true, dataVenda: true, entregueEm: true, liberaEm: true,
              divisaoNoPagamento: true, garantiaLiberadaEm: true, reembolsadaEm: true,
              produto: { select: { nome: true } },
              parceiro: { select: { nome: true, carenciaDias: true } },
              reclamacoes: { where: { status: StatusReclamacao.ABERTA }, select: { id: true } },
            },
          },
        },
      }),
      this.comissoes.saldoDisponivel(associadoId),
    ]);

    return {
      saldo,
      hoje: new Date(),
      comissoes: comissoes.map((c) => ({
        venda: c.venda.ref,
        produto: c.venda.produto.nome,
        modelo: c.venda.modelo,
        valor: num(c.valor),
        percentual: num(c.percentual),
        status: c.status,
        pagoEm: c.pagoEm,
        liberaEm: c.liberaEm ?? c.venda.liberaEm,
        statusDaVenda: c.venda.status,
        dataVenda: c.venda.dataVenda,
        entregueEm: c.venda.entregueEm,
        reembolsadaEm: c.venda.reembolsadaEm,
        parceiro: c.venda.parceiro?.nome ?? 'produto da associação',
        carenciaDias: c.venda.parceiro?.carenciaDias ?? null,
        reclamacaoAberta: c.venda.reclamacoes.length > 0,
        divididaNoPagamento: c.venda.divisaoNoPagamento,
        retencaoLiberadaEm: c.venda.garantiaLiberadaEm,
      })),
    };
  }

  private async meuCadastro(associadoId: string) {
    const a = await this.prisma.associado.findUniqueOrThrow({
      where: { id: associadoId },
      select: {
        handle: true, status: true, cpfCnpj: true, nicho: true, nichoId: true,
        cep: true, logradouro: true, numero: true, bairro: true, cidade: true, uf: true,
        membroDesde: true,
        plano: { select: { nome: true } },
        loja: { select: { nome: true, slug: true, ativa: true, _count: { select: { produtos: true } } } },
        contaPagamento: { select: { meio: true, status: true } },
      },
    });
    const digitos = a.cpfCnpj?.replace(/\D/g, '') ?? '';
    return {
      handle: a.handle,
      status: a.status,
      plano: a.plano.nome,
      membroDesde: a.membroDesde,
      documento: digitos ? (digitos.length > 11 ? 'CNPJ informado' : 'CPF informado') : 'não informado',
      nicho: a.nicho
        ? { rotulo: a.nicho, daLista: Boolean(a.nichoId), situacao: a.nichoId ? 'da lista oficial' : 'sugestão ("Outro") aguardando curadoria' }
        : null,
      enderecoCompleto: Boolean(a.cep && a.logradouro && a.numero && a.bairro && a.cidade && a.uf),
      loja: a.loja
        ? { nome: a.loja.nome, link: `/loja/${a.loja.slug}`, noAr: a.loja.ativa, produtos: a.loja._count.produtos }
        : null,
      contaPagamento: a.contaPagamento ? { meio: a.contaPagamento.meio, status: a.contaPagamento.status } : null,
    };
  }

  // ---------------------------------------------------------------- admin

  private async pedidoAdmin(ref: string) {
    const codigo = ref.trim().toUpperCase();
    if (!/^CHK-\d{1,10}$/.test(codigo)) return { erro: 'Código de pedido inválido. O formato é CHK-10071.' };
    const v = await this.prisma.venda.findUnique({
      where: { ref: codigo },
      include: {
        produto: { select: { nome: true } },
        associado: { select: { nome: true, handle: true } },
        parceiro: { select: { nome: true, carenciaDias: true } },
        comissao: { select: { valor: true, status: true, liberaEm: true, pagoEm: true } },
        reclamacoes: { orderBy: { abertaEm: 'desc' } },
      },
    });
    if (!v) return { erro: `Pedido ${codigo} não encontrado.` };

    const agora = new Date();
    const abertas = v.reclamacoes.filter((r) => r.status === StatusReclamacao.ABERTA);
    const entrega = (v.entrega ?? {}) as { cidade?: string; uf?: string };
    return {
      ref: v.ref,
      modelo: v.modelo,
      status: v.status,
      produto: v.produto.nome,
      associado: `${v.associado.nome} (@${v.associado.handle})`,
      parceiro: v.parceiro ? { nome: v.parceiro.nome, carenciaDias: v.parceiro.carenciaDias } : 'produto da associação',
      cliente: v.clienteNome,
      destino: entrega.cidade ? `${entrega.cidade}/${entrega.uf ?? ''}` : null,
      quantidade: v.quantidade,
      total: num(v.total),
      divisao: {
        associacao: num(v.valorAssociacao),
        parceiro: v.valorParceiro === null ? null : num(v.valorParceiro),
        comissao: v.comissao ? num(v.comissao.valor) : null,
        noPagamento: v.divisaoNoPagamento,
      },
      comissao: v.comissao ? { status: v.comissao.status, liberaEm: v.comissao.liberaEm, pagoEm: v.comissao.pagoEm } : null,
      datas: {
        criadoEm: v.criadoEm, expiraEm: v.expiraEm, pagoEm: v.pagoEm, parceiroAvisadoEm: v.parceiroAvisadoEm,
        parceiroConsultadoEm: v.parceiroConsultadoEm, enviadaEm: v.enviadaEm, entregueEm: v.entregueEm,
        liberaEm: v.liberaEm, retencaoLiberadaEm: v.garantiaLiberadaEm, reembolsadaEm: v.reembolsadaEm,
      },
      rastreio: v.rastreio,
      parceiroErro: v.parceiroErro,
      liberada: v.status === 'ENTREGUE' && !!v.liberaEm && v.liberaEm <= agora && abertas.length === 0,
      reclamacoes: v.reclamacoes.map((r) => ({
        motivo: r.motivo,
        descricao: r.descricao.slice(0, 300),
        status: r.status,
        abertaEm: r.abertaEm,
        prazoEm: r.prazoEm,
        vencida: r.status === StatusReclamacao.ABERTA && r.prazoEm < agora,
        resolucao: r.resolucao,
      })),
    };
  }

  private async reclamacoesVencidas() {
    const vencidas = await this.prisma.reclamacao.findMany({
      where: { status: StatusReclamacao.ABERTA, prazoEm: { lt: new Date() } },
      orderBy: { prazoEm: 'asc' },
      take: 20,
      include: { venda: { select: { ref: true, total: true, parceiro: { select: { nome: true } } } } },
    });
    return {
      total: vencidas.length,
      reclamacoes: vencidas.map((r) => ({
        pedido: r.venda.ref,
        total: num(r.venda.total),
        parceiro: r.venda.parceiro?.nome ?? 'produto da associação',
        motivo: r.motivo,
        abertaEm: r.abertaEm,
        prazoEm: r.prazoEm,
      })),
    };
  }
}

function texto(v: unknown, campo: string, max: number): string {
  if (typeof v !== 'string' || !v.trim()) throw new ErroDeFerramenta(`Parâmetro "${campo}" ausente.`);
  return v.trim().slice(0, max);
}

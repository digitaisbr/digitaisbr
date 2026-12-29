import {
  BadGatewayException, BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException,
  OnModuleDestroy, OnModuleInit, ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ModeloVenda, MotivoReclamacao, Prisma, StatusComissao, StatusProduto, StatusReclamacao, StatusVenda, TipoNotificacao,
} from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { AuditoriaService, type Autor } from '../../common/auditoria/auditoria.service';
import { PaginatedResult, paginate } from '../../common/dto/paginated-result';
import type { UsuarioAutenticado } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { decifrar } from '../../common/utils/cifra';
import { num, STATUS_APROVADOS } from '../../common/utils/query.util';
import { aplicarCupom, proximaRef } from '../vendas/vendas.service';
import { FinalizarCompraDto } from './dto/compra.dto';
import {
  FiltrarPedidosDto, FiltrarReclamacoesDto, InformarEnvioDto, ReclamarDto, ReembolsarDto,
  RegistrarRepasseDto, ResolverReclamacaoDto,
} from './dto/pedido.dto';
import { ClienteParceiro, FalhaNoParceiro, type SituacaoNoParceiro } from './cliente-parceiro';
import { GATEWAY_PAGAMENTO, type Conta, type GatewayPagamento } from './gateway/gateway-pagamento';
import { MINUTOS_PARA_PAGAR } from './gateway/gateway-simulado';
import { ratearDesconto } from './ratear';

/** Arrependimento do Código de Defesa do Consumidor, contado da entrega. */
const DIAS_ARREPENDIMENTO = 7;
/** Prazo do parceiro para resolver uma reclamação antes de a associação reembolsar. */
const DIAS_UTEIS_PARA_RESOLVER = 5;
/** Carência quando a venda é de produto da própria associação. */
const CARENCIA_PADRAO = 7;

const DIA = 86_400_000;
/** De quanto em quanto tempo a plataforma pergunta aos parceiros pelos pedidos em andamento. */
const INTERVALO_SINCRONIA_MS = 30 * 60_000;
/** O comprador que abre o pedido dispara uma consulta, se a última for mais antiga que isto. */
const CONSULTA_VELHA_MS = 10 * 60_000;

/** Pedido pago e ainda não desfeito: o dinheiro está com a associação. */
const EM_ANDAMENTO: StatusVenda[] = STATUS_APROVADOS;

/**
 * Venda do checkout cujas partes já podem ser repassadas: entregue, carência
 * vencida e sem reclamação aberta. A comparação com o momento atual dispensa
 * tarefa agendada, como no encerramento de parceria.
 */
export function vendaLiberada(agora = new Date()): Prisma.VendaWhereInput {
  return {
    modelo: ModeloVenda.CHECKOUT,
    status: StatusVenda.ENTREGUE,
    liberaEm: { lte: agora },
    reclamacoes: { none: { status: StatusReclamacao.ABERTA } },
  };
}

/**
 * O produto vende pelo checkout? Os da associação, sim. Os de parceiro, só
 * se ele aceitou o checkout e tem a API de pedidos ligada: é por ela que fica
 * sabendo do pedido pago — sem ela, ninguém despacharia.
 *
 * O carrinho é pago num Pix só, recebido pela associação (decisão de 29/12):
 * nem fornecedor nem associado precisam de conta no meio de pagamento.
 */
export function vendePeloCheckout(
  parceiro: { modeloVenda: ModeloVenda; pedidosUrl: string | null; webhookSecret: string | null } | null,
): boolean {
  if (!parceiro) return true;
  return parceiro.modeloVenda === ModeloVenda.CHECKOUT && Boolean(parceiro.pedidosUrl && parceiro.webhookSecret);
}

export function somarDiasUteis(inicio: Date, dias: number): Date {
  const d = new Date(inicio);
  let restantes = dias;
  while (restantes > 0) {
    d.setDate(d.getDate() + 1);
    const semana = d.getDay();
    if (semana !== 0 && semana !== 6) restantes -= 1;
  }
  return d;
}

const dinheiro = (v: number) => Number(v.toFixed(2));

/**
 * O checkout da plataforma — decisão de 12/11: a associação recebe o dinheiro
 * da venda, divide entre parceiro, associado e associação, e repassa depois
 * da carência. É o modelo dos marketplaces (Amazon, Fnac, Worten).
 *
 * A plataforma cuida só do dinheiro. Estoque, envio e entrega são do
 * parceiro (correção de 15/11): ele recebe o pedido pago pela API de pedidos
 * dele e a plataforma acompanha a situação por ela. A entrega informada pelo
 * parceiro é o que começa a carência. Quem compra finaliza o carrinho com a
 * própria conta e acompanha cada pedido por um link secreto.
 *
 * A associação só põe a mão em pedido de parceiro para reembolsar e para
 * decidir reclamação. Envio e entrega manuais existem para os produtos da
 * própria associação, em que ela é a vendedora.
 */
@Injectable()
export class PedidosService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PedidosService.name);
  private sincronia?: NodeJS.Timeout;
  private readonly siteUrl: string;
  private readonly chaveCifra: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    config: ConfigService,
    @Inject(GATEWAY_PAGAMENTO) private readonly gateway: GatewayPagamento | null,
  ) {
    this.siteUrl = (config.get<string>('SITE_URL') ?? config.get<string>('CORS_ORIGINS')?.split(',')[0] ?? '')
      .trim()
      .replace(/\/+$/, '');
    this.chaveCifra = config.get<string>('CHAVE_CIFRA') ?? '';
  }

  // Sem isto, um pedido entregue que ninguém abrisse nunca começaria a
  // carência e o dinheiro ficaria preso. A consulta é por pedido em
  // andamento e para ao primeiro erro de cada um, sem insistir.
  // Pela mesma razão, a comissão retida no meio de pagamento é solta na
  // mesma rodada: o Asaas não avisa o fim da carência, quem a conta é a plataforma.
  onModuleInit() {
    if (!this.gateway) return;
    this.sincronia = setInterval(() => {
      void this.rodada().catch((e) => this.logger.error(`Rodada de pedidos falhou: ${(e as Error).message}`));
    }, INTERVALO_SINCRONIA_MS);
    this.sincronia.unref();
  }

  onModuleDestroy() {
    if (this.sincronia) clearInterval(this.sincronia);
  }

  // ---------------------------------------------------------------- comprador

  /**
   * Finaliza o carrinho: um pedido (Venda) por produto e um Pix só para todos,
   * na conta da associação, que depois repassa a cada fornecedor.
   */
  async finalizarCompra(dto: FinalizarCompraDto, usuario: UsuarioAutenticado) {
    const gateway = this.cobrador();
    await this.expirarPendentes();
    const agora = new Date();

    const loja = await this.prisma.loja.findUnique({
      where: { slug: dto.loja },
      include: { associado: { include: { plano: true } } },
    });
    if (!loja || !loja.ativa) throw new NotFoundException('Esta loja está indisponível.');

    const naLoja = await this.prisma.lojaProduto.findMany({
      where: { lojaId: loja.id, produtoId: { in: dto.itens.map((i) => i.produtoId) } },
      include: { produto: { include: { categoria: true, parceiro: true } } },
    });
    const itens = dto.itens.map(({ produtoId, quantidade }) => {
      const produto = naLoja.find((lp) => lp.produtoId === produtoId)?.produto;
      if (!produto) throw new NotFoundException('Um dos produtos não está mais nesta loja. Revise o carrinho.');
      const parceiro = produto.parceiro;
      const disponivel =
        produto.status === StatusProduto.ATIVO &&
        (!parceiro || parceiro.ativo || (parceiro.encerraEm !== null && parceiro.encerraEm > agora));
      if (!disponivel) throw new ConflictException(`"${produto.nome}" não está mais disponível. Retire do carrinho.`);
      if (!vendePeloCheckout(parceiro)) {
        throw new ConflictException(`"${produto.nome}" é vendido no site do parceiro. Retire do carrinho.`);
      }
      return { produto, parceiro, quantidade, bruto: dinheiro(num(produto.preco) * quantidade) };
    });

    const compra = await this.prisma.$transaction(async (tx) => {
      // uma compra por vez: a numeração dos pedidos é sequencial, e duas
      // compras com os mesmos produtos em outra ordem travariam uma à outra
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(20261229)`;

      // estoque de parceiro é do parceiro. O da associação é reservado já na
      // criação: a compra pode ser paga dentro do prazo do Pix e não pode
      // descobrir depois que acabou
      for (const { produto, parceiro, quantidade } of itens) {
        if (parceiro || produto.estoque === -1) continue;
        const r = await tx.produto.updateMany({
          where: { id: produto.id, estoque: { gte: quantidade } },
          data: { estoque: { decrement: quantidade } },
        });
        if (r.count === 0) throw new ConflictException(`Estoque insuficiente para "${produto.nome}".`);
        await tx.produto.updateMany({
          where: { id: produto.id, estoque: 0 },
          data: { status: StatusProduto.ESGOTADO },
        });
      }

      // o cupom vale para o carrinho inteiro e conta como um uso só
      const bruto = dinheiro(itens.reduce((s, i) => s + i.bruto, 0));
      const { desconto, cupomId } = await aplicarCupom(tx, loja.associadoId, dto.cupom?.trim() || undefined, bruto);
      const descontos = ratearDesconto(itens.map((i) => i.bruto), desconto);
      const total = dinheiro(bruto - descontos.reduce((s, d) => s + d, 0));
      if (total <= 0) throw new BadRequestException('O valor da compra precisa ser maior que zero.');

      const nova = await tx.compra.create({
        data: {
          acesso: randomBytes(18).toString('base64url'),
          usuarioId: usuario.id,
          lojaId: loja.id,
          total,
          // já nasce com prazo: se o processo cair antes da cobrança, o estoque volta
          expiraEm: new Date(agora.getTime() + MINUTOS_PARA_PAGAR * 60_000),
        },
      });

      for (const [i, { produto, parceiro, quantidade, bruto: valor }] of itens.entries()) {
        const totalItem = dinheiro(valor - descontos[i]);
        const partes = this.dividir(totalItem, {
          comissaoPct: num(produto.comissaoPct) + num(loja.associado.plano.comissaoExtraPct),
          taxaPct: num(produto.categoria.taxaAssociacaoPct),
          temParceiro: Boolean(parceiro),
        });
        await tx.venda.create({
          data: {
            ref: await proximaRef(tx),
            modelo: ModeloVenda.CHECKOUT,
            acesso: randomBytes(18).toString('base64url'),
            compraId: nova.id,
            produtoId: produto.id,
            parceiroId: parceiro?.id ?? null,
            associadoId: loja.associadoId,
            lojaId: loja.id,
            cupomId,
            clienteNome: dto.clienteNome.trim(),
            clienteEmail: usuario.email,
            clienteCpf: dto.clienteCpf,
            clienteTelefone: dto.clienteTelefone,
            entrega: dto.entrega ? { ...dto.entrega } : undefined,
            quantidade,
            precoUnitario: produto.preco,
            desconto: descontos[i],
            total: totalItem,
            valorAssociacao: partes.associacao,
            valorParceiro: partes.parceiro,
            status: StatusVenda.AGUARDANDO_PGTO,
            dataVenda: agora,
            comissao: {
              create: {
                associadoId: loja.associadoId,
                percentual: partes.comissaoPct,
                valor: partes.comissao,
                status: StatusComissao.AGUARDANDO_PGTO,
              },
            },
          },
        });
      }
      return nova;
    }, { timeout: 20_000, maxWait: 10_000 });

    try {
      const cobranca = await gateway.cobrar({
        ref: compra.id,
        valor: num(compra.total),
        descricao: `Compra na loja ${loja.nome}: ${itens.map((i) => `${i.quantidade}x ${i.produto.nome}`).join(', ')}`,
        cliente: { nome: dto.clienteNome.trim(), email: usuario.email, cpf: dto.clienteCpf },
        emissor: null,
        partes: [],
      });
      await this.prisma.compra.update({
        where: { id: compra.id },
        data: { pagamentoRef: cobranca.ref, pagamentoPix: cobranca.pixCopiaECola, expiraEm: cobranca.expiraEm },
      });
    } catch (e) {
      // sem cobrança não há como pagar: desfaz a reserva em vez de deixar o
      // estoque preso até o prazo vencer
      this.logger.error(`Cobrança da compra ${compra.id} falhou: ${(e as Error).message}`);
      await this.cancelarCompra(compra.id);
      throw new ServiceUnavailableException('Não foi possível gerar o pagamento. Tente de novo em instantes.');
    }

    return { acesso: compra.acesso };
  }

  /** A compra e o Pix, pelo link secreto. */
  async verCompra(acesso: string) {
    await this.expirarPendentes();
    const c = await this.prisma.compra.findUnique({
      where: { acesso },
      include: {
        loja: { select: { nome: true, slug: true } },
        vendas: { orderBy: { ref: 'asc' }, include: { produto: { select: { nome: true, imagemUrl: true } } } },
      },
    });
    if (!c) throw new NotFoundException('Compra não encontrada.');
    const situacao = this.situacaoDaCompra(c);
    return {
      situacao,
      loja: c.loja,
      total: num(c.total),
      criadoEm: c.criadoEm,
      expiraEm: c.expiraEm,
      pagoEm: c.pagoEm,
      pix: situacao === 'AGUARDANDO_PGTO' ? c.pagamentoPix : null,
      pagamentoSimulado: Boolean(this.gateway?.simulado || this.gateway?.pagarNoTeste),
      meioPagamento: this.gateway?.nome ?? null,
      pedidos: c.vendas.map((v) => ({
        ref: v.ref,
        acesso: v.acesso,
        status: v.status,
        produto: v.produto,
        quantidade: v.quantidade,
        precoUnitario: num(v.precoUnitario),
        desconto: num(v.desconto),
        total: num(v.total),
      })),
    };
  }

  async minhasCompras(usuarioId: string) {
    await this.expirarPendentes();
    const compras = await this.prisma.compra.findMany({
      where: { usuarioId },
      orderBy: { criadoEm: 'desc' },
      take: 50,
      include: {
        loja: { select: { nome: true, slug: true } },
        vendas: {
          orderBy: { ref: 'asc' },
          select: { ref: true, acesso: true, status: true, quantidade: true, produto: { select: { nome: true } } },
        },
      },
    });
    return compras.map((c) => ({
      acesso: c.acesso,
      situacao: this.situacaoDaCompra(c),
      loja: c.loja,
      total: num(c.total),
      criadoEm: c.criadoEm,
      pedidos: c.vendas,
    }));
  }

  /** O que o comprador vê pelo link do pedido. Não expõe CPF nem partes da divisão. */
  async acompanhar(acesso: string) {
    await this.expirarPendentes();
    const antes = await this.prisma.venda.findUnique({
      where: { acesso },
      select: { id: true, parceiroId: true, status: true, parceiroConsultadoEm: true },
    });
    const emAberto = antes?.status === StatusVenda.PAGA || antes?.status === StatusVenda.ENVIADA;
    const velha = !antes?.parceiroConsultadoEm || Date.now() - antes.parceiroConsultadoEm.getTime() > CONSULTA_VELHA_MS;
    if (antes?.parceiroId && emAberto && velha) {
      // quem abre o pedido quer saber onde ele está: pergunta ao parceiro na hora
      await this.sincronizar(antes.id).catch(() => undefined);
    }

    const v = await this.prisma.venda.findUnique({
      where: { acesso },
      include: {
        produto: { select: { nome: true, imagemUrl: true } },
        loja: { select: { nome: true, slug: true } },
        compra: { select: { acesso: true, expiraEm: true } },
        reclamacoes: { orderBy: { abertaEm: 'desc' } },
      },
    });
    if (!v) throw new NotFoundException('Pedido não encontrado.');

    return {
      ref: v.ref,
      status: v.status,
      produto: v.produto,
      loja: v.loja,
      quantidade: v.quantidade,
      precoUnitario: num(v.precoUnitario),
      desconto: num(v.desconto),
      total: num(v.total),
      clienteNome: v.clienteNome,
      clienteEmail: v.clienteEmail,
      entrega: v.entrega,
      pix: v.status === StatusVenda.AGUARDANDO_PGTO ? v.pagamentoPix : null,
      /** o Pix de um pedido do carrinho fica na página da compra */
      compra: v.compra?.acesso ?? null,
      pagamentoSimulado: Boolean(this.gateway?.simulado || this.gateway?.pagarNoTeste),
      meioPagamento: this.gateway?.nome ?? null,
      criadoEm: v.criadoEm,
      expiraEm: v.expiraEm ?? v.compra?.expiraEm ?? null,
      pagoEm: v.pagoEm,
      enviadaEm: v.enviadaEm,
      rastreio: v.rastreio,
      entregueEm: v.entregueEm,
      reembolsadaEm: v.reembolsadaEm,
      arrependimentoAte: v.entregueEm ? new Date(v.entregueEm.getTime() + DIAS_ARREPENDIMENTO * DIA) : null,
      podeReclamar: this.motivoParaNaoReclamar(v, MotivoReclamacao.OUTRO) === null,
      reclamacoes: v.reclamacoes.map((r) => ({
        motivo: r.motivo,
        descricao: r.descricao,
        status: r.status,
        abertaEm: r.abertaEm,
        resolucao: r.resolucao,
      })),
    };
  }

  /**
   * O botão de teste da tela do pedido: com o meio simulado, ou com o sandbox
   * do Asaas, que recebe o pagamento de verdade. A confirmação não espera o
   * aviso do Asaas (que pode nem chegar a uma máquina local); quando chega,
   * encontra o pedido já pago e não faz nada.
   */
  async simularPagamento(acesso: string) {
    this.exigirTeste();
    const v = await this.prisma.venda.findUnique({
      where: { acesso },
      select: { pagamentoRef: true, parceiroId: true, divisaoNoPagamento: true, status: true },
    });
    if (!v?.pagamentoRef) throw new NotFoundException('Pedido não encontrado.');
    if (v.status === StatusVenda.AGUARDANDO_PGTO) await this.pagarNoTeste(v.pagamentoRef, await this.emissorDe(v));
    return this.confirmarPagamento(v.pagamentoRef);
  }

  async simularPagamentoDaCompra(acesso: string) {
    this.exigirTeste();
    const c = await this.prisma.compra.findUnique({ where: { acesso } });
    if (!c?.pagamentoRef) throw new NotFoundException('Compra não encontrada.');
    const situacao = this.situacaoDaCompra(c);
    if (situacao === 'CANCELADA') throw new ConflictException('O prazo para pagar esta compra acabou.');
    if (situacao === 'AGUARDANDO_PGTO') await this.pagarNoTeste(c.pagamentoRef, null);
    await this.confirmarPagamento(c.pagamentoRef);
    return { situacao: 'PAGA' };
  }

  /**
   * O outro botão de teste: faz o papel do parceiro avisando a entrega, para a
   * demonstração seguir até a carência sem o sistema do fornecedor.
   */
  async simularEntrega(acesso: string) {
    this.exigirTeste();
    const v = await this.prisma.venda.findUnique({ where: { acesso }, include: { parceiro: true } });
    if (!v) throw new NotFoundException('Pedido não encontrado.');
    if (v.status !== StatusVenda.PAGA && v.status !== StatusVenda.ENVIADA) {
      throw new ConflictException(`O pedido ${v.ref} está ${this.rotulo(v.status)}: não pode ser entregue.`);
    }
    const agora = new Date();
    const liberaEm = await this.registrarEntrega(v, agora, { enviadaEm: v.enviadaEm ?? agora });
    return { ref: v.ref, status: StatusVenda.ENTREGUE, liberaEm };
  }

  private exigirTeste() {
    if (!this.gateway?.simulado && !this.gateway?.pagarNoTeste) {
      throw new ForbiddenException('Pagamento simulado desligado.');
    }
  }

  private async pagarNoTeste(ref: string, emissor: Conta) {
    await this.gateway?.pagarNoTeste?.({ ref, emissor }).catch((e: Error) => {
      this.logger.warn(`Pagamento de teste não confirmado no meio: ${e.message}`);
      throw new ServiceUnavailableException('O sandbox do Asaas não confirmou o pagamento. Tente de novo em instantes.');
    });
  }

  async reclamar(acesso: string, dto: ReclamarDto) {
    const v = await this.prisma.venda.findUnique({ where: { acesso }, include: { reclamacoes: true } });
    if (!v) throw new NotFoundException('Pedido não encontrado.');
    const impedimento = this.motivoParaNaoReclamar(v, dto.motivo);
    if (impedimento) throw new ConflictException(impedimento);

    const agora = new Date();
    const r = await this.prisma.reclamacao.create({
      data: {
        vendaId: v.id,
        motivo: dto.motivo,
        descricao: dto.descricao.trim(),
        prazoEm: somarDiasUteis(agora, DIAS_UTEIS_PARA_RESOLVER),
      },
    });
    return { status: r.status, prazoEm: r.prazoEm };
  }

  // ---------------------------------------------------------------- pagamento

  /**
   * Pagamento confirmado pelo meio de pagamento. Idempotente: meios de
   * pagamento reenviam a confirmação.
   */
  async confirmarPagamento(pagamentoRef: string) {
    const compra = await this.prisma.compra.findUnique({ where: { pagamentoRef }, select: { id: true } });
    if (compra) return this.confirmarCompra(compra.id);

    const v = await this.prisma.venda.findUnique({ where: { pagamentoRef }, include: { produto: true } });
    if (!v) throw new NotFoundException('Cobrança desconhecida.');
    if (v.status !== StatusVenda.AGUARDANDO_PGTO) {
      if (v.status === StatusVenda.CANCELADA) {
        // pago depois do prazo: o estoque já voltou e pode ter sido vendido
        // a outro comprador — devolve o dinheiro em vez de vender sem produto
        await this.cobrador().estornar({ ref: pagamentoRef, valor: num(v.total), emissor: await this.emissorDe(v) });
        this.logger.warn(`${v.ref} foi pago depois de expirar; pagamento estornado.`);
        return { ref: v.ref, status: v.status, estornado: true };
      }
      return { ref: v.ref, status: v.status };
    }

    await this.prisma.$transaction((tx) => this.marcarPaga(tx, v));
    if (v.parceiroId) await this.avisarParceiro(v.id);
    return { ref: v.ref, status: StatusVenda.PAGA };
  }

  /** O Pix da compra paga todos os pedidos dela de uma vez. */
  private async confirmarCompra(id: string): Promise<{ ref: string; status: StatusVenda; estornado?: boolean }> {
    const c = await this.prisma.compra.findUniqueOrThrow({
      where: { id },
      include: { vendas: { include: { produto: true } } },
    });
    if (c.pagoEm) return { ref: c.id, status: StatusVenda.PAGA };
    if (c.canceladaEm) {
      // pago depois do prazo: o estoque já voltou — devolve o dinheiro
      await this.cobrador().estornar({ ref: c.pagamentoRef!, valor: num(c.total), emissor: null });
      this.logger.warn(`A compra ${c.id} foi paga depois de expirar; pagamento estornado.`);
      return { ref: c.id, status: StatusVenda.CANCELADA, estornado: true };
    }

    const confirmou = await this.prisma.$transaction(async (tx) => {
      const r = await tx.compra.updateMany({
        where: { id, pagoEm: null, canceladaEm: null },
        data: { pagoEm: new Date(), pagamentoPix: null },
      });
      if (r.count === 0) return false;
      for (const v of c.vendas) await this.marcarPaga(tx, v);
      return true;
    }, { timeout: 20_000 });
    // outra confirmação, ou o vencimento, chegou no meio: trata pelo estado novo
    if (!confirmou) return this.confirmarCompra(id);

    for (const v of c.vendas) if (v.parceiroId) await this.avisarParceiro(v.id);
    return { ref: c.id, status: StatusVenda.PAGA };
  }

  private async marcarPaga(tx: Prisma.TransactionClient, v: Prisma.VendaGetPayload<{ include: { produto: true } }>) {
    const r = await tx.venda.updateMany({
      where: { id: v.id, status: StatusVenda.AGUARDANDO_PGTO },
      data: { status: StatusVenda.PAGA, pagoEm: new Date(), pagamentoPix: null },
    });
    if (r.count === 0) return; // outra confirmação chegou antes

    const comissao = await tx.comissao.update({
      where: { vendaId: v.id },
      data: { status: StatusComissao.PROCESSANDO },
    });
    await tx.produto.update({ where: { id: v.produtoId }, data: { totalVendas: { increment: v.quantidade } } });
    // a loja vende pelo link de origem do associado: alimenta a performance
    await tx.linkAfiliado.updateMany({
      where: { associadoId: v.associadoId, produtoId: v.produtoId },
      data: {
        conversoes: { increment: 1 },
        receita: { increment: v.total },
        comissao: { increment: comissao.valor },
      },
    });
    await tx.notificacao.create({
      data: {
        associadoId: v.associadoId,
        titulo: 'Nova venda na sua loja',
        mensagem: `${v.clienteNome} comprou "${v.produto.nome}" — R$ ${num(v.total).toFixed(2)}. Sua comissão: R$ ${num(comissao.valor).toFixed(2)}.`,
        tipo: TipoNotificacao.VENDA,
        link: '/portal/vendas',
      },
    });
  }

  // ---------------------------------------------------------------- parceiro

  /**
   * Manda o pedido pago para a API de pedidos do parceiro. Uma falha não
   * desfaz o pagamento: fica registrada no pedido e é tentada de novo na
   * próxima sincronia ou pelo botão da tela de Pedidos.
   */
  private async avisarParceiro(id: string): Promise<boolean> {
    const v = await this.prisma.venda.findUniqueOrThrow({
      where: { id },
      include: { produto: { select: { sku: true, nome: true } }, parceiro: true },
    });
    if (!v.parceiro?.pedidosUrl || !v.parceiro.webhookSecret || v.parceiroAvisadoEm) return true;

    try {
      await ClienteParceiro.avisar(v.parceiro.pedidosUrl, v.parceiro.webhookSecret, {
        ref: v.ref,
        pagoEm: (v.pagoEm ?? new Date()).toISOString(),
        produto: v.produto,
        quantidade: v.quantidade,
        precoUnitario: num(v.precoUnitario),
        desconto: num(v.desconto),
        total: num(v.total),
        valorParceiro: num(v.valorParceiro),
        cliente: { nome: v.clienteNome, email: v.clienteEmail, cpf: v.clienteCpf, telefone: v.clienteTelefone },
        entrega: v.entrega,
        linkComprador: `${this.siteUrl}/pedido/${v.acesso}`,
      });
      await this.prisma.venda.update({ where: { id }, data: { parceiroAvisadoEm: new Date(), parceiroErro: null } });
      return true;
    } catch (e) {
      await this.registrarFalha(id, v.ref, e);
      return false;
    }
  }

  /**
   * Pergunta ao parceiro onde está o pedido e traz a situação para cá. Avisa
   * antes, se o aviso do pagamento ainda não tinha chegado.
   */
  async sincronizar(id: string) {
    const v = await this.prisma.venda.findUniqueOrThrow({ where: { id }, include: { parceiro: true } });
    if (!v.parceiro) throw new ConflictException('Pedido de produto da associação: não há parceiro a consultar.');
    if (!v.parceiro.pedidosUrl || !v.parceiro.webhookSecret) {
      throw new ConflictException(`${v.parceiro.nome} não tem a API de pedidos configurada.`);
    }
    if (v.status !== StatusVenda.PAGA && v.status !== StatusVenda.ENVIADA) {
      return { ref: v.ref, status: v.status };
    }
    if (!v.parceiroAvisadoEm && !(await this.avisarParceiro(id))) {
      throw new ServiceUnavailableException(
        `Não foi possível entregar o pedido ao sistema de ${v.parceiro.nome}. ${(await this.erroDe(id)) ?? ''}`.trim(),
      );
    }

    let situacao: SituacaoNoParceiro;
    try {
      situacao = await ClienteParceiro.consultar(v.parceiro.pedidosUrl, v.parceiro.webhookSecret, v.ref);
    } catch (e) {
      await this.registrarFalha(id, v.ref, e);
      throw new ServiceUnavailableException((e as Error).message);
    }

    await this.aplicarSituacao(v, situacao);
    const depois = await this.prisma.venda.findUniqueOrThrow({ where: { id }, select: { status: true, rastreio: true } });
    return { ref: v.ref, situacaoNoParceiro: situacao.situacao, ...depois };
  }

  /** O que roda a cada 30 minutos e no botão "Atualizar em andamento". */
  async rodada() {
    const sincronia = await this.sincronizarAndamento();
    const { liberadas } = await this.liberarGarantias();
    return { ...sincronia, comissoesLiberadas: liberadas };
  }

  /** Os pedidos pagos e ainda não entregues, em lote. */
  async sincronizarAndamento() {
    const pendentes = await this.prisma.venda.findMany({
      where: {
        modelo: ModeloVenda.CHECKOUT,
        parceiroId: { not: null },
        status: { in: [StatusVenda.PAGA, StatusVenda.ENVIADA] },
        parceiro: { pedidosUrl: { not: null } },
      },
      orderBy: { parceiroConsultadoEm: { sort: 'asc', nulls: 'first' } },
      select: { id: true },
      take: 100,
    });
    let atualizados = 0;
    for (const { id } of pendentes) {
      // um parceiro fora do ar não pode travar a consulta dos outros
      await this.sincronizar(id).then(() => (atualizados += 1)).catch(() => undefined);
    }
    return { consultados: pendentes.length, atualizados };
  }

  private async aplicarSituacao(
    v: { id: string; ref: string; status: StatusVenda; enviadaEm: Date | null; parceiro: { carenciaDias: number } | null },
    s: SituacaoNoParceiro,
  ) {
    const agora = new Date();
    const data = (texto?: string | null) => {
      const d = texto ? new Date(texto) : null;
      // data inválida ou no futuro não pode antecipar a liberação do dinheiro
      return d && !Number.isNaN(d.getTime()) && d <= agora ? d : agora;
    };
    await this.prisma.venda.update({ where: { id: v.id }, data: { parceiroConsultadoEm: agora, parceiroErro: null } });

    if (s.situacao === 'CANCELADO') {
      // o parceiro não vai entregar (sem estoque, endereço não atendido…):
      // o comprador recebe o dinheiro de volta na hora
      await this.reembolsar(
        v.id,
        { motivo: `O vendedor cancelou o pedido${s.motivo ? `: ${s.motivo}` : '.'}` },
        {},
      );
      return;
    }
    if (s.situacao === 'ENVIADO' && v.status === StatusVenda.PAGA) {
      await this.prisma.venda.update({
        where: { id: v.id },
        data: { status: StatusVenda.ENVIADA, rastreio: s.rastreio?.trim() || null, enviadaEm: data(s.enviadoEm) },
      });
    }
    if (s.situacao === 'ENTREGUE') {
      await this.registrarEntrega(v, data(s.entregueEm), {
        rastreio: s.rastreio?.trim() || undefined,
        enviadaEm: v.enviadaEm ?? data(s.enviadoEm),
      });
    }
  }

  private async registrarFalha(id: string, ref: string, e: unknown) {
    const mensagem = e instanceof FalhaNoParceiro ? e.message : `Erro inesperado: ${(e as Error).message}`;
    this.logger.warn(`Parceiro do pedido ${ref}: ${mensagem}`);
    await this.prisma.venda.update({ where: { id }, data: { parceiroErro: mensagem.slice(0, 500) } });
  }

  private async erroDe(id: string) {
    return (await this.prisma.venda.findUnique({ where: { id }, select: { parceiroErro: true } }))?.parceiroErro;
  }

  // ---------------------------------------------------------------- administração

  async listar(f: FiltrarPedidosDto): Promise<PaginatedResult<unknown>> {
    await this.expirarPendentes();
    const agora = new Date();
    const where: Prisma.VendaWhereInput = {
      modelo: ModeloVenda.CHECKOUT,
      ...(f.status ? { status: f.status } : {}),
      ...(f.parceiroId ? { parceiroId: f.parceiroId } : {}),
      ...(f.search
        ? {
            OR: [
              { ref: { contains: f.search, mode: Prisma.QueryMode.insensitive } },
              { clienteNome: { contains: f.search, mode: Prisma.QueryMode.insensitive } },
              { clienteEmail: { contains: f.search, mode: Prisma.QueryMode.insensitive } },
              { produto: { nome: { contains: f.search, mode: Prisma.QueryMode.insensitive } } },
            ],
          }
        : {}),
    };

    const [total, vendas] = await this.prisma.$transaction([
      this.prisma.venda.count({ where }),
      this.prisma.venda.findMany({
        where,
        skip: f.skip,
        take: f.limit,
        orderBy: { criadoEm: 'desc' },
        include: {
          produto: { select: { id: true, nome: true } },
          associado: { select: { id: true, nome: true, handle: true } },
          parceiro: { select: { id: true, nome: true, carenciaDias: true } },
          comissao: { select: { valor: true, status: true } },
          reclamacoes: { where: { status: StatusReclamacao.ABERTA }, select: { id: true, prazoEm: true } },
        },
      }),
    ]);

    const data = vendas.map(({ acesso, pagamentoPix, clienteCpf, reclamacoes, ...v }) => {
      void pagamentoPix;
      return {
        ...v,
        // o administrador manda o link ao comprador quando ele perde o e-mail
        linkComprador: acesso ? `/pedido/${acesso}` : null,
        clienteCpf,
        precoUnitario: num(v.precoUnitario),
        desconto: num(v.desconto),
        total: num(v.total),
        valorAssociacao: num(v.valorAssociacao),
        valorParceiro: v.valorParceiro === null ? null : num(v.valorParceiro),
        comissao: v.comissao ? { ...v.comissao, valor: num(v.comissao.valor) } : null,
        reclamacaoAberta: reclamacoes[0] ?? null,
        liberada:
          v.status === StatusVenda.ENTREGUE && !!v.liberaEm && v.liberaEm <= agora && reclamacoes.length === 0,
      };
    });

    return paginate(data, total, f.page, f.limit);
  }

  /** Só para produto da associação: no de parceiro, o envio vem do sistema dele. */
  async informarEnvio(id: string, dto: InformarEnvioDto, autor: Autor) {
    const v = await this.pedido(id);
    this.recusarSeForDoParceiro(v);
    // reenviar com outro código corrige um rastreio digitado errado
    if (v.status !== StatusVenda.PAGA && v.status !== StatusVenda.ENVIADA) {
      throw new ConflictException(`O pedido ${v.ref} está ${this.rotulo(v.status)}: não pode ser enviado.`);
    }
    const r = await this.prisma.venda.update({
      where: { id },
      data: { status: StatusVenda.ENVIADA, rastreio: dto.rastreio.trim(), enviadaEm: v.enviadaEm ?? new Date() },
    });
    await this.auditoria.registrar('ALTERAR_STATUS', 'Pedido', id, autor, { status: r.status, rastreio: r.rastreio });
    return { ref: r.ref, status: r.status, rastreio: r.rastreio };
  }

  /**
   * Entrega confirmada à mão: só para produto da associação, e vale também
   * direto do pago, para produto digital ou entregue em mãos.
   */
  async confirmarEntrega(id: string, autor: Autor) {
    const v = await this.pedido(id);
    this.recusarSeForDoParceiro(v);
    if (v.status !== StatusVenda.PAGA && v.status !== StatusVenda.ENVIADA) {
      throw new ConflictException(`O pedido ${v.ref} está ${this.rotulo(v.status)}: não pode ser entregue.`);
    }
    const liberaEm = await this.registrarEntrega(v, new Date());
    await this.auditoria.registrar('ALTERAR_STATUS', 'Pedido', id, autor, { status: StatusVenda.ENTREGUE, liberaEm });
    return { ref: v.ref, status: StatusVenda.ENTREGUE, liberaEm };
  }

  /** Entrega: começa a carência. Daqui a liberaEm, as partes podem ser repassadas. */
  private async registrarEntrega(
    v: { id: string; ref: string; parceiro: { carenciaDias: number } | null },
    entregueEm: Date,
    extra: { rastreio?: string; enviadaEm?: Date } = {},
  ) {
    const carencia = v.parceiro?.carenciaDias ?? CARENCIA_PADRAO;
    const liberaEm = new Date(entregueEm.getTime() + carencia * DIA);
    const venda = await this.prisma.venda.update({
      where: { id: v.id },
      data: { status: StatusVenda.ENTREGUE, entregueEm, liberaEm, ...extra },
      select: { associadoId: true },
    });
    await this.prisma.$transaction([
      this.prisma.comissao.update({ where: { vendaId: v.id }, data: { liberaEm } }),
      this.prisma.notificacao.create({
        data: {
          associadoId: venda.associadoId,
          titulo: 'Pedido entregue',
          mensagem: `O pedido ${v.ref} foi entregue. Sua comissão fica em carência até ${liberaEm.toLocaleDateString('pt-BR')}.`,
          tipo: TipoNotificacao.COMISSAO,
          link: '/portal/financeiro',
        },
      }),
    ]);
    return liberaEm;
  }

  /**
   * Devolve o dinheiro ao comprador e desfaz a divisão. Depois da liberação,
   * as partes já entraram nos saldos: saem deles, e o que já foi repassado é
   * descontado do próximo repasse.
   */
  async reembolsar(id: string, dto: ReembolsarDto, autor: Autor) {
    const v = await this.pedido(id);
    if (!EM_ANDAMENTO.includes(v.status)) {
      throw new ConflictException(`O pedido ${v.ref} está ${this.rotulo(v.status)}: não há o que reembolsar.`);
    }
    const aposLiberacao = !!v.liberaEm && v.liberaEm <= new Date();

    // recusado pelo meio, o pedido fica como estava e o admin vê o motivo
    const { aguardandoAutorizacao } = await this.cobrador()
      // pedido do carrinho: devolve só a parte dele no Pix da compra
      .estornar({ ref: (v.pagamentoRef ?? v.compra?.pagamentoRef)!, valor: num(v.total), emissor: await this.emissorDe(v) })
      .catch((e: Error) => {
        this.logger.error(`Estorno de ${v.ref} recusado: ${e.message}`);
        throw new BadGatewayException(`O meio de pagamento não fez o estorno. ${e.message}`);
      });
    if (aguardandoAutorizacao) {
      this.logger.warn(`Estorno de ${v.ref} aguarda autorização no painel do meio de pagamento.`);
    }
    await this.prisma.$transaction(async (tx) => {
      await this.desfazer(tx, id, StatusVenda.REEMBOLSADA);
      await tx.reclamacao.updateMany({
        where: { vendaId: id, status: StatusReclamacao.ABERTA },
        data: { status: StatusReclamacao.REEMBOLSADA, resolucao: dto.motivo, resolvidaEm: new Date() },
      });
      await tx.notificacao.create({
        data: {
          associadoId: v.associadoId,
          titulo: 'Venda reembolsada',
          mensagem: `O pedido ${v.ref} foi reembolsado ao comprador e a comissão de R$ ${num(v.comissao?.valor).toFixed(2)} foi cancelada.`,
          tipo: TipoNotificacao.COMISSAO,
          link: '/portal/financeiro',
        },
      });
    });
    await this.auditoria.registrar('ALTERAR_STATUS', 'Pedido', id, autor, {
      status: StatusVenda.REEMBOLSADA, motivo: dto.motivo, aposLiberacao, aguardandoAutorizacao,
    });
    return { ref: v.ref, status: StatusVenda.REEMBOLSADA, aposLiberacao, aguardandoAutorizacao };
  }

  async listarReclamacoes(f: FiltrarReclamacoesDto) {
    const agora = new Date();
    const lista = await this.prisma.reclamacao.findMany({
      where: f.status ? { status: f.status } : {},
      orderBy: [{ status: 'asc' }, { prazoEm: 'asc' }],
      take: 200,
      include: {
        venda: {
          select: {
            id: true, ref: true, status: true, total: true, clienteNome: true, clienteEmail: true,
            clienteTelefone: true, entregueEm: true,
            produto: { select: { nome: true } },
            parceiro: { select: { id: true, nome: true, email: true } },
          },
        },
      },
    });
    return lista.map((r) => ({
      ...r,
      venda: { ...r.venda, total: num(r.venda.total) },
      // vencido o prazo do parceiro, a associação pode reembolsar (regra da Fnac)
      vencida: r.status === StatusReclamacao.ABERTA && r.prazoEm < agora,
    }));
  }

  async resolverReclamacao(id: string, dto: ResolverReclamacaoDto, autor: Autor) {
    const r = await this.prisma.reclamacao.findUniqueOrThrow({ where: { id } });
    if (r.status !== StatusReclamacao.ABERTA) {
      throw new ConflictException('Esta reclamação já foi encerrada.');
    }
    if (dto.status === StatusReclamacao.REEMBOLSADA) {
      return this.reembolsar(r.vendaId, { motivo: dto.resolucao }, autor);
    }
    await this.prisma.reclamacao.update({
      where: { id },
      data: { status: dto.status, resolucao: dto.resolucao.trim(), resolvidaEm: new Date() },
    });
    await this.auditoria.registrar('ALTERAR_STATUS', 'Reclamacao', id, autor, { status: dto.status });
    return { id, status: dto.status };
  }

  /**
   * O que cada parceiro tem a receber. Saldo = vendas liberadas − repasses: um
   * reembolso depois do repasse tira a venda das liberadas e o saldo fica
   * negativo, descontado do próximo — sem cobrança separada.
   */
  async saldosParceiros() {
    const agora = new Date();
    const [liberadas, emCarencia, repasses, parceiros] = await Promise.all([
      this.prisma.venda.groupBy({
        by: ['parceiroId'],
        // o que o meio dividiu no pagamento já está na conta do parceiro
        where: { ...vendaLiberada(agora), parceiroId: { not: null }, divisaoNoPagamento: false },
        _sum: { valorParceiro: true },
        _count: true,
      }),
      this.prisma.venda.groupBy({
        by: ['parceiroId'],
        where: {
          modelo: ModeloVenda.CHECKOUT,
          parceiroId: { not: null },
          divisaoNoPagamento: false,
          status: { in: EM_ANDAMENTO },
          NOT: vendaLiberada(agora),
        },
        _sum: { valorParceiro: true },
        _count: true,
      }),
      this.prisma.repasseParceiro.groupBy({ by: ['parceiroId'], _sum: { valor: true }, _max: { criadoEm: true } }),
      this.prisma.parceiro.findMany({
        select: { id: true, nome: true, modeloVenda: true, carenciaDias: true, ativo: true },
        orderBy: { nome: 'asc' },
      }),
    ]);

    const de = <T extends { parceiroId: string | null }>(lista: T[], id: string) =>
      lista.find((g) => g.parceiroId === id);

    return parceiros
      .map((p) => {
        const liberado = num(de(liberadas, p.id)?._sum.valorParceiro);
        const repassado = num(de(repasses, p.id)?._sum.valor);
        return {
          ...p,
          vendasLiberadas: de(liberadas, p.id)?._count ?? 0,
          liberado,
          vendasEmCarencia: de(emCarencia, p.id)?._count ?? 0,
          emCarencia: num(de(emCarencia, p.id)?._sum.valorParceiro),
          repassado,
          ultimoRepasse: de(repasses, p.id)?._max.criadoEm ?? null,
          saldo: dinheiro(liberado - repassado),
        };
      })
      .filter((p) => p.modeloVenda === ModeloVenda.CHECKOUT || p.liberado || p.emCarencia || p.repassado);
  }

  async registrarRepasse(dto: RegistrarRepasseDto, autor: Autor) {
    const saldo = (await this.saldosParceiros()).find((p) => p.id === dto.parceiroId);
    if (!saldo) throw new BadRequestException('Parceiro não encontrado.');
    if (dto.valor > saldo.saldo) {
      throw new ConflictException(
        `O saldo de ${saldo.nome} é R$ ${saldo.saldo.toFixed(2)}: não dá para repassar R$ ${dto.valor.toFixed(2)}.`,
      );
    }
    const r = await this.prisma.repasseParceiro.create({
      data: { parceiroId: dto.parceiroId, valor: dto.valor, referencia: dto.referencia?.trim() || null },
    });
    await this.auditoria.registrar('CRIAR', 'RepasseParceiro', r.id, autor, {
      parceiro: saldo.nome, valor: dto.valor,
    });
    return { ...r, valor: num(r.valor) };
  }

  async listarRepasses(parceiroId?: string) {
    const lista = await this.prisma.repasseParceiro.findMany({
      where: parceiroId ? { parceiroId } : {},
      orderBy: { criadoEm: 'desc' },
      take: 100,
      include: { parceiro: { select: { nome: true } } },
    });
    return lista.map((r) => ({ ...r, valor: num(r.valor) }));
  }

  // ---------------------------------------------------------------- meio de pagamento

  /**
   * Fim da carência num meio que divide no pagamento: solta a comissão retida
   * na conta do associado. A partir daí ela é dele; a comissão vira paga.
   * Uma falha fica no log e é tentada de novo na próxima rodada.
   */
  async liberarGarantias() {
    if (!this.gateway?.divideNoPagamento) return { liberadas: 0 };
    const vendas = await this.prisma.venda.findMany({
      where: { ...vendaLiberada(), divisaoNoPagamento: true, garantiaLiberadaEm: null, pagamentoRef: { not: null } },
      select: {
        id: true, ref: true, pagamentoRef: true, associadoId: true, parceiroId: true, divisaoNoPagamento: true,
        comissao: { select: { valor: true } },
      },
      take: 100,
    });

    let liberadas = 0;
    for (const v of vendas) {
      try {
        await this.gateway.liberarGarantia({ ref: v.pagamentoRef!, emissor: await this.emissorDe(v) });
      } catch (e) {
        this.logger.error(`Comissão de ${v.ref} não foi liberada no meio: ${(e as Error).message}`);
        continue;
      }
      const agora = new Date();
      await this.prisma.$transaction([
        this.prisma.venda.update({ where: { id: v.id }, data: { garantiaLiberadaEm: agora } }),
        this.prisma.comissao.update({ where: { vendaId: v.id }, data: { status: StatusComissao.PAGA, pagoEm: agora } }),
        this.prisma.notificacao.create({
          data: {
            associadoId: v.associadoId,
            titulo: 'Comissão liberada',
            mensagem: `A comissão de R$ ${num(v.comissao?.valor).toFixed(2)} do pedido ${v.ref} saiu da carência e está disponível na sua conta de pagamento.`,
            tipo: TipoNotificacao.COMISSAO,
            link: '/portal/financeiro',
          },
        }),
      ]);
      liberadas += 1;
    }
    return { liberadas };
  }

  /**
   * Aviso do Asaas. Cada evento vale uma vez (o Asaas entrega "pelo menos uma
   * vez"); o que não é de pedido do checkout fica registrado e é ignorado.
   * Responde sem erro sempre que o aviso foi guardado: um erro faria o Asaas
   * repetir e, depois de 15 falhas, pausar a fila inteira.
   */
  async receberEventoAsaas(corpo: Record<string, unknown>) {
    const id = typeof corpo.id === 'string' ? corpo.id : null;
    const evento = typeof corpo.event === 'string' ? corpo.event : null;
    if (!id || !evento) throw new BadRequestException('Aviso sem id ou event.');
    const pagamento = (corpo.payment ?? null) as { id?: string; status?: string } | null;
    const cobrancaRef = pagamento?.id ?? null;

    try {
      await this.prisma.eventoPagamento.create({
        data: { id, meio: 'asaas', evento, cobrancaRef, payload: corpo as Prisma.InputJsonValue },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { repetido: true };
      throw e;
    }

    let erro: string | null = null;
    try {
      await this.tratarEventoAsaas(evento, cobrancaRef, pagamento?.status);
    } catch (e) {
      erro = (e as Error).message;
      this.logger.error(`Aviso ${evento} (${id}) do Asaas falhou: ${erro}`);
    }
    await this.prisma.eventoPagamento.update({
      where: { id },
      data: { processadoEm: new Date(), erro: erro?.slice(0, 500) ?? null },
    });
    return { recebido: true };
  }

  private async tratarEventoAsaas(evento: string, cobrancaRef: string | null, situacao?: string) {
    if (!cobrancaRef) return;
    const compra = await this.prisma.compra.findUnique({
      where: { pagamentoRef: cobrancaRef },
      select: { id: true, vendas: { select: { id: true, ref: true, status: true } } },
    });
    if (compra) {
      if (evento === 'PAYMENT_RECEIVED' || evento === 'PAYMENT_CONFIRMED') {
        await this.confirmarPagamento(cobrancaRef);
      } else if (evento === 'PAYMENT_REFUNDED' && (!situacao || situacao === 'REFUNDED')) {
        // só a devolução inteira desfaz tudo; a de um pedido só já foi tratada em reembolsar()
        for (const v of compra.vendas) {
          if (EM_ANDAMENTO.includes(v.status)) await this.desfazerEstornado(v.id, v.ref);
        }
      } else if (evento.startsWith('PAYMENT_CHARGEBACK')) {
        this.logger.error(`Compra ${compra.id}: ${evento}. Verifique no painel do Asaas.`);
      }
      return;
    }
    const v = await this.prisma.venda.findUnique({
      where: { pagamentoRef: cobrancaRef },
      select: { id: true, ref: true, status: true },
    });
    if (!v) return; // cobrança que não é de pedido (ex.: mensalidade, no futuro)

    switch (evento) {
      // Pix e boleto chegam como RECEIVED; cartão, como CONFIRMED
      case 'PAYMENT_RECEIVED':
      case 'PAYMENT_CONFIRMED':
        await this.confirmarPagamento(cobrancaRef);
        return;
      case 'PAYMENT_REFUNDED':
        // estorno feito direto no painel do Asaas: a plataforma acompanha
        if (EM_ANDAMENTO.includes(v.status)) await this.desfazerEstornado(v.id, v.ref);
        return;
      case 'PAYMENT_SPLIT_DIVERGENCE_BLOCK':
      case 'PAYMENT_CHARGEBACK_REQUESTED':
      case 'PAYMENT_CHARGEBACK_DISPUTE':
        // pedem gente: 2 dias úteis para corrigir o split; contestação no cartão
        this.logger.error(`Pedido ${v.ref}: ${evento}. Verifique no painel do Asaas.`);
        return;
    }
  }

  /** O meio já devolveu o dinheiro: só desfaz a venda aqui, sem estornar de novo. */
  private async desfazerEstornado(id: string, ref: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.desfazer(tx, id, StatusVenda.REEMBOLSADA);
      await tx.reclamacao.updateMany({
        where: { vendaId: id, status: StatusReclamacao.ABERTA },
        data: { status: StatusReclamacao.REEMBOLSADA, resolucao: 'Estornado pelo meio de pagamento.', resolvidaEm: new Date() },
      });
    });
    this.logger.warn(`${ref} foi estornado fora da plataforma; pedido marcado como reembolsado.`);
  }

  // ---------------------------------------------------------------- apoio

  /**
   * Cancela os pedidos cujo Pix venceu e devolve o estoque reservado. Roda na
   * entrada do checkout e das listas — sem tarefa agendada, como o resto.
   */
  async expirarPendentes() {
    const vencidos = await this.prisma.venda.findMany({
      where: { modelo: ModeloVenda.CHECKOUT, status: StatusVenda.AGUARDANDO_PGTO, expiraEm: { lt: new Date() } },
      select: { id: true, ref: true, pagamentoRef: true, parceiroId: true, divisaoNoPagamento: true },
      take: 100,
    });
    for (const v of vencidos) {
      await this.prisma.$transaction((tx) => this.desfazer(tx, v.id, StatusVenda.CANCELADA));
      // derruba o Pix no meio, para ninguém pagar o que já foi cancelado. Se
      // falhar, um pagamento atrasado ainda é estornado em confirmarPagamento
      if (this.gateway && v.pagamentoRef) {
        await this.emissorDe(v)
          .then((emissor) => this.gateway!.cancelar({ ref: v.pagamentoRef!, emissor }))
          .catch((e) => this.logger.warn(`Cobrança de ${v.ref} não foi cancelada no meio: ${(e as Error).message}`));
      }
    }

    const compras = await this.prisma.compra.findMany({
      where: { pagoEm: null, canceladaEm: null, expiraEm: { lt: new Date() } },
      select: { id: true, pagamentoRef: true },
      take: 100,
    });
    for (const c of compras) {
      if (!(await this.cancelarCompra(c.id)) || !this.gateway || !c.pagamentoRef) continue;
      await this.gateway
        .cancelar({ ref: c.pagamentoRef, emissor: null })
        .catch((e: Error) => this.logger.warn(`Cobrança da compra ${c.id} não foi cancelada no meio: ${e.message}`));
    }
  }

  /** Cancela a compra não paga e devolve estoque e cupom. Falso se já foi paga ou cancelada. */
  private cancelarCompra(id: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.compra.updateMany({
        where: { id, pagoEm: null, canceladaEm: null },
        data: { canceladaEm: new Date(), pagamentoPix: null },
      });
      if (r.count === 0) return false;
      const vendas = await tx.venda.findMany({ where: { compraId: id }, select: { id: true, cupomId: true } });
      for (const v of vendas) await this.desfazer(tx, v.id, StatusVenda.CANCELADA);
      const cupomId = vendas[0]?.cupomId;
      if (cupomId) await tx.cupom.update({ where: { id: cupomId }, data: { usos: { decrement: 1 } } });
      return true;
    }, { timeout: 20_000 });
  }

  private situacaoDaCompra(c: { pagoEm: Date | null; canceladaEm: Date | null }) {
    return c.pagoEm ? 'PAGA' : c.canceladaEm ? 'CANCELADA' : 'AGUARDANDO_PGTO';
  }

  /**
   * Leva a venda a cancelada ou reembolsada e desfaz os efeitos: comissão,
   * estoque reservado (se o produto não saiu), uso do cupom e contagem de vendas.
   */
  private async desfazer(tx: Prisma.TransactionClient, id: string, destino: StatusVenda) {
    const v = await tx.venda.findUniqueOrThrow({ where: { id }, include: { produto: true } });
    const permitidos = destino === StatusVenda.CANCELADA ? [StatusVenda.AGUARDANDO_PGTO] : EM_ANDAMENTO;
    const r = await tx.venda.updateMany({
      where: { id, status: { in: permitidos } },
      data: {
        status: destino,
        pagamentoPix: null,
        ...(destino === StatusVenda.REEMBOLSADA ? { reembolsadaEm: new Date() } : {}),
      },
    });
    if (r.count === 0) return; // outra operação já desfez

    await tx.comissao.updateMany({ where: { vendaId: id }, data: { status: StatusComissao.CANCELADA } });

    const saiu = v.status === StatusVenda.ENVIADA || v.status === StatusVenda.ENTREGUE;
    // só o estoque da associação foi reservado aqui; o do parceiro é dele
    if (!saiu && !v.parceiroId && v.produto.estoque !== -1) {
      await tx.produto.update({
        where: { id: v.produtoId },
        data: {
          estoque: { increment: v.quantidade },
          ...(v.produto.status === StatusProduto.ESGOTADO ? { status: StatusProduto.ATIVO } : {}),
        },
      });
    }
    // no carrinho o cupom é um uso só, devolvido em cancelarCompra
    if (v.status === StatusVenda.AGUARDANDO_PGTO && v.cupomId && !v.compraId) {
      await tx.cupom.update({ where: { id: v.cupomId }, data: { usos: { decrement: 1 } } });
    }
    if (v.status !== StatusVenda.AGUARDANDO_PGTO) {
      await tx.produto.update({ where: { id: v.produtoId }, data: { totalVendas: { decrement: v.quantidade } } });
    }
  }

  /**
   * Divide o total. A comissão e a taxa saem do total pago (com o desconto do
   * cupom); o parceiro fica com o resto. Produto da associação: tudo o que não
   * é comissão fica com ela.
   */
  private dividir(total: number, c: { comissaoPct: number; taxaPct: number; temParceiro: boolean }) {
    const comissao = dinheiro((total * c.comissaoPct) / 100);
    if (!c.temParceiro) {
      return { comissaoPct: c.comissaoPct, comissao, associacao: dinheiro(total - comissao), parceiro: null };
    }
    if (c.comissaoPct + c.taxaPct >= 100) {
      // configuração impossível: o parceiro receberia zero ou negativo
      throw new ConflictException('Este produto está com comissão e taxa acima do preço. Avise a associação.');
    }
    const associacao = dinheiro((total * c.taxaPct) / 100);
    return { comissaoPct: c.comissaoPct, comissao, associacao, parceiro: dinheiro(total - comissao - associacao) };
  }

  private motivoParaNaoReclamar(
    v: { status: StatusVenda; entregueEm: Date | null; liberaEm: Date | null; reclamacoes: { status: StatusReclamacao }[] },
    motivo: MotivoReclamacao,
  ): string | null {
    const agora = new Date();
    if (!EM_ANDAMENTO.includes(v.status)) return 'Só dá para reclamar de um pedido pago.';
    if (v.reclamacoes.some((r) => r.status === StatusReclamacao.ABERTA)) {
      return 'Já existe uma reclamação aberta para este pedido.';
    }
    if (v.liberaEm && v.liberaEm <= agora) {
      return 'O prazo para reclamar pelo site acabou. Fale com a associação.';
    }
    if (
      motivo === MotivoReclamacao.ARREPENDIMENTO &&
      v.entregueEm &&
      v.entregueEm.getTime() + DIAS_ARREPENDIMENTO * DIA < agora.getTime()
    ) {
      return `O prazo de arrependimento é de ${DIAS_ARREPENDIMENTO} dias depois da entrega.`;
    }
    return null;
  }

  private recusarSeForDoParceiro(v: { ref: string; parceiroId: string | null }) {
    if (v.parceiroId) {
      throw new ConflictException(
        `O pedido ${v.ref} é de parceiro: envio e entrega vêm do sistema dele. Use "Atualizar" para consultar.`,
      );
    }
  }

  private async pedido(id: string) {
    const v = await this.prisma.venda.findUnique({
      where: { id },
      include: {
        parceiro: { select: { carenciaDias: true } },
        comissao: { select: { valor: true } },
        compra: { select: { pagamentoRef: true } },
      },
    });
    if (!v || v.modelo !== ModeloVenda.CHECKOUT) throw new NotFoundException('Pedido não encontrado.');
    return v;
  }

  /** A conta no meio de pagamento, com a chave decifrada só na hora do uso. */
  private abrir(conta: { chaveCifrada: string } | null): Conta {
    return conta ? { chave: decifrar(conta.chaveCifrada, this.chaveCifra) } : null;
  }

  /** Quem emitiu a cobrança da venda: o fornecedor, quando o meio divide; senão, a associação. */
  private async emissorDe(v: { parceiroId: string | null; divisaoNoPagamento: boolean }): Promise<Conta> {
    if (!v.divisaoNoPagamento || !v.parceiroId) return null;
    const conta = await this.prisma.contaPagamento.findUnique({ where: { parceiroId: v.parceiroId } });
    if (!conta) throw new ConflictException('A conta de pagamento do parceiro não existe mais.');
    return this.abrir(conta);
  }

  private cobrador(): GatewayPagamento {
    if (!this.gateway) {
      throw new ServiceUnavailableException('O pagamento pela plataforma ainda não está configurado.');
    }
    return this.gateway;
  }

  private rotulo(s: StatusVenda): string {
    return s.toLowerCase().replace('_pgto', ' pagamento').replace('_', ' ');
  }
}

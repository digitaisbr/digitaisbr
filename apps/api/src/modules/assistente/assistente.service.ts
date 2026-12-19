import Anthropic from '@anthropic-ai/sdk';
import {
  ForbiddenException, HttpException, Injectable, Logger, NotFoundException, OnModuleInit, ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, Role } from '@prisma/client';
import type { UsuarioAutenticado } from '../../common/decorators/current-user.decorator';
import { paginate } from '../../common/dto/paginated-result';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ComissoesService } from '../comissoes/comissoes.service';
import { PedidosService } from '../pedidos/pedidos.service';
import { SuporteService } from '../suporte/suporte.service';
import { carregarBase, entradasPara, type Entrada, type Publico } from './base-conhecimento';
import type { AvaliarDto, ConversarDto, FiltrarConversasDto } from './dto/assistente.dto';
import { ErroDeFerramenta, Ferramentas, ferramentasPara, type Escopo } from './ferramentas';
import { instrucoes } from './instrucoes';
import { mascarar } from './mascarar';

/** O que o navegador recebe, um evento por linha do stream. */
export type Evento =
  | { tipo: 'inicio'; conversaId: string }
  | { tipo: 'texto'; texto: string }
  | { tipo: 'fonte'; codigo: string; titulo: string }
  | { tipo: 'consulta'; nome: string; texto: string }
  | { tipo: 'ticket'; numero: string }
  | { tipo: 'fim'; conversaId: string; indice: number; fontes: string[] }
  | { tipo: 'erro'; mensagem: string };

/** Um turno guardado no registro de avaliação, já mascarado. */
interface Turno {
  papel: 'usuario' | 'assistente';
  texto: string;
  fontes?: string[];
  consultas?: string[];
  avaliacao?: 1 | -1;
  /** O Claude não respondeu (fora do ar, limite, erro). */
  erro?: boolean;
}

/** Rodadas de ferramenta por pergunta: o bastante para cruzar duas consultas, nunca um laço sem fim. */
const MAX_RODADAS = 5;
const MAX_TOKENS = 4096;

const INDISPONIVEL = 'O assistente está indisponível agora. Tente de novo em instantes ou fale com uma pessoa.';

/**
 * O assistente da plataforma (docs/chatbot/proposta-assistente.md). Responde
 * com base na base de conhecimento, filtrada por público aqui no servidor, e
 * consulta o caso de quem pergunta pelas ferramentas de leitura. Desligado
 * quando ANTHROPIC_API_KEY está vazia, como o checkout sem PAGAMENTO_GATEWAY.
 */
@Injectable()
export class AssistenteService implements OnModuleInit {
  private readonly logger = new Logger(AssistenteService.name);
  private cliente: Anthropic | null = null;
  private base: Entrada[] = [];
  /** Os documentos de cada público, montados uma vez: iguais byte a byte, para o cache. */
  private readonly documentos = new Map<Publico, Anthropic.DocumentBlockParam[]>();
  private readonly ferramentas: Ferramentas;
  private readonly modelo: string;
  private readonly esforco: 'low' | 'medium' | 'high';

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly suporte: SuporteService,
    pedidos: PedidosService,
    comissoes: ComissoesService,
  ) {
    this.ferramentas = new Ferramentas(prisma, pedidos, comissoes);
    this.modelo = config.get<string>('ASSISTENTE_MODELO') || 'claude-opus-5-5';
    const esforco = config.get<string>('ASSISTENTE_ESFORCO');
    this.esforco = esforco === 'medium' || esforco === 'high' ? esforco : 'low';
  }

  onModuleInit() {
    const chave = this.config.get<string>('ANTHROPIC_API_KEY');
    if (!chave) {
      this.logger.log('Assistente desligado: ANTHROPIC_API_KEY vazia.');
      return;
    }
    try {
      this.base = carregarBase(this.config.get<string>('ASSISTENTE_BASE') || undefined);
    } catch (e) {
      this.logger.error(`Assistente desligado: ${(e as Error).message}`);
      return;
    }
    this.cliente = new Anthropic({ apiKey: chave });
    this.logger.log(`Assistente ligado: ${this.base.length} entradas, modelo ${this.modelo}, esforço ${this.esforco}.`);
  }

  get ligado(): boolean {
    return this.cliente !== null;
  }

  exigirLigado() {
    if (!this.cliente) throw new ServiceUnavailableException('O assistente não está ligado neste ambiente.');
  }

  // ---------------------------------------------------------------- escopo

  /** Associado ou admin, pelo JWT. O modo técnico é só do admin. */
  escopoDoUsuario(u: UsuarioAutenticado, tecnico?: boolean): Escopo {
    if (u.role === Role.ADMIN) return { publico: tecnico ? 'tecnico' : 'admin', usuarioId: u.id };
    if (tecnico) throw new ForbiddenException('O modo técnico é exclusivo da administração.');
    if (!u.associadoId) throw new ForbiddenException('Nenhum associado vinculado a esta conta.');
    return { publico: 'associado', usuarioId: u.id, associadoId: u.associadoId };
  }

  /** O comprador, pelo código de acesso do link do pedido. */
  async escopoDoPedido(acesso: string): Promise<Escopo> {
    const venda = await this.prisma.venda.findUnique({ where: { acesso }, select: { id: true } });
    if (!venda) throw new NotFoundException('Pedido não encontrado.');
    return { publico: 'comprador', acesso, vendaId: venda.id };
  }

  // ---------------------------------------------------------------- conversa

  async conversar(escopo: Escopo, dto: ConversarDto, emitir: (e: Evento) => void, sinal: AbortSignal): Promise<void> {
    const cliente = this.cliente;
    if (!cliente) throw new ServiceUnavailableException('O assistente não está ligado neste ambiente.');

    const conversa = dto.conversaId
      ? await this.conversaDe(escopo, dto.conversaId)
      : await this.prisma.conversaAssistente.create({
          data: { publico: escopo.publico, ...dono(escopo) },
        });
    emitir({ tipo: 'inicio', conversaId: conversa.id });

    const mensagens = this.montarMensagens(escopo.publico, dto);
    const fontes = new Map<string, string>();
    const consultas: string[] = [];
    const uso = { entrada: 0, cache: 0, saida: 0 };
    let resposta = '';
    let falhou = false;

    const abrirTicket = (assunto: string, resumo: string) =>
      this.abrirTicket(escopo, conversa.id, assunto, resumo, dto.mensagem).then((t) => {
        emitir({ tipo: 'ticket', numero: t.numero });
        return t;
      });

    try {
      for (let rodada = 0; rodada < MAX_RODADAS; rodada++) {
        const inicioDaRodada = resposta.length;
        const stream = cliente.messages.stream(
          {
            model: this.modelo,
            max_tokens: MAX_TOKENS,
            system: instrucoes(escopo.publico),
            tools: ferramentasPara(escopo.publico),
            output_config: { effort: this.esforco },
            messages: mensagens,
          },
          { signal: sinal },
        );

        for await (const ev of stream) {
          if (ev.type !== 'content_block_delta') continue;
          if (ev.delta.type === 'text_delta') {
            resposta += ev.delta.text;
            emitir({ tipo: 'texto', texto: ev.delta.text });
          } else if (ev.delta.type === 'citations_delta') {
            const titulo = 'document_title' in ev.delta.citation ? ev.delta.citation.document_title : null;
            const codigo = titulo?.split(' · ')[0];
            if (codigo && titulo && !fontes.has(codigo)) {
              fontes.set(codigo, titulo);
              emitir({ tipo: 'fonte', codigo, titulo });
            }
          }
        }

        const msg = await stream.finalMessage();
        uso.entrada += msg.usage.input_tokens + (msg.usage.cache_creation_input_tokens ?? 0);
        uso.cache += msg.usage.cache_read_input_tokens ?? 0;
        uso.saida += msg.usage.output_tokens;

        if (msg.stop_reason === 'refusal') {
          const aviso = 'Não posso ajudar com esse pedido. Se precisar, posso abrir um chamado para a equipe.';
          resposta += aviso;
          emitir({ tipo: 'texto', texto: aviso });
          break;
        }
        const usos = msg.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
        // max_tokens no meio de uma chamada: a entrada pode estar cortada, então não executa
        if (msg.stop_reason !== 'tool_use' || usos.length === 0) break;

        mensagens.push({ role: 'assistant', content: msg.content });
        // o "vou consultar…" que vem antes da consulta sai da resposta: o
        // widget já mostra o que está sendo consultado
        resposta = resposta.slice(0, inicioDaRodada);
        const resultados: Anthropic.ToolResultBlockParam[] = [];
        for (const u of usos) {
          emitir({ tipo: 'consulta', nome: u.name, texto: resposta });
          consultas.push(u.name);
          resultados.push(await this.executar(u, escopo, abrirTicket));
        }
        mensagens.push({ role: 'user', content: resultados });
      }
    } catch (e) {
      if (sinal.aborted) return; // a pessoa fechou o chat: nada a avisar
      this.logger.error(`Falha na conversa ${conversa.id}: ${(e as Error).message}`);
      emitir({ tipo: 'erro', mensagem: INDISPONIVEL });
      falhou = true;
    }

    // a pergunta que ficou sem resposta também fica no registro, para a revisão
    const indice = await this.registrar(conversa.id, dto.mensagem, {
      papel: 'assistente',
      texto: resposta,
      fontes: [...fontes.keys()],
      consultas,
      ...(falhou ? { erro: true } : {}),
    }, uso);
    if (resposta) emitir({ tipo: 'fim', conversaId: conversa.id, indice, fontes: [...fontes.keys()] });
  }

  /**
   * Histórico + pergunta. Os documentos da base vão no início do primeiro
   * turno, com o cache no último: o prefixo é o mesmo em todas as conversas
   * do público, e cada pergunta nova paga só o que vem depois dele.
   */
  private montarMensagens(publico: Publico, dto: ConversarDto): Anthropic.MessageParam[] {
    const turnos: Anthropic.MessageParam[] = (dto.historico ?? [])
      .filter((t) => t.texto.trim())
      .map((t) => ({ role: t.papel === 'usuario' ? 'user' : 'assistant', content: t.texto }));
    // a conversa começa sempre pela pessoa; um histórico adulterado não muda isso
    while (turnos[0]?.role === 'assistant') turnos.shift();
    turnos.push({ role: 'user', content: dto.mensagem });

    const primeiro = turnos[0];
    turnos[0] = {
      role: 'user',
      content: [...this.documentosDe(publico), { type: 'text', text: primeiro.content as string }],
    };
    return turnos;
  }

  private documentosDe(publico: Publico): Anthropic.DocumentBlockParam[] {
    let docs = this.documentos.get(publico);
    if (!docs) {
      const entradas = entradasPara(this.base, publico);
      docs = entradas.map((e, i) => ({
        type: 'document',
        source: { type: 'text', media_type: 'text/plain', data: e.texto },
        title: `${e.codigo} · ${e.titulo}`,
        context: `Base de conhecimento da DigitaisBR, seção "${e.secao}".`,
        citations: { enabled: true },
        ...(i === entradas.length - 1 ? { cache_control: { type: 'ephemeral' as const } } : {}),
      }));
      this.documentos.set(publico, docs);
    }
    return docs;
  }

  private async executar(
    uso: Anthropic.ToolUseBlock,
    escopo: Escopo,
    abrirTicket: (assunto: string, resumo: string) => Promise<{ numero: string }>,
  ): Promise<Anthropic.ToolResultBlockParam> {
    try {
      const resultado = await this.ferramentas.executar(uso.name, uso.input, escopo, abrirTicket);
      return { type: 'tool_result', tool_use_id: uso.id, content: JSON.stringify(resultado) };
    } catch (e) {
      // o erro volta para o Claude explicar; detalhe interno fica só no log
      const conhecido = e instanceof ErroDeFerramenta || e instanceof HttpException;
      if (!conhecido) this.logger.error(`Ferramenta ${uso.name}: ${(e as Error).message}`);
      return {
        type: 'tool_result',
        tool_use_id: uso.id,
        is_error: true,
        content: conhecido ? (e as Error).message : 'A consulta falhou. Ofereça abrir um chamado.',
      };
    }
  }

  /** Guarda a pergunta e a resposta, mascaradas. Devolve a posição da resposta, para a avaliação. */
  private async registrar(
    id: string,
    pergunta: string,
    resposta: Turno,
    uso: { entrada: number; cache: number; saida: number },
  ): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      // trava a linha: duas perguntas seguidas na mesma conversa não se sobrescrevem
      await tx.$queryRaw`SELECT id FROM conversas_assistente WHERE id = ${id} FOR UPDATE`;
      const c = await tx.conversaAssistente.findUniqueOrThrow({ where: { id }, select: { mensagens: true } });
      const turnos = (c.mensagens as unknown as Turno[]) ?? [];
      turnos.push({ papel: 'usuario', texto: mascarar(pergunta) }, { ...resposta, texto: mascarar(resposta.texto) });
      await tx.conversaAssistente.update({
        where: { id },
        data: {
          mensagens: turnos as unknown as Prisma.InputJsonValue,
          tokensEntrada: { increment: uso.entrada },
          tokensCache: { increment: uso.cache },
          tokensSaida: { increment: uso.saida },
        },
      });
      return turnos.length - 1;
    });
  }

  // ---------------------------------------------------------------- avaliação e chamado

  async avaliar(escopo: Escopo, id: string, dto: AvaliarDto) {
    await this.conversaDe(escopo, id);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM conversas_assistente WHERE id = ${id} FOR UPDATE`;
      const c = await tx.conversaAssistente.findUniqueOrThrow({ where: { id }, select: { mensagens: true } });
      const turnos = c.mensagens as unknown as Turno[];
      const turno = turnos[dto.indice];
      if (!turno || turno.papel !== 'assistente') throw new NotFoundException('Resposta não encontrada.');
      turno.avaliacao = dto.nota;
      await tx.conversaAssistente.update({ where: { id }, data: { mensagens: turnos as unknown as Prisma.InputJsonValue } });
      return { ok: true };
    });
  }

  /** O botão "falar com uma pessoa": abre o chamado sem passar pelo Claude. */
  async pedirPessoa(escopo: Escopo, id: string, observacao?: string) {
    await this.conversaDe(escopo, id);
    return this.abrirTicket(
      escopo,
      id,
      'Pediu atendimento humano no assistente',
      observacao?.trim() || 'A pessoa clicou em "Falar com uma pessoa".',
    );
  }

  /**
   * Um chamado por conversa: pedir de novo devolve o mesmo. Vai com a conversa
   * mascarada, para quem atende não precisar perguntar tudo outra vez.
   */
  private async abrirTicket(
    escopo: Escopo,
    conversaId: string,
    assunto: string,
    resumo: string,
    perguntaAtual?: string,
  ): Promise<{ numero: string }> {
    const conversa = await this.prisma.conversaAssistente.findUniqueOrThrow({ where: { id: conversaId } });
    if (conversa.ticketId) {
      const existente = await this.prisma.ticket.findUnique({ where: { id: conversa.ticketId }, select: { numero: true } });
      if (existente) return existente;
    }

    const linhas = [`Aberto pelo assistente da plataforma, a pedido de quem conversava.`, '', `Resumo: ${resumo}`];
    if (escopo.publico === 'comprador') {
      const v = await this.prisma.venda.findUniqueOrThrow({
        where: { id: escopo.vendaId },
        select: { ref: true, clienteNome: true, clienteEmail: true, clienteTelefone: true },
      });
      // o comprador não tem conta: o chamado precisa dizer como responder a ele
      linhas.push(
        '',
        `Comprador do pedido ${v.ref}: ${v.clienteNome}`,
        `Contato: ${[v.clienteEmail, v.clienteTelefone].filter(Boolean).join(' · ') || 'não informado'}`,
      );
      assunto = `${v.ref} · ${assunto}`;
    }
    const turnos = [...((conversa.mensagens as unknown as Turno[]) ?? [])];
    if (perguntaAtual) turnos.push({ papel: 'usuario', texto: mascarar(perguntaAtual) });
    if (turnos.length) {
      linhas.push('', '— Conversa (dados pessoais mascarados) —');
      for (const t of turnos.slice(-12)) linhas.push(`${t.papel === 'usuario' ? 'Pessoa' : 'Assistente'}: ${t.texto}`);
    }

    const ticket = await this.suporte.abrirPeloAssistente({
      associadoId: escopo.publico === 'associado' ? escopo.associadoId : null,
      autorId: escopo.publico === 'comprador' ? null : escopo.usuarioId,
      assunto,
      mensagem: linhas.join('\n').slice(0, 10_000),
    });
    await this.prisma.conversaAssistente.update({ where: { id: conversaId }, data: { ticketId: ticket.id } });
    this.logger.log(`Chamado ${ticket.numero} aberto pelo assistente (${escopo.publico}).`);
    return { numero: ticket.numero };
  }

  /** A conversa, se for de quem pergunta. A de outra pessoa responde como inexistente. */
  private async conversaDe(escopo: Escopo, id: string) {
    const c = await this.prisma.conversaAssistente.findUnique({ where: { id } });
    const d = dono(escopo);
    // o admin pode ligar e desligar o modo técnico no meio da mesma conversa
    const equipe = (p?: string) => p === 'admin' || p === 'tecnico';
    const mesmoPublico = c?.publico === escopo.publico || (equipe(c?.publico) && equipe(escopo.publico));
    if (!c || !mesmoPublico || c.usuarioId !== (d.usuarioId ?? null) || c.vendaId !== (d.vendaId ?? null)) {
      throw new NotFoundException('Conversa não encontrada.');
    }
    return c;
  }

  // ---------------------------------------------------------------- administração

  async listarConversas(f: FiltrarConversasDto) {
    const where: Prisma.ConversaAssistenteWhereInput = {
      ...(f.publico ? { publico: f.publico } : {}),
      ...(f.comTicket ? { ticketId: { not: null } } : {}),
      ...(f.negativas ? { mensagens: { array_contains: [{ avaliacao: -1 }] } } : {}),
    };
    const [total, conversas, soma] = await this.prisma.$transaction([
      this.prisma.conversaAssistente.count({ where }),
      this.prisma.conversaAssistente.findMany({ where, orderBy: { criadoEm: 'desc' }, skip: f.skip, take: f.limit }),
      this.prisma.conversaAssistente.aggregate({
        where,
        _sum: { tokensEntrada: true, tokensCache: true, tokensSaida: true },
      }),
    ]);
    const data = conversas.map((c) => {
      const turnos = (c.mensagens as unknown as Turno[]) ?? [];
      const respostas = turnos.filter((t) => t.papel === 'assistente');
      return {
        ...c,
        perguntas: turnos.length - respostas.length,
        positivas: respostas.filter((t) => t.avaliacao === 1).length,
        negativas: respostas.filter((t) => t.avaliacao === -1).length,
        semFonte: respostas.filter((t) => !t.fontes?.length).length,
        erros: respostas.filter((t) => t.erro).length,
      };
    });
    return {
      ...paginate(data, total, f.page, f.limit),
      uso: {
        tokensEntrada: soma._sum.tokensEntrada ?? 0,
        tokensCache: soma._sum.tokensCache ?? 0,
        tokensSaida: soma._sum.tokensSaida ?? 0,
      },
      ligado: this.ligado,
      modelo: this.modelo,
    };
  }
}

function dono(escopo: Escopo): { usuarioId?: string; vendaId?: string } {
  return escopo.publico === 'comprador' ? { vendaId: escopo.vendaId } : { usuarioId: escopo.usuarioId };
}

import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import type { Response } from 'express';
import { CurrentUser, type UsuarioAutenticado } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AssistenteService, type Evento } from './assistente.service';
import { AvaliarDto, ConversarDto, FiltrarConversasDto, PedirPessoaDto } from './dto/assistente.dto';

/** Cada pergunta custa uma chamada ao Claude: o limite protege o orçamento de um robô. */
const LIMITE_PERGUNTAS = { default: { limit: 20, ttl: 60_000 } };
const LIMITE_CHAMADOS = { default: { limit: 3, ttl: 60_000 } };

@ApiTags('Assistente')
@Controller('assistente')
export class AssistenteController {
  constructor(private readonly assistente: AssistenteService) {}

  @Public()
  @Get('status')
  @ApiOperation({ summary: 'Se o assistente está ligado neste ambiente (o widget só aparece se estiver)' })
  status() {
    return { ligado: this.assistente.ligado };
  }

  // ---------------------------------------------------------------- associado e admin

  @ApiBearerAuth()
  @Throttle(LIMITE_PERGUNTAS)
  @Post('conversa')
  @ApiOperation({
    summary: 'Pergunta ao assistente, com a resposta em streaming (text/event-stream)',
    description: 'Eventos: inicio, texto, fonte, consulta, ticket, fim, erro. Um JSON por evento, na linha "data:".',
  })
  async conversar(
    @Body() dto: ConversarDto,
    @CurrentUser() usuario: UsuarioAutenticado,
    @Res() res: Response,
  ) {
    this.assistente.exigirLigado();
    const escopo = this.assistente.escopoDoUsuario(usuario, dto.tecnico);
    await transmitir(res, (emitir, sinal) => this.assistente.conversar(escopo, dto, emitir, sinal));
  }

  @ApiBearerAuth()
  @Post('conversas/:id/avaliacao')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Avalia uma resposta com 👍 (1) ou 👎 (-1)' })
  avaliar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AvaliarDto,
    @CurrentUser() usuario: UsuarioAutenticado,
  ) {
    return this.assistente.avaliar(this.assistente.escopoDoUsuario(usuario), id, dto);
  }

  @ApiBearerAuth()
  @Throttle(LIMITE_CHAMADOS)
  @Post('conversas/:id/ticket')
  @ApiOperation({ summary: '"Falar com uma pessoa": abre um chamado com a conversa' })
  pedirPessoa(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PedirPessoaDto,
    @CurrentUser() usuario: UsuarioAutenticado,
  ) {
    return this.assistente.pedirPessoa(this.assistente.escopoDoUsuario(usuario), id, dto.observacao);
  }

  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @Get('conversas')
  @ApiOperation({ summary: 'Conversas registradas (mascaradas), com avaliações e consumo de tokens' })
  listar(@Query() f: FiltrarConversasDto) {
    return this.assistente.listarConversas(f);
  }

  // ---------------------------------------------------------------- comprador, sem login

  @Public()
  @Throttle(LIMITE_PERGUNTAS)
  @Post('pedido/:acesso/conversa')
  @ApiOperation({ summary: 'Pergunta do comprador, pela página do pedido (streaming)' })
  async conversarComprador(
    @Param('acesso') acesso: string,
    @Body() dto: ConversarDto,
    @Res() res: Response,
  ) {
    this.assistente.exigirLigado();
    // o modo técnico não existe para o comprador, nem pedido no corpo
    const escopo = await this.assistente.escopoDoPedido(acesso);
    await transmitir(res, (emitir, sinal) =>
      this.assistente.conversar(escopo, { ...dto, tecnico: undefined }, emitir, sinal),
    );
  }

  @Public()
  @Post('pedido/:acesso/conversas/:id/avaliacao')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Avaliação de uma resposta, pelo comprador' })
  async avaliarComprador(
    @Param('acesso') acesso: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AvaliarDto,
  ) {
    return this.assistente.avaliar(await this.assistente.escopoDoPedido(acesso), id, dto);
  }

  @Public()
  @Throttle(LIMITE_CHAMADOS)
  @Post('pedido/:acesso/conversas/:id/ticket')
  @ApiOperation({ summary: '"Falar com uma pessoa", pelo comprador' })
  async pedirPessoaComprador(
    @Param('acesso') acesso: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PedirPessoaDto,
  ) {
    return this.assistente.pedirPessoa(await this.assistente.escopoDoPedido(acesso), id, dto.observacao);
  }
}

/**
 * Server-Sent Events sobre o POST. Erro antes do primeiro byte vira resposta
 * HTTP comum (pelo filtro global); depois dele, vira um evento "erro". Se a
 * pessoa fecha o chat, a chamada ao Claude é cancelada.
 */
async function transmitir(
  res: Response,
  conversa: (emitir: (e: Evento) => void, sinal: AbortSignal) => Promise<void>,
) {
  const cancelar = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) cancelar.abort();
  });
  let aberto = false;
  const emitir = (e: Evento) => {
    if (!aberto) {
      res.status(200).set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.flushHeaders();
      aberto = true;
    }
    if (!res.writableEnded) res.write(`data: ${JSON.stringify(e)}\n\n`);
  };
  try {
    await conversa(emitir, cancelar.signal);
  } catch (e) {
    if (!aberto) throw e;
    emitir({ tipo: 'erro', mensagem: (e as Error).message });
  }
  if (!res.writableEnded) res.end();
}

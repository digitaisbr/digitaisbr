import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Throttle } from '@nestjs/throttler';
import type { Autor } from '../../common/auditoria/auditoria.service';
import { QuemFez } from '../../common/decorators/autor.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import {
  CriarPedidoDto, FiltrarPedidosDto, FiltrarReclamacoesDto, InformarEnvioDto, ReclamarDto, ReembolsarDto,
  RegistrarRepasseDto, ResolverReclamacaoDto,
} from './dto/pedido.dto';
import { PedidosService } from './pedidos.service';

@ApiTags('Pedidos (checkout)')
@Controller('pedidos')
export class PedidosController {
  constructor(private readonly pedidos: PedidosService) {}

  // ---------------------------------------------------------------- comprador, sem login

  @Public()
  // cada pedido reserva estoque por 30 minutos: sem limite, um robô esvazia a loja
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post()
  @ApiOperation({ summary: 'Checkout: cria o pedido, reserva o estoque e abre a cobrança Pix' })
  criar(@Body() dto: CriarPedidoDto) {
    return this.pedidos.criar(dto);
  }

  @Public()
  @Get('acompanhar/:acesso')
  @ApiOperation({ summary: 'Situação do pedido, pelo link do comprador' })
  acompanhar(@Param('acesso') acesso: string) {
    return this.pedidos.acompanhar(acesso);
  }

  @Public()
  @Post('acompanhar/:acesso/simular-pagamento')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Só nos testes (meio simulado ou sandbox do Asaas): dá o Pix do pedido por pago' })
  simularPagamento(@Param('acesso') acesso: string) {
    return this.pedidos.simularPagamento(acesso);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('acompanhar/:acesso/reclamacoes')
  @ApiOperation({ summary: 'O comprador relata um problema ou desiste da compra' })
  reclamar(@Param('acesso') acesso: string, @Body() dto: ReclamarDto) {
    return this.pedidos.reclamar(acesso, dto);
  }

  // ---------------------------------------------------------------- administração

  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @Get()
  @ApiOperation({ summary: 'Pedidos do checkout' })
  listar(@Query() f: FiltrarPedidosDto) {
    return this.pedidos.listar(f);
  }

  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @Get('reclamacoes')
  @ApiOperation({ summary: 'Reclamações de compradores, as de prazo mais curto primeiro' })
  reclamacoes(@Query() f: FiltrarReclamacoesDto) {
    return this.pedidos.listarReclamacoes(f);
  }

  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @Patch('reclamacoes/:id')
  @ApiOperation({ summary: 'Encerra a reclamação: resolvida, recusada ou reembolsada' })
  resolverReclamacao(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolverReclamacaoDto,
    @QuemFez() autor: Autor,
  ) {
    return this.pedidos.resolverReclamacao(id, dto, autor);
  }

  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @Get('repasses/saldos')
  @ApiOperation({ summary: 'Quanto cada parceiro tem a receber' })
  saldos() {
    return this.pedidos.saldosParceiros();
  }

  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @Get('repasses')
  @ApiOperation({ summary: 'Repasses feitos aos parceiros' })
  repasses(@Query('parceiroId') parceiroId?: string) {
    return this.pedidos.listarRepasses(parceiroId);
  }

  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @Post('repasses')
  @ApiOperation({ summary: 'Registra um repasse feito a um parceiro' })
  registrarRepasse(@Body() dto: RegistrarRepasseDto, @QuemFez() autor: Autor) {
    return this.pedidos.registrarRepasse(dto, autor);
  }

  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @Post('sincronizar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Consulta nos parceiros os pedidos pagos e ainda não entregues e solta as comissões com carência vencida',
  })
  rodada() {
    return this.pedidos.rodada();
  }

  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @Post(':id/sincronizar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Consulta o pedido na API do parceiro (e reenvia, se ele não recebeu)' })
  sincronizar(@Param('id', ParseUUIDPipe) id: string) {
    return this.pedidos.sincronizar(id);
  }

  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @Patch(':id/envio')
  @ApiOperation({ summary: 'Só produto da associação: informa o envio e o código de rastreio' })
  informarEnvio(@Param('id', ParseUUIDPipe) id: string, @Body() dto: InformarEnvioDto, @QuemFez() autor: Autor) {
    return this.pedidos.informarEnvio(id, dto, autor);
  }

  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @Patch(':id/entrega')
  @ApiOperation({ summary: 'Só produto da associação: confirma a entrega e começa a carência' })
  confirmarEntrega(@Param('id', ParseUUIDPipe) id: string, @QuemFez() autor: Autor) {
    return this.pedidos.confirmarEntrega(id, autor);
  }

  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @Post(':id/reembolso')
  @ApiOperation({ summary: 'Devolve o dinheiro ao comprador e cancela a divisão' })
  reembolsar(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReembolsarDto, @QuemFez() autor: Autor) {
    return this.pedidos.reembolsar(id, dto, autor);
  }
}

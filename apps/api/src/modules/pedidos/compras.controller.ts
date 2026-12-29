import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, type UsuarioAutenticado } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { FinalizarCompraDto } from './dto/compra.dto';
import { PedidosService } from './pedidos.service';

@ApiTags('Compras (carrinho)')
@Controller('compras')
export class ComprasController {
  constructor(private readonly pedidos: PedidosService) {}

  // associado e administrador também compram, com a conta que já têm
  @Roles(Role.CLIENTE, Role.ASSOCIADO, Role.ADMIN)
  @ApiBearerAuth()
  // cada compra reserva estoque por 30 minutos: sem limite, um robô esvazia a loja
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post()
  @ApiOperation({ summary: 'Finaliza o carrinho: cria os pedidos, reserva o estoque e abre um Pix só' })
  finalizar(@Body() dto: FinalizarCompraDto, @CurrentUser() usuario: UsuarioAutenticado) {
    return this.pedidos.finalizarCompra(dto, usuario);
  }

  @Roles(Role.CLIENTE, Role.ASSOCIADO, Role.ADMIN)
  @ApiBearerAuth()
  @Get()
  @ApiOperation({ summary: 'As compras de quem está logado' })
  minhas(@CurrentUser('id') usuarioId: string) {
    return this.pedidos.minhasCompras(usuarioId);
  }

  @Public()
  @Get(':acesso')
  @ApiOperation({ summary: 'A compra e o Pix, pelo link secreto' })
  ver(@Param('acesso') acesso: string) {
    return this.pedidos.verCompra(acesso);
  }

  @Public()
  @Post(':acesso/simular-pagamento')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Só nos testes (meio simulado ou sandbox do Asaas): dá o Pix da compra por pago' })
  simular(@Param('acesso') acesso: string) {
    return this.pedidos.simularPagamentoDaCompra(acesso);
  }
}

import { Module } from '@nestjs/common';
import { PedidosModule } from '../pedidos/pedidos.module';
import { LojasController } from './lojas.controller';
import { LojasService } from './lojas.service';

@Module({
  // o meio de pagamento decide se a vitrine vende pelo checkout
  imports: [PedidosModule],
  controllers: [LojasController],
  providers: [LojasService],
  exports: [LojasService],
})
export class LojasModule {}

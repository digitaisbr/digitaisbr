import { Module } from '@nestjs/common';
import { ComissoesModule } from '../comissoes/comissoes.module';
import { PedidosModule } from '../pedidos/pedidos.module';
import { SuporteModule } from '../suporte/suporte.module';
import { AssistenteController } from './assistente.controller';
import { AssistenteService } from './assistente.service';

@Module({
  imports: [PedidosModule, ComissoesModule, SuporteModule],
  controllers: [AssistenteController],
  providers: [AssistenteService],
})
export class AssistenteModule {}

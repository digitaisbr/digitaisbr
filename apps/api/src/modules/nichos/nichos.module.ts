import { Global, Module } from '@nestjs/common';
import { NichosController } from './nichos.controller';
import { NichosService } from './nichos.service';

/**
 * Global porque o nicho é gravado em três lugares (cadastro pelo admin,
 * perfil do associado e auto-cadastro), e os três precisam resolver o valor
 * contra a lista do mesmo jeito.
 */
@Global()
@Module({
  controllers: [NichosController],
  providers: [NichosService],
  exports: [NichosService],
})
export class NichosModule {}

import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { AdotarSugestaoDto, AtualizarNichoDto, CriarNichoDto, EncaixarSugestaoDto } from './dto/nicho.dto';
import { NichosService } from './nichos.service';

@ApiTags('Nichos')
@ApiBearerAuth()
@Controller('nichos')
export class NichosController {
  constructor(private readonly service: NichosService) {}

  @Get()
  @ApiOperation({ summary: 'Lista oficial de nichos: categorias com suas subcategorias' })
  listar() {
    return this.service.listar();
  }

  @Post()
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Cria uma categoria, ou uma subcategoria quando `paiId` é informado' })
  criar(@Body() dto: CriarNichoDto) {
    return this.service.criar(dto);
  }

  @Patch(':id')
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Renomeia ou reordena; o rótulo dos associados acompanha a renomeação' })
  atualizar(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AtualizarNichoDto) {
    return this.service.atualizar(id, dto);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Remove um item sem subcategorias e sem associados' })
  remover(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remover(id);
  }

  // ---- sugestões: o texto de quem escolheu "Outro" ----

  @Get('sugestoes')
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Textos livres ainda sem item da lista, com quantos associados usam cada um' })
  sugestoes() {
    return this.service.sugestoes();
  }

  @Post('sugestoes/encaixar')
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Classifica num item existente todos os associados que escreveram o texto' })
  encaixar(@Body() dto: EncaixarSugestaoDto) {
    return this.service.encaixar(dto);
  }

  @Post('sugestoes/adotar')
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Transforma o texto em item da lista e classifica quem o escreveu' })
  adotar(@Body() dto: AdotarSugestaoDto) {
    return this.service.adotar(dto);
  }
}

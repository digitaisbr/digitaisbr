import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import { Prisma, Role, TipoTokenEmail, type Usuario } from '@prisma/client';
import { hash as hashSenha } from '@node-rs/bcrypt';
import { createHash, randomBytes } from 'node:crypto';
import { EmailService } from '../../common/email/email.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CadastrarClienteDto, EmailDto, RedefinirSenhaDto } from './dto/cliente.dto';

const HORA = 3_600_000;
const VALIDADE: Record<TipoTokenEmail, number> = { CONFIRMAR_EMAIL: 24 * HORA, REDEFINIR_SENHA: HORA };

const LINK_INVALIDO = 'Este link é inválido ou já venceu. Peça um novo.';

/**
 * A conta de quem compra: cadastro, confirmação do e-mail e senha esquecida.
 * A recuperação de senha serve a todas as contas, inclusive as da associação.
 *
 * Pedir link responde sempre igual e sem esperar o envio: nem a mensagem nem o
 * tempo de resposta dizem se o e-mail tem cadastro.
 */
@Injectable()
export class ContasClienteService {
  private readonly logger = new Logger(ContasClienteService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
  ) {}

  async cadastrar(dto: CadastrarClienteDto): Promise<{ emailEnviado: boolean }> {
    this.email.exigirDisponivel();
    const email = dto.email.toLowerCase();
    const usuario = await this.prisma.usuario
      .create({
        data: {
          email,
          nome: dto.nome,
          cpfCnpj: dto.cpfCnpj,
          telefone: dto.telefone,
          senhaHash: await hashSenha(dto.senha, 10),
          role: Role.CLIENTE,
        },
      })
      .catch((e: unknown) => {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          throw new ConflictException('Este e-mail já tem cadastro. Entre na sua conta ou recupere a senha.');
        }
        throw e;
      });

    // a conta já existe: se o envio falhar, a tela oferece reenviar
    const emailEnviado = await this.enviarConfirmacao(usuario, dto.loja).then(
      () => true,
      (e: Error) => {
        this.logger.error(`Confirmação de e-mail não enviada: ${e.message}`);
        return false;
      },
    );
    return { emailEnviado };
  }

  async reenviarConfirmacao(dto: EmailDto): Promise<{ mensagem: string }> {
    this.email.exigirDisponivel();
    const u = await this.prisma.usuario.findUnique({ where: { email: dto.email.toLowerCase() } });
    if (u?.ativo && u.role === Role.CLIENTE && !u.emailConfirmadoEm) {
      this.semEsperar(this.enviarConfirmacao(u, dto.loja));
    }
    return { mensagem: 'Se houver um cadastro aguardando confirmação com este e-mail, o link chega em instantes.' };
  }

  /**
   * Vale mais de uma vez enquanto não vence: antivírus de e-mail abrem o link
   * antes da pessoa, e o segundo clique não pode dizer que falhou.
   */
  async confirmarEmail(token: string): Promise<{ mensagem: string }> {
    const t = await this.buscar(token, TipoTokenEmail.CONFIRMAR_EMAIL);
    await this.prisma.usuario.updateMany({
      where: { id: t.usuarioId, emailConfirmadoEm: null },
      data: { emailConfirmadoEm: new Date() },
    });
    return { mensagem: 'E-mail confirmado. Entre com seu e-mail e senha.' };
  }

  async esqueciSenha(dto: EmailDto): Promise<{ mensagem: string }> {
    this.email.exigirDisponivel();
    const u = await this.prisma.usuario.findUnique({ where: { email: dto.email.toLowerCase() } });
    if (u?.ativo) this.semEsperar(this.enviarRedefinicao(u, dto.loja));
    return { mensagem: 'Se este e-mail tiver cadastro, o link para criar uma nova senha chega em instantes.' };
  }

  async redefinirSenha(dto: RedefinirSenhaDto): Promise<{ mensagem: string }> {
    const t = await this.buscar(dto.token, TipoTokenEmail.REDEFINIR_SENHA);
    const senhaHash = await hashSenha(dto.novaSenha, 10);
    await this.prisma.$transaction(async (tx) => {
      // uso único, mesmo com dois envios ao mesmo tempo
      const { count } = await tx.tokenEmail.deleteMany({ where: { id: t.id } });
      if (count === 0) throw new BadRequestException(LINK_INVALIDO);
      await tx.tokenEmail.deleteMany({ where: { usuarioId: t.usuarioId, tipo: TipoTokenEmail.REDEFINIR_SENHA } });
      await tx.usuario.update({ where: { id: t.usuarioId }, data: { senhaHash } });
      // quem abriu o link recebeu o e-mail: vale como confirmação
      await tx.usuario.updateMany({
        where: { id: t.usuarioId, emailConfirmadoEm: null },
        data: { emailConfirmadoEm: new Date() },
      });
      await tx.refreshToken.updateMany({ where: { usuarioId: t.usuarioId, revogado: false }, data: { revogado: true } });
    });
    return { mensagem: 'Senha alterada. Entre com a nova senha.' };
  }

  // ---------------------------------------------------------------- apoio

  private async enviarConfirmacao(u: Usuario, loja?: string) {
    const link = await this.criarLink(u.id, TipoTokenEmail.CONFIRMAR_EMAIL, '/confirmar-email', { loja });
    await this.email.enviar({
      para: u.email,
      nome: u.nome,
      assunto: 'Confirme seu e-mail na DigitaisBR',
      texto: 'Falta um passo para concluir seu cadastro: confirme que este e-mail é seu. O link vale por 24 horas.',
      botao: 'Confirmar meu e-mail',
      link,
      rodape: 'Se você não fez este cadastro, ignore esta mensagem.',
    });
  }

  private async enviarRedefinicao(u: Usuario, loja?: string) {
    const link = await this.criarLink(u.id, TipoTokenEmail.REDEFINIR_SENHA, '/redefinir-senha', {
      loja,
      // administração e associado voltam para o login da plataforma
      area: u.role === Role.CLIENTE || loja ? undefined : 'plataforma',
    });
    await this.email.enviar({
      para: u.email,
      nome: u.nome,
      assunto: 'Crie uma nova senha na DigitaisBR',
      texto: 'Recebemos um pedido para trocar a senha da sua conta. O link vale por 1 hora e só pode ser usado uma vez.',
      botao: 'Criar nova senha',
      link,
      rodape: 'Se não foi você, ignore esta mensagem: sua senha continua a mesma.',
    });
  }

  private async criarLink(
    usuarioId: string,
    tipo: TipoTokenEmail,
    caminho: string,
    extras: Record<string, string | undefined>,
  ): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const agora = Date.now();
    await this.prisma.$transaction([
      this.prisma.tokenEmail.deleteMany({ where: { usuarioId, expiraEm: { lt: new Date(agora) } } }),
      this.prisma.tokenEmail.create({
        data: { usuarioId, tipo, tokenHash: this.hash(token), expiraEm: new Date(agora + VALIDADE[tipo]) },
      }),
    ]);
    const q = new URLSearchParams({ token });
    for (const [k, v] of Object.entries(extras)) if (v) q.set(k, v);
    return `${this.email.siteUrl}${caminho}?${q.toString()}`;
  }

  private async buscar(token: string, tipo: TipoTokenEmail) {
    const t = await this.prisma.tokenEmail.findUnique({
      where: { tokenHash: this.hash(token) },
      include: { usuario: { select: { ativo: true } } },
    });
    if (!t || t.tipo !== tipo || t.expiraEm < new Date() || !t.usuario.ativo) {
      throw new BadRequestException(LINK_INVALIDO);
    }
    return t;
  }

  private semEsperar(envio: Promise<void>) {
    envio.catch((e: Error) => this.logger.error(`E-mail não enviado: ${e.message}`));
  }

  private hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}

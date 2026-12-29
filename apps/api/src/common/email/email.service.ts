import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';

interface Mensagem {
  para: string;
  assunto: string;
  nome: string;
  texto: string;
  botao: string;
  link: string;
  rodape: string;
}

/**
 * Envio de e-mail por SMTP (SMTP_URL), que qualquer provedor oferece.
 *
 * Sem SMTP_URL, em desenvolvimento, o link sai no log da API, para testar sem
 * provedor. Em produção o link nunca vai para o log: quem lê o log entraria na
 * conta dos outros. Lá, sem SMTP, o que depende de e-mail responde 503.
 */
@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly transporte: Transporter | null;
  private readonly remetente: string;
  private readonly producao: boolean;
  /** Endereço público do site, base dos links. */
  readonly siteUrl: string;

  constructor(config: ConfigService) {
    const url = config.get<string>('SMTP_URL');
    this.producao = config.get<string>('NODE_ENV') === 'production';
    this.remetente = config.get<string>('EMAIL_REMETENTE') || 'DigitaisBR <nao-responda@localhost>';
    this.siteUrl = (config.get<string>('SITE_URL') || config.get<string>('CORS_ORIGINS')?.split(',')[0] || '')
      .trim()
      .replace(/\/+$/, '');
    this.transporte = url
      ? createTransport({ url, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000 })
      : null;
    if (!url && this.producao) {
      this.logger.error('SMTP_URL vazia: cadastro de cliente e recuperação de senha desligados.');
    }
  }

  exigirDisponivel(): void {
    if (!this.transporte && this.producao) {
      throw new ServiceUnavailableException('O envio de e-mails ainda não está configurado. Tente mais tarde.');
    }
  }

  async enviar(m: Mensagem): Promise<void> {
    if (!this.transporte) {
      this.exigirDisponivel();
      this.logger.warn(`[sem SMTP] "${m.assunto}" para ${m.para}: ${m.link}`);
      return;
    }
    await this.transporte.sendMail({
      from: this.remetente,
      to: m.para,
      subject: m.assunto,
      text: `Olá, ${m.nome}!\n\n${m.texto}\n\n${m.link}\n\n${m.rodape}`,
      html: html(m),
    });
  }
}

const escapar = (t: string) =>
  t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function html(m: Mensagem): string {
  const link = escapar(m.link);
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;padding:24px;background:#f6f7fb;font-family:Arial,sans-serif;color:#1f2937">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:32px">
<p style="font-size:18px;font-weight:bold;margin:0 0 16px">Olá, ${escapar(m.nome)}!</p>
<p style="line-height:1.5">${escapar(m.texto)}</p>
<p style="margin:28px 0"><a href="${link}" style="background:#008eea;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;display:inline-block">${escapar(m.botao)}</a></p>
<p style="font-size:12px;color:#6b7280;line-height:1.5">Se o botão não funcionar, copie este endereço no navegador:<br>${link}</p>
<p style="font-size:12px;color:#6b7280;line-height:1.5">${escapar(m.rodape)}</p>
</div></body></html>`;
}

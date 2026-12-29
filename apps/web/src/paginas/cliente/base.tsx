import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Card, Typography } from 'antd';
import { Logo } from '@/componentes/Logo';
import { Fundo } from '@/paginas/auth/Fundo';

/**
 * A loja de onde a pessoa veio, no endereço (?loja=slug): atravessa cadastro,
 * e-mail e login, para voltar ao carrinho certo no fim.
 */
export function useLojaDeOrigem() {
  const [params] = useSearchParams();
  const bruta = params.get('loja') ?? '';
  const loja = /^[a-z0-9-]{1,80}$/.test(bruta) ? bruta : undefined;
  return { loja, com: (caminho: string) => (loja ? `${caminho}?loja=${loja}` : caminho), params };
}

export function CartaoConta({ titulo, subtitulo, children }: { titulo: string; subtitulo?: ReactNode; children: ReactNode }) {
  return (
    <Fundo>
      <Card style={{ width: 420, maxWidth: 'calc(100vw - 32px)' }} styles={{ body: { padding: 28 } }}>
        <div style={{ textAlign: 'center', marginBottom: 22 }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 14 }}>
            <Logo altura={30} />
          </div>
          <Typography.Title level={4} style={{ margin: '0 0 4px' }}>{titulo}</Typography.Title>
          {subtitulo && <Typography.Text type="secondary">{subtitulo}</Typography.Text>}
        </div>
        {children}
      </Card>
    </Fundo>
  );
}

export const REGRAS_EMAIL = [
  { required: true, message: 'Informe o e-mail.' },
  { type: 'email' as const, message: 'E-mail inválido.' },
];

export const REGRAS_NOVA_SENHA = [
  { required: true, message: 'Crie uma senha.' },
  { min: 8, message: 'Use pelo menos 8 caracteres.' },
  { max: 72, message: 'Use até 72 caracteres.' },
];

/** Repetição da senha, conferida com o campo indicado. */
export const regrasRepetirSenha = (campo: string) => [
  { required: true, message: 'Repita a senha.' },
  ({ getFieldValue }: { getFieldValue: (nome: string) => unknown }) => ({
    validator: (_: unknown, v?: string) =>
      !v || v === getFieldValue(campo) ? Promise.resolve() : Promise.reject(new Error('As senhas não são iguais.')),
  }),
];

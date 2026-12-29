import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Spin } from 'antd';
import { api, mensagemDeErro } from '@/api/cliente';
import { CartaoConta, useLojaDeOrigem } from './base';

/** Destino do link do e-mail. Confirmado, o próximo passo é o login. */
export function ConfirmarEmail() {
  const { com, params } = useLojaDeOrigem();
  const token = params.get('token') ?? '';
  const [estado, setEstado] = useState<{ ok: boolean; texto: string } | null>(null);

  useEffect(() => {
    let ativo = true;
    api
      .post<{ mensagem: string }>('/auth/confirmar-email', { token })
      .then(({ data }) => ativo && setEstado({ ok: true, texto: data.mensagem }))
      .catch((e: unknown) => ativo && setEstado({ ok: false, texto: mensagemDeErro(e) }));
    return () => {
      ativo = false;
    };
  }, [token]);

  return (
    <CartaoConta titulo="Confirmação de e-mail">
      {estado ? (
        <>
          <Alert
            type={estado.ok ? 'success' : 'error'}
            showIcon
            message={estado.texto}
            description={estado.ok ? undefined : 'Tente entrar: se ainda faltar confirmar, a tela oferece um novo link.'}
            style={{ marginBottom: 18 }}
          />
          <Link to={com('/entrar')}>
            <Button type="primary" size="large" block>Ir para o login</Button>
          </Link>
        </>
      ) : (
        <div style={{ textAlign: 'center', padding: 24 }}><Spin /></div>
      )}
    </CartaoConta>
  );
}

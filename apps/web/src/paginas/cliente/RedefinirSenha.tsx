import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Form, Input } from 'antd';
import { api, mensagemDeErro } from '@/api/cliente';
import { useAuth } from '@/auth/AuthContext';
import { CartaoConta, REGRAS_NOVA_SENHA, regrasRepetirSenha, useLojaDeOrigem } from './base';

/** Destino do link de senha esquecida. */
export function RedefinirSenha() {
  const { com, params } = useLojaDeOrigem();
  const { autenticado, sair } = useAuth();
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const plataforma = params.get('area') === 'plataforma';

  async function trocar({ novaSenha }: { novaSenha: string }) {
    setEnviando(true);
    try {
      const { data } = await api.post<{ mensagem: string }>('/auth/redefinir-senha', {
        token: params.get('token') ?? '',
        novaSenha,
      });
      // a troca encerrou as sessões no servidor: a deste navegador também sai
      if (autenticado) await sair();
      setAviso({ ok: true, texto: data.mensagem });
    } catch (e) {
      setAviso({ ok: false, texto: mensagemDeErro(e) });
    } finally {
      setEnviando(false);
    }
  }

  return (
    <CartaoConta titulo="Criar nova senha">
      {aviso && <Alert type={aviso.ok ? 'success' : 'error'} showIcon message={aviso.texto} style={{ marginBottom: 18 }} />}
      {aviso?.ok ? (
        <Link to={plataforma ? '/login' : com('/entrar')}>
          <Button type="primary" size="large" block>Ir para o login</Button>
        </Link>
      ) : (
        <>
          <Form layout="vertical" onFinish={trocar} requiredMark={false}>
            <Form.Item name="novaSenha" label="Nova senha" rules={REGRAS_NOVA_SENHA}>
              <Input.Password size="large" autoComplete="new-password" autoFocus />
            </Form.Item>
            <Form.Item name="repetir" label="Repita a senha" dependencies={['novaSenha']} rules={regrasRepetirSenha('novaSenha')}>
              <Input.Password size="large" autoComplete="new-password" />
            </Form.Item>
            <Button type="primary" size="large" htmlType="submit" block loading={enviando}>Salvar nova senha</Button>
          </Form>
          <div style={{ textAlign: 'center', marginTop: 16 }}>
            <Link to={plataforma ? '/esqueci-senha?area=plataforma' : com('/esqueci-senha')}>Pedir outro link</Link>
          </div>
        </>
      )}
    </CartaoConta>
  );
}

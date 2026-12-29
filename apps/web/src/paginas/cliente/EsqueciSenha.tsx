import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Form, Input } from 'antd';
import { api, mensagemDeErro } from '@/api/cliente';
import { CartaoConta, REGRAS_EMAIL, useLojaDeOrigem } from './base';

export function EsqueciSenha() {
  const { loja, com, params } = useLojaDeOrigem();
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const voltar = params.get('area') === 'plataforma' ? '/login' : com('/entrar');

  async function pedir({ email }: { email: string }) {
    setEnviando(true);
    try {
      const { data } = await api.post<{ mensagem: string }>('/auth/esqueci-senha', { email: email.trim(), loja });
      setAviso({ ok: true, texto: data.mensagem });
    } catch (e) {
      setAviso({ ok: false, texto: mensagemDeErro(e) });
    } finally {
      setEnviando(false);
    }
  }

  return (
    <CartaoConta titulo="Esqueci minha senha" subtitulo="Enviamos um link para você criar uma nova">
      {aviso && <Alert type={aviso.ok ? 'success' : 'error'} showIcon message={aviso.texto} style={{ marginBottom: 18 }} />}
      {!aviso?.ok && (
        <Form layout="vertical" onFinish={pedir} requiredMark={false}>
          <Form.Item name="email" label="E-mail da conta" rules={REGRAS_EMAIL}>
            <Input size="large" autoComplete="email" autoFocus />
          </Form.Item>
          <Button type="primary" size="large" htmlType="submit" block loading={enviando}>Enviar link</Button>
        </Form>
      )}
      <div style={{ textAlign: 'center', marginTop: 16 }}><Link to={voltar}>Voltar ao login</Link></div>
    </CartaoConta>
  );
}

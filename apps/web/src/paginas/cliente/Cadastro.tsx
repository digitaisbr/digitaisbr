import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, App, Button, Form, Input, Typography } from 'antd';
import { api, mensagemDeErro } from '@/api/cliente';
import { REGRAS_CPF_CNPJ } from '@/api/documento';
import { CampoMascarado } from '@/componentes/CampoMascarado';
import { CartaoConta, REGRAS_EMAIL, REGRAS_NOVA_SENHA, regrasRepetirSenha, useLojaDeOrigem } from './base';

interface Formulario {
  nome: string;
  email: string;
  cpfCnpj: string;
  telefone: string;
  senha: string;
  repetir: string;
}

export function Cadastro() {
  const { loja, com } = useLojaDeOrigem();
  const { message } = App.useApp();
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [criada, setCriada] = useState<{ email: string; emailEnviado: boolean } | null>(null);

  async function cadastrar(v: Formulario) {
    setEnviando(true);
    setErro(null);
    try {
      const email = v.email.trim();
      const { data } = await api.post<{ emailEnviado: boolean }>('/auth/cliente/cadastro', {
        nome: v.nome, email, cpfCnpj: v.cpfCnpj, telefone: v.telefone, senha: v.senha, loja,
      });
      setCriada({ email, emailEnviado: data.emailEnviado });
    } catch (e) {
      setErro(mensagemDeErro(e, 'Não foi possível concluir o cadastro.'));
    } finally {
      setEnviando(false);
    }
  }

  async function reenviar() {
    try {
      const { data } = await api.post<{ mensagem: string }>('/auth/reenviar-confirmacao', { email: criada?.email, loja });
      message.success(data.mensagem);
    } catch (e) {
      message.error(mensagemDeErro(e));
    }
  }

  if (criada) {
    return (
      <CartaoConta titulo="Confirme seu e-mail">
        {criada.emailEnviado ? (
          <Typography.Paragraph>
            Enviamos um link para <strong>{criada.email}</strong>. Clique nele para confirmar o cadastro e depois entre com sua
            senha. Se não achar a mensagem, olhe o spam.
          </Typography.Paragraph>
        ) : (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 16 }}
            message="Sua conta foi criada, mas o e-mail de confirmação não saiu. Peça o reenvio."
          />
        )}
        <Link to={com('/entrar')}>
          <Button type="primary" size="large" block>Ir para o login</Button>
        </Link>
        <Button block style={{ marginTop: 10 }} onClick={() => void reenviar()}>Reenviar o e-mail</Button>
      </CartaoConta>
    );
  }

  return (
    <CartaoConta titulo="Novo cadastro" subtitulo="Para comprar e acompanhar seus pedidos">
      {erro && <Alert type="error" showIcon message={erro} style={{ marginBottom: 18 }} />}
      <Form layout="vertical" onFinish={cadastrar} requiredMark={false} scrollToFirstError>
        <Form.Item name="nome" label="Nome completo" rules={[{ required: true, whitespace: true, min: 3, message: 'Informe seu nome.' }]}>
          <Input autoComplete="name" maxLength={120} autoFocus />
        </Form.Item>
        <Form.Item name="email" label="E-mail" rules={REGRAS_EMAIL}>
          <Input autoComplete="email" />
        </Form.Item>
        <Form.Item name="cpfCnpj" label="CPF" rules={REGRAS_CPF_CNPJ}>
          <CampoMascarado formato="cpfCnpj" placeholder="000.000.000-00" />
        </Form.Item>
        <Form.Item
          name="telefone"
          label="Celular"
          rules={[
            { required: true, message: 'Informe o celular.' },
            { pattern: /^\(\d{2}\) \d{4,5}-\d{4}$/, message: 'Informe DDD e número.' },
          ]}
        >
          <CampoMascarado formato="telefone" placeholder="(00) 00000-0000" />
        </Form.Item>
        <Form.Item name="senha" label="Senha" rules={REGRAS_NOVA_SENHA}>
          <Input.Password autoComplete="new-password" />
        </Form.Item>
        <Form.Item name="repetir" label="Repita a senha" dependencies={['senha']} rules={regrasRepetirSenha('senha')}>
          <Input.Password autoComplete="new-password" />
        </Form.Item>
        <Button type="primary" size="large" htmlType="submit" block loading={enviando}>Cadastrar</Button>
      </Form>
      <div style={{ textAlign: 'center', marginTop: 16 }}>
        Já tem conta? <Link to={com('/entrar')}>Entrar</Link>
      </div>
    </CartaoConta>
  );
}

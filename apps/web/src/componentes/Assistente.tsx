import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Alert, App, Button, Drawer, FloatButton, Input, Space, Spin, Switch, Tag, Tooltip, Typography, theme,
} from 'antd';
import {
  CustomerServiceOutlined, DislikeFilled, DislikeOutlined, LikeFilled, LikeOutlined, MessageOutlined,
  PlusOutlined, SendOutlined,
} from '@ant-design/icons';
import { api, mensagemDeErro, renovarSessao, sessao } from '@/api/cliente';
import { useApi } from '@/api/hooks';

type Publico = 'comprador' | 'associado' | 'admin';

interface Mensagem {
  papel: 'usuario' | 'assistente';
  texto: string;
  fontes?: { codigo: string; titulo: string }[];
  consultando?: string | null;
  /** Posição da resposta no registro do servidor, para a avaliação. */
  indice?: number;
  avaliacao?: 1 | -1;
  erro?: boolean;
}

interface Conversa {
  id: string | null;
  mensagens: Mensagem[];
  ticket: string | null;
}

type Evento =
  | { tipo: 'inicio'; conversaId: string }
  | { tipo: 'texto'; texto: string }
  | { tipo: 'fonte'; codigo: string; titulo: string }
  | { tipo: 'consulta'; nome: string; texto: string }
  | { tipo: 'ticket'; numero: string }
  | { tipo: 'fim'; conversaId: string; indice: number; fontes: string[] }
  | { tipo: 'erro'; mensagem: string };

const CONSULTAS: Record<string, string> = {
  consultar_pedido: 'Consultando o seu pedido…',
  minhas_comissoes: 'Consultando as suas comissões…',
  meu_cadastro: 'Consultando o seu cadastro…',
  pedido_admin: 'Consultando o pedido…',
  reclamacoes_vencidas: 'Consultando as reclamações…',
  abrir_ticket: 'Abrindo o chamado…',
};

const SUGESTOES: Record<Publico, string[]> = {
  comprador: ['Onde está o meu pedido?', 'O Pix expirou, e agora?', 'Como desisto da compra?'],
  associado: ['Por que minha comissão está em carência?', 'Meu saldo de saque zerou', 'Falta algo no meu cadastro?'],
  admin: ['O que dá para fazer na tela Pedidos?', 'Tem reclamação com prazo vencido?', 'Por que o reembolso foi recusado?'],
};

const VAZIA: Conversa = { id: null, mensagens: [], ticket: null };
/** Mesmo limite do servidor: o histórico que vai junto de cada pergunta. */
const MAX_HISTORICO = 30;

/**
 * O assistente com IA (docs/chatbot/proposta-assistente.md): botão "Ajuda"
 * no canto, conversa numa gaveta. Só aparece se o servidor tiver o
 * assistente ligado. O comprador conversa pelo código do link do pedido; o
 * associado e o admin, pela sessão.
 */
export function Assistente({ publico, acesso }: { publico: Publico; acesso?: string }) {
  const { data: status } = useApi<{ ligado: boolean }>(['assistente', 'status'], '/assistente/status', undefined, {
    staleTime: 5 * 60_000,
  });
  const [aberto, setAberto] = useState(false);
  if (!status?.ligado) return null;

  return (
    <>
      {!aberto && (
        <FloatButton
          type="primary"
          icon={<MessageOutlined />}
          description="Ajuda"
          shape="square"
          style={{ insetInlineEnd: 24, insetBlockEnd: 24, width: 64 }}
          onClick={() => setAberto(true)}
          aria-label="Abrir o assistente"
        />
      )}
      <Drawer
        open={aberto}
        onClose={() => setAberto(false)}
        width={Math.min(440, typeof window === 'undefined' ? 440 : window.innerWidth)}
        styles={{ body: { padding: 0, display: 'flex', flexDirection: 'column' } }}
        title={
          <Space size={8}>
            Assistente DigitaisBR
            <Tag color="purple" style={{ margin: 0 }}>IA</Tag>
          </Space>
        }
        destroyOnHidden={false}
      >
        <Chat publico={publico} acesso={acesso} />
      </Drawer>
    </>
  );
}

function Chat({ publico, acesso }: { publico: Publico; acesso?: string }) {
  const { message } = App.useApp();
  const { token } = theme.useToken();
  const chave = `dbr:assistente:${publico}:${acesso ?? ''}`;
  const [conversa, setConversa] = useState<Conversa>(() => ler(chave) ?? VAZIA);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [tecnico, setTecnico] = useState(false);
  const [pedindoPessoa, setPedindoPessoa] = useState(false);
  const fim = useRef<HTMLDivElement>(null);
  const cancelar = useRef<AbortController | null>(null);

  const base = publico === 'comprador' ? `/assistente/pedido/${acesso}` : '/assistente';

  useEffect(() => {
    if (!enviando) guardar(chave, conversa);
  }, [chave, conversa, enviando]);
  useEffect(() => {
    fim.current?.scrollIntoView({ block: 'end' });
  }, [conversa.mensagens]);
  useEffect(() => () => cancelar.current?.abort(), []);

  /** Muda só a última mensagem, que é a resposta em andamento. */
  const naUltima = (f: (m: Mensagem) => Mensagem) =>
    setConversa((c) => ({ ...c, mensagens: [...c.mensagens.slice(0, -1), f(c.mensagens.at(-1)!)] }));

  async function enviar(pergunta: string) {
    const mensagem = pergunta.trim();
    if (!mensagem || enviando) return;
    const historico = conversa.mensagens
      .filter((m) => m.texto && !m.erro)
      .map((m) => ({ papel: m.papel, texto: m.texto }))
      .slice(-MAX_HISTORICO);
    setTexto('');
    setEnviando(true);
    setConversa((c) => ({
      ...c,
      mensagens: [...c.mensagens, { papel: 'usuario', texto: mensagem }, { papel: 'assistente', texto: '', fontes: [] }],
    }));

    cancelar.current = new AbortController();
    try {
      await transmitir(
        `${base}/conversa`,
        { mensagem, historico, conversaId: conversa.id ?? undefined, ...(publico === 'admin' && tecnico ? { tecnico } : {}) },
        cancelar.current.signal,
        (e) => {
          switch (e.tipo) {
            case 'inicio':
              setConversa((c) => ({ ...c, id: e.conversaId }));
              break;
            case 'texto':
              naUltima((m) => ({ ...m, texto: m.texto + e.texto, consultando: null }));
              break;
            case 'fonte':
              naUltima((m) => ({ ...m, fontes: [...(m.fontes ?? []), { codigo: e.codigo, titulo: e.titulo }] }));
              break;
            case 'consulta':
              naUltima((m) => ({ ...m, texto: e.texto, consultando: CONSULTAS[e.nome] ?? 'Consultando…' }));
              break;
            case 'ticket':
              setConversa((c) => ({ ...c, ticket: e.numero }));
              break;
            case 'fim':
              naUltima((m) => ({ ...m, indice: e.indice, consultando: null }));
              break;
            case 'erro':
              naUltima((m) => ({ ...m, consultando: null, erro: !m.texto, texto: m.texto || e.mensagem }));
              break;
          }
        },
      );
    } catch (e) {
      if (!cancelar.current?.signal.aborted) {
        naUltima((m) => ({ ...m, consultando: null, erro: true, texto: (e as Error).message }));
      }
    } finally {
      setEnviando(false);
    }
  }

  async function avaliar(m: Mensagem, nota: 1 | -1) {
    if (m.indice === undefined || !conversa.id) return;
    const alvo = m.indice;
    setConversa((c) => ({
      ...c,
      mensagens: c.mensagens.map((x) => (x.indice === alvo ? { ...x, avaliacao: nota } : x)),
    }));
    try {
      await api.post(`${base}/conversas/${conversa.id}/avaliacao`, { indice: alvo, nota });
    } catch {
      // a avaliação é um extra: falhar não atrapalha a conversa
    }
  }

  async function falarComPessoa() {
    if (!conversa.id) {
      message.info('Escreva sua dúvida primeiro: ela vai junto para quem for atender.');
      return;
    }
    setPedindoPessoa(true);
    try {
      const { data } = await api.post<{ numero: string }>(`${base}/conversas/${conversa.id}/ticket`, {});
      setConversa((c) => ({ ...c, ticket: data.numero }));
    } catch (e) {
      message.error(mensagemDeErro(e, 'Não foi possível abrir o chamado.'));
    } finally {
      setPedindoPessoa(false);
    }
  }

  function novaConversa() {
    cancelar.current?.abort();
    setConversa(VAZIA);
  }

  return (
    <>
      <div style={{ padding: '10px 16px', borderBottom: `1px solid ${token.colorBorderSecondary}` }}>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          Respostas geradas por IA, com base na documentação da DigitaisBR. Confira as fontes; na dúvida, fale com
          uma pessoa.
        </Typography.Text>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, gap: 8 }}>
          <Space size={8} wrap>
            <Button size="small" icon={<CustomerServiceOutlined />} loading={pedindoPessoa} onClick={falarComPessoa}>
              Falar com uma pessoa
            </Button>
            <Button size="small" type="text" icon={<PlusOutlined />} onClick={novaConversa} disabled={!conversa.mensagens.length}>
              Nova conversa
            </Button>
          </Space>
          {publico === 'admin' && (
            <Tooltip title="Inclui as respostas do time técnico: Asaas, ambiente e deploy">
              <Space size={6}>
                <Typography.Text style={{ fontSize: 12 }}>Técnico</Typography.Text>
                <Switch size="small" checked={tecnico} onChange={setTecnico} />
              </Space>
            </Tooltip>
          )}
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: 16, background: token.colorBgLayout }}>
        {conversa.mensagens.length === 0 && (
          <div>
            <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>
              Pergunte do seu jeito. Algumas sugestões:
            </Typography.Paragraph>
            <Space direction="vertical" style={{ width: '100%' }}>
              {SUGESTOES[publico].map((s) => (
                <Button key={s} block style={{ textAlign: 'left', whiteSpace: 'normal', height: 'auto', padding: '6px 12px' }} onClick={() => void enviar(s)}>
                  {s}
                </Button>
              ))}
            </Space>
          </div>
        )}

        {conversa.mensagens.map((m, i) => (
          <Balao key={i} m={m} ativo={enviando && i === conversa.mensagens.length - 1} onAvaliar={(n) => void avaliar(m, n)} />
        ))}

        {conversa.ticket && (
          <Alert
            type="success"
            showIcon
            style={{ marginTop: 8 }}
            message={`Chamado ${conversa.ticket} aberto`}
            description={
              publico === 'comprador'
                ? 'A equipe da DigitaisBR vai responder pelo contato informado na compra.'
                : 'Acompanhe a resposta em Suporte.'
            }
          />
        )}
        <div ref={fim} />
      </div>

      <div style={{ padding: 12, borderTop: `1px solid ${token.colorBorderSecondary}`, display: 'flex', gap: 8 }}>
        <Input.TextArea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onPressEnter={(e) => {
            if (!e.shiftKey) {
              e.preventDefault();
              void enviar(texto);
            }
          }}
          placeholder="Escreva sua dúvida"
          autoSize={{ minRows: 1, maxRows: 5 }}
          maxLength={2000}
          disabled={enviando}
          aria-label="Sua pergunta"
        />
        <Button type="primary" icon={<SendOutlined />} onClick={() => void enviar(texto)} loading={enviando} aria-label="Enviar" />
      </div>
    </>
  );
}

function Balao({ m, ativo, onAvaliar }: { m: Mensagem; ativo: boolean; onAvaliar: (nota: 1 | -1) => void }) {
  const { token } = theme.useToken();
  const usuario = m.papel === 'usuario';
  return (
    <div style={{ display: 'flex', justifyContent: usuario ? 'flex-end' : 'flex-start', marginBottom: 12 }}>
      <div
        style={{
          maxWidth: '88%',
          padding: '8px 12px',
          borderRadius: 10,
          background: usuario ? token.colorPrimary : token.colorBgContainer,
          color: usuario ? token.colorTextLightSolid : m.erro ? token.colorError : token.colorText,
          border: usuario ? 'none' : `1px solid ${token.colorBorderSecondary}`,
          fontSize: 14,
          lineHeight: 1.55,
          overflowWrap: 'anywhere',
        }}
      >
        {usuario ? <span style={{ whiteSpace: 'pre-wrap' }}>{m.texto}</span> : <Formatado texto={m.texto} />}
        {!usuario && ativo && !m.texto && (
          <Space size={8}>
            <Spin size="small" />
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>{m.consultando ?? 'Pensando…'}</Typography.Text>
          </Space>
        )}
        {!usuario && ativo && m.texto && m.consultando && (
          <div><Typography.Text type="secondary" style={{ fontSize: 12 }}>{m.consultando}</Typography.Text></div>
        )}
        {!usuario && !!m.fontes?.length && (
          <div style={{ marginTop: 6 }}>
            <Typography.Text type="secondary" style={{ fontSize: 11, marginRight: 4 }}>Fontes:</Typography.Text>
            {m.fontes.map((f) => (
              <Tooltip key={f.codigo} title={f.titulo}>
                <Tag style={{ fontSize: 11, marginInlineEnd: 4 }}>{f.codigo}</Tag>
              </Tooltip>
            ))}
          </div>
        )}
        {!usuario && m.indice !== undefined && (
          <div style={{ marginTop: 4, display: 'flex', gap: 2, justifyContent: 'flex-end' }}>
            <Button
              size="small"
              type="text"
              aria-label="Resposta útil"
              icon={m.avaliacao === 1 ? <LikeFilled /> : <LikeOutlined />}
              onClick={() => onAvaliar(1)}
            />
            <Button
              size="small"
              type="text"
              aria-label="Resposta não ajudou"
              icon={m.avaliacao === -1 ? <DislikeFilled /> : <DislikeOutlined />}
              onClick={() => onAvaliar(-1)}
            />
          </div>
        )}
      </div>
    </div>
  );
}

/** Parágrafos, listas com "- " e **negrito**: o que as instruções pedem ao modelo. */
function Formatado({ texto }: { texto: string }) {
  const blocos: ReactNode[] = [];
  let lista: string[] = [];
  const fecharLista = () => {
    if (lista.length) {
      blocos.push(
        <ul key={blocos.length} style={{ margin: '4px 0', paddingInlineStart: 20 }}>
          {lista.map((l, i) => <li key={i}>{negrito(l)}</li>)}
        </ul>,
      );
      lista = [];
    }
  };
  for (const linha of texto.split('\n')) {
    const item = /^\s*[-*•]\s+(.*)$/.exec(linha) ?? /^\s*\d+[.)]\s+(.*)$/.exec(linha);
    if (item) {
      lista.push(item[1]);
      continue;
    }
    fecharLista();
    if (linha.trim()) blocos.push(<p key={blocos.length} style={{ margin: '0 0 6px' }}>{negrito(linha.replace(/^#+\s*/, ''))}</p>);
  }
  fecharLista();
  return <>{blocos}</>;
}

function negrito(linha: string): ReactNode {
  return linha.split(/(\*\*[^*]+\*\*)/g).map((parte, i) =>
    parte.startsWith('**') && parte.endsWith('**') ? <strong key={i}>{parte.slice(2, -2)}</strong> : <Fragment key={i}>{parte}</Fragment>,
  );
}

// ---------------------------------------------------------------- transporte

const URL_API = import.meta.env.VITE_API_URL ?? '/api';

/**
 * POST com a resposta em Server-Sent Events. O axios não lê stream no
 * navegador, por isso fetch; o 401 renova a sessão uma vez, como o axios faz.
 */
async function transmitir(caminho: string, corpo: unknown, sinal: AbortSignal, aoEvento: (e: Evento) => void) {
  const chamar = (token: string | null) =>
    fetch(`${URL_API}${caminho}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(corpo),
      signal: sinal,
    });

  let resposta = await chamar(sessao.access);
  if (resposta.status === 401 && sessao.refresh) resposta = await chamar(await renovarSessao());
  if (!resposta.ok || !resposta.body) {
    const dados = (await resposta.json().catch(() => null)) as { message?: string | string[] } | null;
    const motivo = Array.isArray(dados?.message) ? dados.message.join(' · ') : dados?.message;
    throw new Error(
      resposta.status === 429
        ? 'Muitas perguntas seguidas. Espere um minuto e tente de novo.'
        : motivo ?? 'O assistente está indisponível agora.',
    );
  }

  const leitor = resposta.body.pipeThrough(new TextDecoderStream()).getReader();
  let resto = '';
  for (;;) {
    const { value, done } = await leitor.read();
    if (done) break;
    resto += value;
    const partes = resto.split('\n\n');
    resto = partes.pop() ?? '';
    for (const parte of partes) {
      const dados = parte.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('');
      if (dados) aoEvento(JSON.parse(dados) as Evento);
    }
  }
}

// ---------------------------------------------------------------- conversa guardada na aba

/** A conversa sobrevive a uma troca de página, não ao fechar a aba. */
function ler(chave: string): Conversa | null {
  try {
    const bruto = sessionStorage.getItem(chave);
    return bruto ? (JSON.parse(bruto) as Conversa) : null;
  } catch {
    return null;
  }
}

function guardar(chave: string, c: Conversa) {
  try {
    sessionStorage.setItem(chave, JSON.stringify(c));
  } catch {
    // sem armazenamento (aba anônima, cota): a conversa só não sobrevive à troca de página
  }
}

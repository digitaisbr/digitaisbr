import { useState } from 'react';
import {
  Button, DatePicker, Form, Input, InputNumber, Radio, Space, Switch, Tag, Tooltip, Typography,
} from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { ApiOutlined, PlusOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { useApi } from '@/api/hooks';
import { AcoesLinha } from '@/componentes/AcoesLinha';
import { CampoMascarado } from '@/componentes/CampoMascarado';
import { Cartoes } from '@/componentes/Cartoes';
import { ModalRecurso } from '@/componentes/ModalRecurso';
import { Pagina } from '@/componentes/Pagina';
import { TabelaRecurso } from '@/componentes/TabelaRecurso';
import { SegredoParceiro } from './SegredoParceiro';
import type { Parceiro } from '@/api/tipos';

interface Estatisticas {
  parceiros: { total: number; ativos: number };
  beneficios: { total: number; ativos: number };
  maisUtilizados: { id: string; nome: string; valorLabel: string | null; utilizacoes: number }[];
}

/** O mesmo formato que a API valida em @Matches. */
const MASCARA_CNPJ = /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/;

const CHAVES = [['parceiros']];

export function Parceiros() {
  const stats = useApi<Estatisticas>(['parceiros', 'estatisticas'], '/parceiros/estatisticas');
  const [aberto, setAberto] = useState(false);
  const [emEdicao, setEmEdicao] = useState<Parceiro | null>(null);
  const [segredoDe, setSegredoDe] = useState<Parceiro | null>(null);

  function abrir(p: Parceiro | null) {
    setEmEdicao(p);
    setAberto(true);
  }

  const colunas: ColumnsType<Parceiro> = [
    {
      title: 'Parceiro',
      dataIndex: 'nome',
      sorter: true,
      render: (v: string, p) => (
        <div>
          <Typography.Text strong style={{ display: 'block' }}>{v}</Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>{p.segmento ?? '—'}</Typography.Text>
        </div>
      ),
    },
    {
      title: 'Venda',
      dataIndex: 'modeloVenda',
      render: (v: Parceiro['modeloVenda'], p) =>
        v === 'CHECKOUT' && !p.pedidosUrl ? (
          <Tooltip title="Falta o endereço da API de pedidos: até lá, os produtos dele seguem vendidos pelo link, no site do parceiro">
            <Tag color="orange">Checkout · falta a API</Tag>
          </Tooltip>
        ) : v === 'CHECKOUT' ? (
          <Tooltip title={`O repasse é liberado ${p.carenciaDias} dias depois da entrega`}>
            <Tag color="green">Checkout · {p.carenciaDias} dias</Tag>
          </Tooltip>
        ) : (
          <Tooltip title="O comprador paga no site do parceiro, que avisa a venda e paga a comissão">
            <Tag>Site do parceiro</Tag>
          </Tooltip>
        ),
    },
    { title: 'CNPJ', dataIndex: 'cnpj', render: (v) => v ?? '—' },
    { title: 'Email', dataIndex: 'email', render: (v) => v ?? '—' },
    {
      title: 'Benefícios',
      dataIndex: 'totalBeneficios',
      align: 'center',
      render: (v: number) => <Tag color="blue">{v}</Tag>,
    },
    {
      title: 'Status',
      dataIndex: 'ativo',
      render: (v: boolean) => <Tag color={v ? 'green' : 'default'}>{v ? 'Ativo' : 'Inativo'}</Tag>,
    },
    {
      title: '',
      key: 'acoes',
      align: 'right',
      width: 130,
      render: (_, p) => (
        <Space size={0}>
          <Tooltip title="Integração de vendas">
            <Button type="text" icon={<ApiOutlined />} onClick={() => setSegredoDe(p)} />
          </Tooltip>
          <AcoesLinha
            base="/parceiros"
            id={p.id}
            nome={p.nome}
            invalidar={CHAVES}
            aoEditar={() => abrir(p)}
            aviso={
              p.totalBeneficios
                ? `Este parceiro tem ${p.totalBeneficios} benefício(s) vinculado(s).`
                : undefined
            }
          />
        </Space>
      ),
    },
  ];

  const s = stats.data;

  return (
    <Pagina titulo="Parceiros" descricao="Empresas conveniadas que oferecem benefícios">
      <Cartoes
        carregando={stats.isLoading}
        colunas={3}
        metricas={[
          { titulo: 'Parceiros ativos', valor: s?.parceiros.ativos ?? 0, detalhe: `de ${s?.parceiros.total ?? 0}` },
          { titulo: 'Benefícios ativos', valor: s?.beneficios.ativos ?? 0, detalhe: `de ${s?.beneficios.total ?? 0}` },
          {
            titulo: 'Mais utilizado',
            valor: s?.maisUtilizados[0]?.utilizacoes ?? 0,
            detalhe: s?.maisUtilizados[0]?.nome,
          },
        ]}
      />

      <TabelaRecurso<Parceiro>
        titulo="Parceiros"
        chave={['parceiros']}
        url="/parceiros"
        colunas={colunas}
        placeholderBusca="Buscar por nome, segmento, email ou CNPJ…"
        acoes={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => abrir(null)}>
            Novo parceiro
          </Button>
        }
      />

      <ModalRecurso<Parceiro>
        aberto={aberto}
        registro={emEdicao}
        aoFechar={() => setAberto(false)}
        recurso="parceiro"
        base="/parceiros"
        invalidar={CHAVES}
        iniciais={{ ativo: true, modeloVenda: 'CHECKOUT', carenciaDias: 7 }}
      >
        <Form.Item name="nome" label="Nome" rules={[{ required: true, min: 2, message: 'Informe o nome.' }]}>
          <Input placeholder="Canva Pro" autoFocus />
        </Form.Item>

        <Form.Item name="segmento" label="Segmento">
          <Input placeholder="Design & Criação" />
        </Form.Item>

        <Form.Item
          name="cnpj"
          label="CNPJ"
          rules={[{ pattern: MASCARA_CNPJ, message: 'Informe os 14 dígitos do CNPJ.' }]}
        >
          <CampoMascarado formato="cnpj" placeholder="00.000.000/0000-00" />
        </Form.Item>

        <Form.Item name="email" label="Email" rules={[{ type: 'email', message: 'Email inválido.' }]}>
          <Input placeholder="parcerias@empresa.com" />
        </Form.Item>

        <Form.Item name="telefone" label="Telefone">
          <CampoMascarado formato="telefone" placeholder="(11) 90000-0000" />
        </Form.Item>

        <Form.Item name="site" label="Site" rules={[{ type: 'url', message: 'Endereço inválido.' }]}>
          <Input placeholder="https://empresa.com" />
        </Form.Item>

        <Form.Item
          name="logoUrl"
          label="URL do logo"
          extra="Endereço de uma imagem já publicada na internet. Ainda não é possível enviar arquivo."
          rules={[{ type: 'url', message: 'Informe um endereço completo, começando com https://' }]}
        >
          <Input placeholder="https://empresa.com/logo.png" />
        </Form.Item>

        <Form.Item
          name="modeloVenda"
          label="Onde o comprador paga"
          extra="Decisão de 12/11: o padrão é o checkout da plataforma, que recebe, divide e repassa."
        >
          <Radio.Group
            options={[
              { value: 'CHECKOUT', label: 'Na plataforma' },
              { value: 'AFILIADO', label: 'No site do parceiro' },
            ]}
          />
        </Form.Item>

        <Form.Item noStyle shouldUpdate={(a, b) => a.modeloVenda !== b.modeloVenda}>
          {(form) =>
            form.getFieldValue('modeloVenda') === 'CHECKOUT' && (
              <Form.Item
                name="carenciaDias"
                label="Carência do repasse (dias)"
                extra="Contada da entrega. O mínimo é 7, o prazo de arrependimento do comprador."
                rules={[{ type: 'number', min: 7, max: 90, message: 'Entre 7 e 90 dias.' }]}
              >
                <InputNumber min={7} max={90} style={{ width: 120 }} />
              </Form.Item>
            )
          }
        </Form.Item>

        <Form.Item noStyle shouldUpdate={(a, b) => a.modeloVenda !== b.modeloVenda}>
          {(form) =>
            form.getFieldValue('modeloVenda') === 'CHECKOUT' && (
              <Form.Item
                name="pedidosUrl"
                label="API de pedidos do parceiro"
                extra="Onde a plataforma entrega o pedido pago e consulta envio e entrega. Estoque, envio e entrega são do parceiro. Precisa também do segredo de integração (botão da chave). Sem este endereço, os produtos dele seguem vendidos pelo link."
                rules={[{ type: 'url', message: 'Informe um endereço completo, começando com https://' }]}
              >
                <Input placeholder="https://api.parceiro.com/digitaisbr/pedidos" />
              </Form.Item>
            )
          }
        </Form.Item>

        <Form.Item
          name="ativo"
          label="Ativo"
          valuePropName="checked"
          extra="Ao desligar, os produtos somem do catálogo na hora, mas continuam nas
                 vitrines que já os tinham até a data abaixo."
        >
          <Switch />
        </Form.Item>

        {/* só faz sentido quando a parceria está sendo encerrada */}
        <Form.Item noStyle shouldUpdate={(a, b) => a.ativo !== b.ativo}>
          {(form) =>
            form.getFieldValue('ativo') === false && (
              <Form.Item
                name="encerraEm"
                label="Produtos ficam nas vitrines até"
                extra="Em branco, vale o prazo padrão de 60 dias a partir do desligamento."
                getValueProps={(v?: string) => ({ value: v ? dayjs(v) : undefined })}
                normalize={(d: Dayjs | null) => d?.toISOString()}
              >
                <DatePicker
                  format="DD/MM/YYYY"
                  style={{ width: 200 }}
                  minDate={dayjs()}
                  placeholder="60 dias"
                />
              </Form.Item>
            )
          }
        </Form.Item>
      </ModalRecurso>

      <SegredoParceiro
        aberto={Boolean(segredoDe)}
        parceiro={segredoDe}
        aoFechar={() => setSegredoDe(null)}
      />
    </Pagina>
  );
}

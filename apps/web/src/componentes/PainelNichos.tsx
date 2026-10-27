import { useState } from 'react';
import {
  App, Badge, Button, Drawer, Dropdown, Empty, Form, Input, InputNumber, List, Space, Tabs, Tag, TreeSelect, Typography,
} from 'antd';
import { DownOutlined, PlusOutlined } from '@ant-design/icons';
import { mensagemDeErro } from '@/api/cliente';
import { useAcao, useApi } from '@/api/hooks';
import { AcoesLinha } from '@/componentes/AcoesLinha';
import { arvoreDeNichos } from '@/componentes/CampoNicho';
import { ModalRecurso } from '@/componentes/ModalRecurso';
import type { Nicho, Subcategoria, SugestaoNicho } from '@/api/tipos';

// o nicho alimenta o cadastro de associado, o perfil no portal e o filtro da
// lista de Associados — e encaixar uma sugestão muda o nicho de associados
const CHAVES = [['nichos'], ['associados']];

interface Props {
  aberto: boolean;
  aoFechar: () => void;
}

type Item = Nicho | Subcategoria;

const contagem = (n: number) => `${n} associado${n === 1 ? '' : 's'}`;

/**
 * Administração da lista oficial de nichos, em painel lateral.
 *
 * Fica junto da lista de Associados pelo mesmo motivo das categorias de
 * produto no Catálogo: é ali que alguém percebe que falta um nicho. A aba de
 * sugestões recolhe o que os associados escreveram em "Outro".
 */
export function PainelNichos({ aberto, aoFechar }: Props) {
  const { message } = App.useApp();
  const nichos = useApi<Nicho[]>(['nichos'], '/nichos');
  const sugestoes = useApi<SugestaoNicho[]>(['nichos', 'sugestoes'], '/nichos/sugestoes', undefined, {
    enabled: aberto,
  });

  const [modalAberto, setModalAberto] = useState(false);
  const [emEdicao, setEmEdicao] = useState<Item | null>(null);
  // categoria onde o próximo cadastro entra; nulo = nova categoria
  const [paiNovo, setPaiNovo] = useState<Nicho | null>(null);

  const encaixar = useAcao<{ texto: string; nichoId: string }, { classificados: number }>(
    'post', '/nichos/sugestoes/encaixar', CHAVES,
  );
  const adotar = useAcao<{ texto: string; paiId?: string }, { classificados: number }>(
    'post', '/nichos/sugestoes/adotar', CHAVES,
  );

  const lista = nichos.data ?? [];
  const pendentes = sugestoes.data ?? [];

  function novo(pai: Nicho | null) {
    setEmEdicao(null);
    setPaiNovo(pai);
    setModalAberto(true);
  }

  function editar(item: Item) {
    setEmEdicao(item);
    setPaiNovo(null);
    setModalAberto(true);
  }

  async function concluir(acao: Promise<{ classificados: number }>, texto: string, destino: string) {
    try {
      const r = await acao;
      message.success(`"${texto}" agora é ${destino}: ${contagem(r.classificados)} classificado(s).`);
    } catch (e) {
      message.error(mensagemDeErro(e));
    }
  }

  function acoes(item: Item, pai?: Nicho) {
    const subcategorias = 'subcategorias' in item ? item.subcategorias.length : 0;
    const usados = item.totalAssociados;
    return (
      <AcoesLinha
        key="acoes"
        base="/nichos"
        id={item.id}
        nome={pai ? `${pai.nome} › ${item.nome}` : item.nome}
        invalidar={CHAVES}
        aoEditar={() => editar(item)}
        aviso={
          subcategorias
            ? `Tem ${subcategorias} subcategoria(s) — a exclusão será recusada. Remova-as antes.`
            : usados
              ? `${contagem(usados)} usam este nicho — a exclusão será recusada. Mude o nicho deles antes.`
              : undefined
        }
      />
    );
  }

  const abaLista = (
    <>
      <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>
        Aparecem no cadastro de associado, no perfil do portal e no filtro da lista de Associados.
        Filtrar por uma categoria traz também as subcategorias dela.
      </Typography.Paragraph>
      <List
        loading={nichos.isLoading}
        dataSource={lista}
        locale={{ emptyText: <Empty description="Nenhum nicho cadastrado." /> }}
        renderItem={(c) => (
          <List.Item style={{ display: 'block', paddingInline: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Typography.Text strong>{c.nome}</Typography.Text>{' '}
                <Tag bordered={false}>{contagem(c.totalComSubcategorias)}</Tag>
              </div>
              <Button size="small" type="text" icon={<PlusOutlined />} onClick={() => novo(c)}>
                Subcategoria
              </Button>
              {acoes(c)}
            </div>
            {c.subcategorias.length > 0 && (
              <List
                size="small"
                style={{ marginTop: 4, marginLeft: 16, borderLeft: '2px solid rgba(0,0,0,0.06)' }}
                dataSource={c.subcategorias}
                renderItem={(s) => (
                  <List.Item actions={[acoes(s, c)]} style={{ paddingLeft: 12 }}>
                    <span>
                      {s.nome}{' '}
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {contagem(s.totalAssociados)}
                      </Typography.Text>
                    </span>
                  </List.Item>
                )}
              />
            )}
          </List.Item>
        )}
      />
    </>
  );

  const abaSugestoes = (
    <>
      <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>
        O que os associados escreveram em “Outro”. Encaixe num nicho que já existe, ou adote como
        item novo da lista. Nos dois casos, quem escreveu o texto passa a ser classificado.
      </Typography.Paragraph>
      <List
        loading={sugestoes.isLoading}
        dataSource={pendentes}
        locale={{ emptyText: <Empty description="Nenhuma sugestão pendente." /> }}
        renderItem={(s) => (
          <List.Item style={{ display: 'block', paddingInline: 0 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <div style={{ flex: '1 1 140px', minWidth: 0 }}>
                <Typography.Text strong>“{s.texto}”</Typography.Text>{' '}
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>{contagem(s.total)}</Typography.Text>
              </div>
              <TreeSelect
                size="small"
                style={{ width: 190 }}
                placeholder="Encaixar em…"
                treeData={arvoreDeNichos(lista)}
                showSearch
                treeNodeFilterProp="title"
                treeDefaultExpandAll
                disabled={encaixar.isPending}
                onChange={(id: string, rotulo) => {
                  if (!id) return;
                  void concluir(encaixar.mutateAsync({ texto: s.texto, nichoId: id }), s.texto, String(rotulo));
                }}
              />
              <Dropdown
                trigger={['click']}
                disabled={adotar.isPending}
                menu={{
                  items: [
                    { key: '', label: 'Como categoria nova' },
                    { type: 'divider' },
                    ...lista.map((c) => ({ key: c.id, label: `Como subcategoria de ${c.nome}` })),
                  ],
                  onClick: ({ key }) => {
                    const pai = lista.find((c) => c.id === key);
                    void concluir(
                      adotar.mutateAsync({ texto: s.texto, ...(pai ? { paiId: pai.id } : {}) }),
                      s.texto,
                      pai ? `subcategoria de ${pai.nome}` : 'categoria',
                    );
                  },
                }}
              >
                <Button size="small">
                  Adotar <DownOutlined />
                </Button>
              </Dropdown>
            </div>
          </List.Item>
        )}
      />
    </>
  );

  return (
    <>
      <Drawer
        open={aberto}
        onClose={aoFechar}
        title="Nichos"
        width={520}
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => novo(null)}>
            Nova categoria
          </Button>
        }
      >
        <Tabs
          items={[
            { key: 'lista', label: 'Lista', children: abaLista },
            {
              key: 'sugestoes',
              label: (
                <Space size={6}>
                  Sugestões
                  <Badge count={pendentes.length} size="small" color="#d48806" />
                </Space>
              ),
              children: abaSugestoes,
            },
          ]}
        />
      </Drawer>

      <ModalRecurso<Item>
        aberto={modalAberto}
        registro={emEdicao}
        aoFechar={() => setModalAberto(false)}
        recurso="nicho"
        base="/nichos"
        invalidar={CHAVES}
        paraFormulario={(r) => ({ nome: r.nome, ordem: r.ordem })}
        // a API recusa campos que não conhece: `paiId` só vai no cadastro
        aoEnviar={(v) => (emEdicao || !paiNovo ? v : { ...v, paiId: paiNovo.id })}
      >
        {!emEdicao && (
          <Typography.Paragraph type="secondary" style={{ marginTop: -4 }}>
            {paiNovo ? <>Subcategoria de <strong>{paiNovo.nome}</strong>.</> : 'Categoria nova, no primeiro nível da lista.'}
          </Typography.Paragraph>
        )}
        <Form.Item
          name="nome"
          label="Nome"
          rules={[{ required: true, min: 2, message: 'Informe o nome.' }]}
          extra={emEdicao ? 'Os associados com este nicho passam a exibir o nome novo.' : undefined}
        >
          <Input placeholder={paiNovo ? 'Corrida' : 'Saúde e Bem-estar'} autoFocus />
        </Form.Item>
        <Form.Item name="ordem" label="Ordem" extra="Menor aparece primeiro. Em branco, entra no fim.">
          <InputNumber min={0} style={{ width: 120 }} />
        </Form.Item>
      </ModalRecurso>
    </>
  );
}

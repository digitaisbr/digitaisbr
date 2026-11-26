import { Input, Space, TreeSelect } from 'antd';
import { useApi } from '@/api/hooks';
import type { Nicho } from '@/api/tipos';

const OUTRO = '__outro';

/** Valor do campo: o item escolhido na lista, ou o texto de quem marcou "Outro". */
export interface ValorNicho {
  nichoId: string | null;
  outro?: string;
}

/** Converte o que o associado tem gravado no valor do campo. */
export function nichoDoRegistro(r: { nichoId: string | null; nicho: string | null }): ValorNicho | undefined {
  if (r.nichoId) return { nichoId: r.nichoId };
  // texto sem item da lista: escolheu "Outro", ou é cadastro anterior à lista
  if (r.nicho) return { nichoId: null, outro: r.nicho };
  return undefined;
}

/** Converte o valor do campo no que a API espera. */
export function nichoParaApi(v: ValorNicho | undefined): { nichoId: string | null; nicho: string | null } {
  if (!v) return { nichoId: null, nicho: null };
  if (v.nichoId) return { nichoId: v.nichoId, nicho: null };
  return { nichoId: null, nicho: v.outro?.trim() || null };
}

/** Opções da lista em árvore, também usadas fora do formulário (encaixe de sugestões). */
export function arvoreDeNichos(nichos: Nicho[]) {
  return nichos.map((c) => ({
    value: c.id,
    title: c.nome,
    children: c.subcategorias.map((s) => ({ value: s.id, title: s.nome })),
  }));
}

interface Props {
  value?: ValorNicho;
  onChange?: (v: ValorNicho | undefined) => void;
}

/**
 * Escolha do nicho na lista oficial, em categoria e subcategoria.
 *
 * Quem não se encontra na lista marca "Outro" e escreve. O texto não some:
 * vira sugestão no painel de Nichos, onde a associação o encaixa num item
 * existente ou o adota como item novo.
 */
export function CampoNicho({ value, onChange }: Props) {
  const nichos = useApi<Nicho[]>(['nichos'], '/nichos');

  const escolhido = value?.nichoId ?? (value && value.outro !== undefined ? OUTRO : undefined);

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={8}>
      <TreeSelect
        value={escolhido}
        loading={nichos.isLoading}
        treeData={[
          ...arvoreDeNichos(nichos.data ?? []),
          { value: OUTRO, title: 'Outro (não está na lista)' },
        ]}
        placeholder="Escolha o nicho"
        allowClear
        showSearch
        treeNodeFilterProp="title"
        // recolhida, a lista cabe inteira e o "Outro" aparece sem rolar;
        // a busca abre as categorias onde encontrou
        listHeight={320}
        onChange={(v?: string) => {
          if (!v) onChange?.(undefined);
          else if (v === OUTRO) onChange?.({ nichoId: null, outro: value?.outro ?? '' });
          else onChange?.({ nichoId: v });
        }}
      />
      {escolhido === OUTRO && (
        <Input
          value={value?.outro}
          onChange={(e) => onChange?.({ nichoId: null, outro: e.target.value })}
          placeholder="Qual é o seu nicho?"
          maxLength={60}
          autoFocus={!value?.outro}
        />
      )}
    </Space>
  );
}

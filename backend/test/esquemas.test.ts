import { describe, expect, it } from 'vitest';
import { lerDetalhe, lerEntrega } from '../src/portal/esquemas.js';

// Os dois formatos foram vistos no portal real em 06/12:
// pelo navegador, o padrão; para o coletor, o alternativo, com campos renomeados e um campo novo.

const formatoPadrao = {
  codigo_rastreio: 'RCGD5VDYPOFB',
  nota_fiscal: '620779',
  pedido_cliente: 'PED-840849',
  destinatario: { nome: 'Atacado Monteiro Ltda.', cidade: 'Rio de Janeiro', uf: 'RJ' },
  origem: { cidade: 'Goiânia', uf: 'GO' },
  peso_kg: 10.14,
  volumes: 25,
  valor_mercadoria: 25212.1,
  valor_frete: 764.47,
  status: 'em_rota_entrega',
  previsao_entrega: '2026-12-13',
  entregue_em: null,
  criado_em: '2026-12-06T10:44:01-03:00',
  atualizado_em: '2026-12-06T11:48:56-03:00',
  ultima_ocorrencia: null,
  canal_venda: 'televendas',
};

const formatoAlternativo = {
  codigo_rastreio: 'RCEZWAJIKRZ2',
  nota_fiscal: '800945',
  pedido_cliente: 'PED-373258',
  destinatario: { cidade: 'Vila Velha', uf: 'ES', razao_social: 'Comercial Nunes EIRELI' },
  origem: { cidade: 'Contagem', uf: 'MG' },
  peso_kg: 633.67,
  volumes: 29,
  valor_mercadoria: 39489.04,
  valor_frete: 1691.61,
  status: 'entregue',
  entregue_em: '2026-11-04T11:52:12-03:00',
  criado_em: '2026-11-01T11:57:47-03:00',
  atualizado_em: '2026-11-04T11:52:12-03:00',
  ultima_ocorrencia: {
    tipo: 'entrega_realizada',
    descricao: 'Entrega realizada com sucesso',
    local: 'Vila Velha/ES',
    ocorrido_em: '2026-11-04T11:52:12-03:00',
  },
  canal_venda: 'marketplace',
  previsao: '2026-11-08',
};

function lerComSucesso(item: unknown) {
  const leitura = lerEntrega(item);
  if (!leitura.sucesso) throw new Error(`Rejeitada: ${leitura.problemas.join(', ')}`);
  return leitura.dados;
}

describe('lerEntrega', () => {
  it('lê o formato padrão e guarda o campo novo na resposta original', () => {
    const entrega = lerComSucesso(formatoPadrao);

    expect(entrega.destinatario.nome).toBe('Atacado Monteiro Ltda.');
    expect(entrega.previsao_entrega).toBe('2026-12-13');
    expect(entrega.dados_portal).toMatchObject({ canal_venda: 'televendas' });
  });

  it('traduz o formato alternativo (razao_social → nome, previsao → previsao_entrega)', () => {
    const entrega = lerComSucesso(formatoAlternativo);

    expect(entrega.destinatario.nome).toBe('Comercial Nunes EIRELI');
    expect(entrega.previsao_entrega).toBe('2026-11-08');
    expect(entrega.dados_portal).toEqual(formatoAlternativo);
  });

  it('um campo não essencial ausente ou com tipo inesperado vira vazio, sem rejeitar a entrega', () => {
    const { nota_fiscal: _semNota, ...semNota } = formatoPadrao;
    const entrega = lerComSucesso({ ...semNota, peso_kg: '10,14', destinatario: 'texto' });

    expect(entrega.nota_fiscal).toBeNull();
    expect(entrega.peso_kg).toBeNull();
    expect(entrega.destinatario).toEqual({ nome: null, cidade: null, uf: null });
  });

  it('rejeita a entrega sem o que o sistema precisa: código, status e datas', () => {
    const { atualizado_em: _semData, ...semData } = formatoPadrao;
    const leitura = lerEntrega({ ...semData, status: '' });

    expect(leitura).toEqual({ sucesso: false, problemas: ['status', 'atualizado_em'] });
  });
});

describe('lerDetalhe', () => {
  it('separa o histórico e não o repete na resposta original guardada', () => {
    const ocorrencias = [
      {
        tipo: 'entrega_registrada',
        descricao: 'Entrega registrada no sistema da transportadora',
        local: 'Unidade Goiânia/GO',
        ocorrido_em: '2026-12-06T10:44:01-03:00',
      },
    ];
    const leitura = lerDetalhe({ ...formatoAlternativo, ocorrencias });

    expect(leitura.sucesso && leitura.dados.ocorrencias).toHaveLength(1);
    expect(leitura.sucesso && leitura.dados.destinatario.nome).toBe('Comercial Nunes EIRELI');
    expect(leitura.sucesso && 'ocorrencias' in leitura.dados.dados_portal).toBe(false);
  });

  it('rejeita o detalhe sem histórico', () => {
    expect(lerDetalhe(formatoPadrao).sucesso).toBe(false);
  });
});

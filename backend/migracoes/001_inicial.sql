-- Estrutura inicial: entregas, histórico de ocorrências e estado da sincronização.

-- Uma linha por entrega. O código de rastreio é a chave que impede duplicidade.
-- criado_em e atualizado_em guardam as datas como o portal informa;
-- sincronizado_em é quando a nossa base gravou a linha pela última vez.
CREATE TABLE entregas (
  codigo_rastreio      text PRIMARY KEY,
  nota_fiscal          text,
  pedido_cliente       text,
  destinatario_nome    text,
  destinatario_cidade  text,
  destinatario_uf      text,
  origem_cidade        text,
  origem_uf            text,
  peso_kg              numeric(12, 3),
  volumes              integer,
  valor_mercadoria     numeric(14, 2),
  valor_frete          numeric(14, 2),
  status               text NOT NULL,
  previsao_entrega     date,
  entregue_em          timestamptz,
  criado_em            timestamptz NOT NULL,
  atualizado_em        timestamptz NOT NULL,
  ultima_ocorrencia    jsonb,
  -- Resposta original do portal: campos novos ficam guardados aqui sem quebrar nada.
  dados_portal         jsonb NOT NULL,
  -- atualizado_em da entrega quando o histórico foi buscado pela última vez.
  -- Nulo ou menor que atualizado_em = o histórico precisa ser buscado de novo.
  historico_versao     timestamptz,
  sincronizado_em      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX entregas_status_idx ON entregas (status);
CREATE INDEX entregas_atualizado_em_idx ON entregas (atualizado_em DESC);

-- Histórico de cada entrega. O portal não dá id às ocorrências,
-- então o histórico de uma entrega é sempre regravado inteiro.
CREATE TABLE ocorrencias (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo_rastreio  text NOT NULL REFERENCES entregas (codigo_rastreio) ON DELETE CASCADE,
  ordem            integer NOT NULL,
  tipo             text NOT NULL,
  descricao        text,
  local            text,
  ocorrido_em      timestamptz NOT NULL,
  dados_portal     jsonb NOT NULL,
  UNIQUE (codigo_rastreio, ordem)
);

-- Marcadores da sincronização, como o cursor de "atualizado desde".
CREATE TABLE estado_sincronizacao (
  chave          text PRIMARY KEY,
  valor          text NOT NULL,
  atualizado_em  timestamptz NOT NULL DEFAULT now()
);

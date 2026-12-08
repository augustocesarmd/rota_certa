import { useParams } from 'react-router';
import { POR_PAGINA, useEntregas, useResumo } from '../api/consultas';
import { BarraSuperior } from '../componentes/BarraSuperior';
import { CampoBusca } from '../componentes/CampoBusca';
import { CartaoEntrega } from '../componentes/CartaoEntrega';
import { CartaoResumo } from '../componentes/CartaoResumo';
import { FichasStatus } from '../componentes/FichasStatus';
import { PainelDetalhe } from '../componentes/PainelDetalhe';
import { Paginacao } from '../componentes/Paginacao';
import { ProgressoHistoricos } from '../componentes/ProgressoHistoricos';
import { TabelaEntregas } from '../componentes/TabelaEntregas';
import { useAbrirEntrega } from '../hooks/use-abrir-entrega';
import { useAgora } from '../hooks/use-agora';
import { useDestaque } from '../hooks/use-destaque';
import { usePrevisaoHistoricos } from '../hooks/use-previsao';
import { useFiltros } from '../hooks/use-filtros';
import { formatarNumero } from '../util/formatar';
import { STATUS_EM_ANDAMENTO } from '../util/status';

/** Tela única: resumo no topo, filtros, lista e, quando há código na URL, o painel de detalhe. */
export function PaginaEntregas() {
  const { codigo } = useParams();
  const { filtro, alterar, limpar, filtrosAtivos } = useFiltros();
  const { caminhoDa, abrir, fechar } = useAbrirEntrega();
  const agora = useAgora(15_000);

  const entregas = useEntregas(filtro);
  const resumo = useResumo();
  const destacados = useDestaque(
    entregas.data?.itens,
    JSON.stringify(filtro),
    entregas.isPlaceholderData,
  );

  const semConexao = (entregas.isError || resumo.isError) && !entregas.isPending;
  const itens = entregas.data?.itens ?? [];

  return (
    <div className="min-h-dvh">
      <BarraSuperior
        ultimaSincronizacao={resumo.data?.ultima_sincronizacao ?? null}
        ultimaGravacao={resumo.data?.ultima_gravacao ?? null}
      />

      {(entregas.isError || resumo.isError) && (
        <p role="alert" className="bg-sinal-tinta px-4 py-2 text-center text-sm text-sinal-texto">
          Sem conexão com o servidor. Tentando de novo…
        </p>
      )}

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 md:px-6">
        <section aria-label="Resumo" className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {resumo.data ? (
            <CartoesResumo
              resumo={resumo.data}
              lidoEm={resumo.dataUpdatedAt}
              aoFiltrar={(status) => alterar({ status })}
            />
          ) : (
            <EsqueletoResumo />
          )}
        </section>

        <section aria-label="Entregas" className="rounded-cartao bg-white shadow-cartao">
          <div className="space-y-3 p-4">
            <CampoBusca valor={filtro.busca} aoMudar={(busca) => alterar({ busca })} />
            {resumo.data && (
              <FichasStatus
                contagens={resumo.data.por_status}
                total={resumo.data.total}
                selecionado={filtro.status}
                aoSelecionar={(status) => alterar({ status })}
              />
            )}
          </div>

          {entregas.isPending ? (
            <EsqueletoLista />
          ) : itens.length === 0 && (entregas.data?.total ?? 0) > 0 ? (
            <PaginaInexistente
              pagina={filtro.pagina}
              totalPaginas={entregas.data?.total_paginas ?? 1}
              aoVoltar={() => alterar({ pagina: 1 })}
            />
          ) : itens.length === 0 ? (
            <ListaVazia filtrosAtivos={filtrosAtivos} aoLimpar={limpar} semConexao={semConexao} />
          ) : (
            <>
              <TabelaEntregas
                itens={itens}
                destacados={destacados}
                codigoAberto={codigo}
                agora={agora}
                caminhoDa={caminhoDa}
                aoAbrir={abrir}
              />
              <ul className="space-y-3 p-3 md:hidden">
                {itens.map((item) => (
                  <CartaoEntrega
                    key={item.codigo_rastreio}
                    item={item}
                    destacada={destacados.has(item.codigo_rastreio)}
                    agora={agora}
                    caminho={caminhoDa(item.codigo_rastreio)}
                  />
                ))}
              </ul>
            </>
          )}

          {entregas.data && entregas.data.total > 0 && itens.length > 0 && (
            <Paginacao
              pagina={entregas.data.pagina}
              totalPaginas={entregas.data.total_paginas}
              total={entregas.data.total}
              porPagina={POR_PAGINA}
              aoMudar={(pagina) => alterar({ pagina })}
            />
          )}
        </section>
      </main>

      {codigo && <PainelDetalhe key={codigo} codigo={codigo} aoFechar={fechar} />}
    </div>
  );
}

function CartoesResumo({
  resumo,
  lidoEm,
  aoFiltrar,
}: {
  resumo: NonNullable<ReturnType<typeof useResumo>['data']>;
  lidoEm: number;
  aoFiltrar: (status: string) => void;
}) {
  const previsao = usePrevisaoHistoricos(resumo.historicos_pendentes, lidoEm);
  const emAndamento = STATUS_EM_ANDAMENTO.reduce(
    (soma, status) => soma + (resumo.por_status[status] ?? 0),
    0,
  );
  const comOcorrencia = resumo.por_status.ocorrencia ?? 0;
  const buscados = resumo.total - resumo.historicos_pendentes;

  return (
    <>
      <CartaoResumo
        titulo="Total"
        valor={formatarNumero(resumo.total)}
        legenda="entregas sincronizadas"
        aoClicar={() => aoFiltrar('')}
      />
      <CartaoResumo
        titulo="Em andamento"
        valor={formatarNumero(emAndamento)}
        legenda="ainda não finalizadas"
      />
      <CartaoResumo
        titulo="Com ocorrência"
        valor={formatarNumero(comOcorrencia)}
        legenda="precisam de atenção"
        alerta={comOcorrencia > 0}
        aoClicar={() => aoFiltrar('ocorrencia')}
      />
      <CartaoResumo titulo="Históricos buscados" valor={formatarNumero(buscados)}>
        <ProgressoHistoricos buscados={buscados} total={resumo.total} previsao={previsao} />
      </CartaoResumo>
    </>
  );
}

function EsqueletoResumo() {
  return (
    <>
      {[1, 2, 3, 4].map((n) => (
        <div key={n} className="h-28 animate-pulse rounded-cartao bg-white shadow-cartao" />
      ))}
    </>
  );
}

function EsqueletoLista() {
  return (
    <div className="animate-pulse space-y-3 p-4" aria-busy="true" aria-label="Carregando entregas">
      {Array.from({ length: 8 }, (_, n) => (
        <div key={n} className="h-12 rounded-controle bg-fundo" />
      ))}
    </div>
  );
}

/** O endereço pede uma página além da última (ex.: ?pagina=500): há entregas, só não nesta página. */
function PaginaInexistente({
  pagina,
  totalPaginas,
  aoVoltar,
}: {
  pagina: number;
  totalPaginas: number;
  aoVoltar: () => void;
}) {
  return (
    <div className="space-y-3 p-8 text-center">
      <p>
        A página {pagina} não existe: a lista tem {totalPaginas}{' '}
        {totalPaginas === 1 ? 'página' : 'páginas'}.
      </p>
      <button
        type="button"
        onClick={aoVoltar}
        className="min-h-11 rounded-controle bg-petroleo px-4 text-white hover:bg-petroleo-claro"
      >
        Voltar para a primeira página
      </button>
    </div>
  );
}

function ListaVazia({
  filtrosAtivos,
  aoLimpar,
  semConexao,
}: {
  filtrosAtivos: boolean;
  aoLimpar: () => void;
  semConexao: boolean;
}) {
  if (filtrosAtivos) {
    return (
      <div className="space-y-3 p-8 text-center">
        <p>Nenhuma entrega encontrada para estes filtros.</p>
        <button
          type="button"
          onClick={aoLimpar}
          className="min-h-11 rounded-controle bg-petroleo px-4 text-white hover:bg-petroleo-claro"
        >
          Limpar filtros
        </button>
      </div>
    );
  }
  return (
    <p className="p-8 text-center text-asfalto-medio">
      {semConexao
        ? 'Não foi possível carregar as entregas.'
        : 'Nenhuma entrega ainda. O coletor está fazendo a carga inicial; as entregas aparecem aqui em instantes.'}
    </p>
  );
}

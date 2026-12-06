import { ArrowLeft, X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { ErroApi } from '../api/cliente';
import { useEntrega } from '../api/consultas';
import type { DetalheEntrega, Ocorrencia } from '../api/esquemas';
import {
  formatarCidadeUf,
  formatarDataHora,
  formatarDiaDoPortal,
  formatarMoeda,
  formatarNumero,
  formatarPeso,
} from '../util/formatar';
import { EtiquetaStatus } from './EtiquetaStatus';
import { LinhaDoTempo } from './LinhaDoTempo';

interface Propriedades {
  codigo: string;
  aoFechar: () => void;
}

/**
 * Detalhe da entrega. Usa o <dialog> nativo: ele já prende o foco, fecha com Esc
 * e devolve o foco ao elemento que o abriu. A lista continua visível atrás.
 */
export function PainelDetalhe({ codigo, aoFechar }: Propriedades) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const consulta = useEntrega(codigo);

  useEffect(() => {
    const elemento = dialogo.current;
    if (elemento && !elemento.open) elemento.showModal();
  }, []);

  return (
    <dialog
      ref={dialogo}
      aria-label={`Entrega ${codigo}`}
      onClose={aoFechar}
      // O clique no fundo escurecido chega ao próprio <dialog> (o conteúdo fica na <div> interna).
      onClick={(evento) => evento.target === evento.currentTarget && dialogo.current?.close()}
      className="m-0 mr-0 ml-auto h-dvh max-h-none w-full max-w-none bg-transparent p-0 backdrop:bg-asfalto/30 md:w-[480px]"
    >
      <div className="flex h-full flex-col bg-white shadow-xl">
        <div className="flex items-center gap-2 border-b border-linha px-4 py-3">
          <button
            type="button"
            onClick={() => dialogo.current?.close()}
            aria-label="Voltar para a lista"
            className="flex min-h-11 min-w-11 items-center justify-center rounded-controle hover:bg-petroleo-tinta md:hidden"
          >
            <ArrowLeft className="size-5" aria-hidden="true" />
          </button>
          <h2 className="flex-1 font-mono text-lg font-medium break-all">{codigo}</h2>
          <button
            type="button"
            onClick={() => dialogo.current?.close()}
            aria-label="Fechar detalhe"
            className="hidden min-h-11 min-w-11 items-center justify-center rounded-controle hover:bg-petroleo-tinta md:flex"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-4">
          {consulta.data ? (
            <Conteudo entrega={consulta.data} />
          ) : consulta.isError ? (
            <MensagemDeErro erro={consulta.error} />
          ) : (
            <EsqueletoDetalhe />
          )}
        </div>
      </div>
    </dialog>
  );
}

function MensagemDeErro({ erro }: { erro: Error }) {
  const naoEncontrada = erro instanceof ErroApi && erro.status === 404;
  return (
    <p role="alert" className="rounded-controle bg-rose-50 p-4 text-rose-800">
      {naoEncontrada
        ? 'Entrega não encontrada.'
        : 'Não foi possível carregar esta entrega. Tentando de novo…'}
    </p>
  );
}

function EsqueletoDetalhe() {
  return (
    <div className="animate-pulse space-y-4" aria-busy="true" aria-label="Carregando entrega">
      {[1, 2, 3, 4].map((n) => (
        <div key={n} className="h-16 rounded-controle bg-fundo" />
      ))}
    </div>
  );
}

function Conteudo({ entrega }: { entrega: DetalheEntrega }) {
  const ocorrencias = ocorrenciasParaMostrar(entrega);
  const outrosCampos = Object.entries(entrega.outros_campos);

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <EtiquetaStatus status={entrega.status} />
        <span className="text-xs text-asfalto-medio">
          Atualizada em {formatarDataHora(entrega.atualizado_em)}
        </span>
      </div>

      <Secao titulo="Resumo">
        <Campo rotulo="Previsão de entrega" valor={formatarDiaDoPortal(entrega.previsao_entrega)} />
        {entrega.entregue_em && (
          <Campo rotulo="Entregue em" valor={formatarDataHora(entrega.entregue_em)} />
        )}
      </Secao>

      <Secao titulo="Rota">
        <Campo rotulo="Origem" valor={formatarCidadeUf(entrega.origem_cidade, entrega.origem_uf)} />
        <Campo
          rotulo="Destinatário"
          valor={`${entrega.destinatario_nome ?? '—'} · ${formatarCidadeUf(entrega.destinatario_cidade, entrega.destinatario_uf)}`}
        />
      </Secao>

      <Secao titulo="Carga">
        <Campo rotulo="Peso" valor={formatarPeso(entrega.peso_kg)} />
        <Campo
          rotulo="Volumes"
          valor={entrega.volumes === null ? '—' : formatarNumero(entrega.volumes)}
        />
        <Campo rotulo="Valor da mercadoria" valor={formatarMoeda(entrega.valor_mercadoria)} />
        <Campo rotulo="Valor do frete" valor={formatarMoeda(entrega.valor_frete)} />
      </Secao>

      <Secao titulo="Documentos">
        <Campo rotulo="Nota fiscal" valor={entrega.nota_fiscal ?? '—'} mono />
        <Campo rotulo="Pedido do cliente" valor={entrega.pedido_cliente ?? '—'} mono />
      </Secao>

      <section aria-labelledby="titulo-historico">
        <h3 id="titulo-historico" className="mb-3 text-base font-semibold">
          Histórico
        </h3>
        {entrega.historico_pendente && (
          <p className="mb-3 rounded-controle bg-sinal-tinta p-3 text-xs text-sinal-texto">
            Buscando o histórico no portal… ele aparece aqui em instantes.
          </p>
        )}
        {ocorrencias.length > 0 ? (
          <LinhaDoTempo ocorrencias={ocorrencias} />
        ) : (
          <p className="text-asfalto-medio">Nenhuma ocorrência registrada.</p>
        )}
      </section>

      {outrosCampos.length > 0 && (
        <Secao titulo="Outras informações do portal">
          {outrosCampos.map(([chave, valor]) => (
            <Campo key={chave} rotulo={chave} valor={textoDoValor(valor)} mono />
          ))}
        </Secao>
      )}

      <p className="border-t border-linha pt-4 text-xs text-asfalto-medio">
        Registrada em {formatarDataHora(entrega.criado_em)} · atualizada em{' '}
        {formatarDataHora(entrega.atualizado_em)}
      </p>
    </>
  );
}

/** Enquanto o histórico completo não chegou, mostra a última ocorrência que o portal informou. */
function ocorrenciasParaMostrar(entrega: DetalheEntrega): Ocorrencia[] {
  if (entrega.ocorrencias.length > 0) return entrega.ocorrencias;
  const ultima = entrega.ultima_ocorrencia;
  if (ultima?.ocorrido_em && (ultima.descricao || ultima.tipo)) {
    return [
      {
        tipo: ultima.tipo ?? '',
        descricao: ultima.descricao ?? null,
        local: ultima.local ?? null,
        ocorrido_em: ultima.ocorrido_em,
      },
    ];
  }
  return [];
}

function textoDoValor(valor: unknown): string {
  return typeof valor === 'string' ? valor : JSON.stringify(valor);
}

function Secao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-base font-semibold">{titulo}</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">{children}</dl>
    </section>
  );
}

function Campo({ rotulo, valor, mono }: { rotulo: string; valor: string; mono?: boolean }) {
  return (
    <>
      <dt className="text-asfalto-medio">{rotulo}</dt>
      <dd className={`text-right break-words ${mono ? 'font-mono text-[13px] font-medium' : ''}`}>
        {valor}
      </dd>
    </>
  );
}

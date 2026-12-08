import type { Banco } from '../db/conexao.js';
import {
  CHAVE_DO_CURSOR,
  gravarEstado,
  lerEstado,
  salvarEntregas,
} from '../db/repositorio-entregas.js';
import { logger } from '../logger.js';
import { listarEntregas } from '../portal/api-portal.js';
import type { ClientePortal } from '../portal/cliente-http.js';

// Sincronização da lista de entregas. A carga inicial é só a primeira sincronização (sem cursor).
//
// Por que ordenar por "atualizadas recentemente" (-atualizado_em):
// uma entrega que muda durante a paginação sobe para o topo da lista, já lido.
// As que estavam depois dela descem uma posição: no pior caso uma aparece de novo
// (o upsert resolve), mas nenhuma é pulada. A que subiu fica para o próximo ciclo.

const ITENS_POR_PAGINA = 50;

export interface ResultadoSincronizacao {
  entregasRecebidas: number;
  paginas: number;
  cargaInicial: boolean;
}

export const INTERVALO_RELEITURA_COMPLETA_MS = 60 * 60_000;
/** Com mais históricos que isto na fila, a releitura espera: a base ainda está sendo montada. */
export const FILA_MAXIMA_PARA_RELEITURA = 20;

/**
 * Decide se este ciclo lê a lista inteira. Logo depois de uma carga do zero os dados acabaram
 * de chegar e a releitura não acharia nada, mas gastaria ~1 requisição por página, tirando
 * tempo dos históricos. Por isso ela espera a fila de históricos baixar.
 */
export function precisaReleituraCompleta(
  msDesdeAUltima: number,
  historicosPendentes: number,
): boolean {
  return (
    msDesdeAUltima >= INTERVALO_RELEITURA_COMPLETA_MS &&
    historicosPendentes <= FILA_MAXIMA_PARA_RELEITURA
  );
}

export interface OpcoesSincronizacao {
  /**
   * Lê a lista inteira, ignorando o cursor. Rede de segurança contra uma atualização perdida
   * (ex.: o portal alterou uma entrega sem mexer em `atualizado_em`). O cursor não anda para trás.
   */
  completa?: boolean;
}

export async function sincronizarLista(
  banco: Banco,
  cliente: ClientePortal,
  opcoes: OpcoesSincronizacao = {},
): Promise<ResultadoSincronizacao> {
  const cursor = await lerEstado(banco, CHAVE_DO_CURSOR);
  const cargaInicial = cursor === null;
  const desde = opcoes.completa ? null : cursor;
  // O novo cursor é a entrega mais recente vista no início da leitura: tudo o que mudar
  // depois dela tem `atualizado_em` maior e entra no próximo ciclo.
  let novoCursor = cursor;
  let entregasRecebidas = 0;
  let pagina = 1;
  let totalPaginas = 1;

  while (pagina <= totalPaginas) {
    const resposta = await listarEntregas(
      cliente,
      {
        pagina,
        porPagina: ITENS_POR_PAGINA,
        ordenar: '-atualizado_em',
        ...(desde ? { atualizadoDesde: desde } : {}),
      },
      'sincronizacao',
    );
    await salvarEntregas(banco, resposta.entregas);

    if (pagina === 1 && resposta.entregas[0]) {
      novoCursor = maisRecente(novoCursor, resposta.entregas[0].atualizado_em);
    }
    entregasRecebidas += resposta.entregas.length;
    // O total de páginas pode mudar enquanto lemos; vale sempre o da resposta mais recente.
    totalPaginas = resposta.totalPaginas;
    if (cargaInicial) {
      logger.info(
        { entregasNaBase: entregasRecebidas },
        `Carga inicial: página ${pagina} de ${totalPaginas} lida e gravada`,
      );
    }
    pagina += 1;
  }

  // O cursor só avança depois de ler tudo: se algo falhar no meio, o ciclo seguinte refaz.
  if (novoCursor) await gravarEstado(banco, CHAVE_DO_CURSOR, novoCursor);
  return { entregasRecebidas, paginas: pagina - 1, cargaInicial };
}

/** O cursor nunca anda para trás. */
function maisRecente(atual: string | null, candidato: string): string {
  if (atual === null) return candidato;
  return Date.parse(candidato) > Date.parse(atual) ? candidato : atual;
}

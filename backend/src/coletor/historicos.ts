import type { Banco } from '../db/conexao.js';
import {
  listarPendentesDeHistorico,
  marcarHistoricoComoBuscado,
  salvarHistorico,
} from '../db/repositorio-entregas.js';
import { logger } from '../logger.js';
import { buscarDetalhe } from '../portal/api-portal.js';
import type { ClientePortal } from '../portal/cliente-http.js';
import { ErroPortal, ErroTemporario } from '../portal/erros.js';

// Fase 2: busca o histórico das entregas da fila, uma de cada vez,
// no ritmo que o limitador permitir (o histórico tem a menor prioridade).

// Lote pequeno: um pedido de prioridade (detalhe aberto na tela) espera, no máximo, o lote atual.
const TAMANHO_DO_LOTE = 3;

/** Processa um lote da fila de históricos. Devolve quantas entregas foram processadas. */
export async function processarLoteDeHistoricos(
  banco: Banco,
  cliente: ClientePortal,
  sinal?: AbortSignal,
): Promise<number> {
  const codigos = await listarPendentesDeHistorico(banco, TAMANHO_DO_LOTE);
  let processadas = 0;

  for (const codigo of codigos) {
    if (sinal?.aborted) break;
    await buscarHistorico(banco, cliente, codigo);
    processadas += 1;
  }
  return processadas;
}

async function buscarHistorico(
  banco: Banco,
  cliente: ClientePortal,
  codigo: string,
): Promise<void> {
  try {
    const detalhe = await buscarDetalhe(cliente, codigo, 'historico');
    await salvarHistorico(banco, detalhe);
    logger.debug({ codigo, ocorrencias: detalhe.ocorrencias.length }, 'Histórico atualizado');
  } catch (erro) {
    // Falha passageira: a entrega continua na fila e volta num próximo lote.
    if (erro instanceof ErroTemporario) throw erro;
    // Erro definitivo (ex.: 404): registra e tira da fila, para não pedir de novo para sempre.
    if (erro instanceof ErroPortal) {
      logger.error({ codigo, status: erro.status, err: erro }, 'Histórico indisponível no portal');
      await marcarHistoricoComoBuscado(banco, codigo);
      return;
    }
    throw erro;
  }
}

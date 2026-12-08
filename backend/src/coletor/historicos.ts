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
// A fila é consultada de novo antes de cada entrega: um pedido de prioridade (detalhe aberto
// na tela) é atendido na requisição seguinte. A consulta é local e custa quase nada.

/** Busca o histórico da próxima entrega da fila. Devolve false se a fila estiver vazia. */
export async function processarProximoHistorico(
  banco: Banco,
  cliente: ClientePortal,
): Promise<boolean> {
  const [codigo] = await listarPendentesDeHistorico(banco, 1);
  if (!codigo) return false;
  await buscarHistorico(banco, cliente, codigo);
  return true;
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
      logger.error(
        { codigo, status: erro.status, err: erro },
        'Histórico indisponível no portal (erro definitivo): a entrega sai da fila para não ser pedida de novo',
      );
      await marcarHistoricoComoBuscado(banco, codigo);
      return;
    }
    throw erro;
  }
}

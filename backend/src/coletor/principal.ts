import { lerConfigPortal } from '../config.js';
import { criarBanco, type Banco } from '../db/conexao.js';
import { resumirBase } from '../db/repositorio-entregas.js';
import { logger } from '../logger.js';
import { ClientePortal, OPCOES_PADRAO_CLIENTE } from '../portal/cliente-http.js';
import { ErroCredenciaisRecusadas, ErroPortal, ErroTemporario } from '../portal/erros.js';
import { Limitador } from '../portal/limitador.js';
import { Sessao } from '../portal/sessao.js';
import { esperar } from '../util/esperar.js';
import { VigiaDoAcesso } from './acesso.js';
import { processarLoteDeHistoricos } from './historicos.js';
import { sincronizarLista } from './sincronizacao.js';

// Ponto de entrada do coletor: dois laços independentes rodando ao mesmo tempo.
// - sincronização da lista a cada 30 segundos (prioridade no limitador);
// - fila de históricos sem parar, com as fichas que sobrarem.
// Uma falha num ciclo é registrada e o laço continua: o coletor não cai por causa do portal.
// Exceção: se o acesso ao portal acabou ou as credenciais foram recusadas, o coletor para
// sozinho, porque insistir só repetiria o erro.
// A cada hora a sincronização lê a lista inteira (sem cursor), como rede de segurança.

const INTERVALO_SINCRONIZACAO_MS = 30_000;
const PAUSA_SEM_HISTORICOS_MS = 5_000;
const PAUSA_APOS_ERRO_MS = 10_000;
const PRAZO_DESLIGAMENTO_MS = 8_000;
const INTERVALO_RELEITURA_COMPLETA_MS = 60 * 60_000;

/** Para o coletor inteiro: aciona o mesmo sinal usado no desligamento. */
interface Parada {
  parar(motivo: string): void;
}

async function cicloDeSincronizacao(
  banco: Banco,
  cliente: ClientePortal,
  vigia: VigiaDoAcesso,
  parada: Parada,
  sinal: AbortSignal,
) {
  let ultimaReleituraCompleta = Date.now();
  while (!sinal.aborted) {
    const inicio = Date.now();
    try {
      if (await vigia.encerrou()) {
        parada.parar('O acesso ao portal terminou; o coletor foi encerrado');
        return;
      }
      const completa = inicio - ultimaReleituraCompleta >= INTERVALO_RELEITURA_COMPLETA_MS;
      const resultado = await sincronizarLista(banco, cliente, { completa });
      if (completa) ultimaReleituraCompleta = inicio;
      const resumo = await resumirBase(banco);
      logger.info(
        {
          recebidas: resultado.entregasRecebidas,
          totalNaBase: resumo.entregas,
          historicosPendentes: resumo.historicosPendentes,
          duracaoMs: Date.now() - inicio,
        },
        resultado.cargaInicial
          ? 'Carga inicial concluída'
          : completa
            ? 'Releitura completa concluída'
            : 'Sincronização concluída',
      );
    } catch (erro) {
      if (erro instanceof ErroCredenciaisRecusadas) {
        parada.parar('Portal recusou as credenciais; o coletor foi encerrado');
        return;
      }
      vigia.suspeitar();
      registrarFalha(erro, 'Sincronização falhou; tentando de novo no próximo ciclo');
    }
    await esperar(INTERVALO_SINCRONIZACAO_MS, sinal);
  }
}

async function cicloDeHistoricos(
  banco: Banco,
  cliente: ClientePortal,
  parada: Parada,
  sinal: AbortSignal,
) {
  while (!sinal.aborted) {
    try {
      const processadas = await processarLoteDeHistoricos(banco, cliente, sinal);
      if (processadas > 0) {
        const resumo = await resumirBase(banco);
        logger.info(
          { processadas, pendentes: resumo.historicosPendentes },
          'Históricos atualizados',
        );
      } else {
        await esperar(PAUSA_SEM_HISTORICOS_MS, sinal);
      }
    } catch (erro) {
      if (erro instanceof ErroCredenciaisRecusadas) {
        parada.parar('Portal recusou as credenciais; o coletor foi encerrado');
        return;
      }
      registrarFalha(erro, 'Busca de históricos falhou; tentando de novo em instantes');
      await esperar(PAUSA_APOS_ERRO_MS, sinal);
    }
  }
}

function registrarFalha(erro: unknown, mensagem: string): void {
  if (erro instanceof ErroTemporario) logger.warn({ motivo: erro.message }, mensagem);
  else if (erro instanceof ErroPortal) logger.error({ status: erro.status, err: erro }, mensagem);
  else logger.error({ err: erro }, mensagem);
}

async function iniciarColetor(): Promise<void> {
  const config = lerConfigPortal();
  const banco = criarBanco();
  const sessao = new Sessao({
    baseUrl: config.PORTAL_URL,
    login: config.PORTAL_LOGIN,
    senha: config.PORTAL_SENHA,
    timeoutMs: OPCOES_PADRAO_CLIENTE.timeoutMs,
  });
  const cliente = new ClientePortal(
    { baseUrl: config.PORTAL_URL, ...OPCOES_PADRAO_CLIENTE },
    sessao,
    new Limitador(),
  );

  // Desligamento limpo (docker compose down / Ctrl+C): termina os ciclos e fecha o banco.
  const desligamento = new AbortController();
  for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(sinal, () => {
      logger.info('Desligando o coletor...');
      desligamento.abort();
      // Se uma requisição estiver presa numa espera longa, não segura o desligamento.
      setTimeout(() => process.exit(0), PRAZO_DESLIGAMENTO_MS).unref();
    });
  }

  const parada: Parada = {
    parar(motivo) {
      logger.warn(motivo);
      desligamento.abort();
    },
  };

  logger.info({ portal: config.PORTAL_URL }, 'Coletor iniciado');
  await Promise.all([
    cicloDeSincronizacao(banco, cliente, new VigiaDoAcesso(cliente), parada, desligamento.signal),
    cicloDeHistoricos(banco, cliente, parada, desligamento.signal),
  ]);
  await banco.end();
  logger.info('Coletor desligado');
}

iniciarColetor().catch((erro: unknown) => {
  logger.fatal({ err: erro }, 'O coletor não conseguiu iniciar');
  process.exitCode = 1;
});

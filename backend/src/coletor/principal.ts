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
import { processarProximoHistorico } from './historicos.js';
import { precisaReleituraCompleta, sincronizarLista } from './sincronizacao.js';

// Ponto de entrada do coletor: dois laços independentes rodando ao mesmo tempo.
// - sincronização da lista a cada 10 segundos (prioridade no limitador);
// - fila de históricos sem parar, com as fichas que sobrarem.
// Uma falha num ciclo é registrada e o laço continua: o coletor não cai por causa do portal.
// Exceção: se o acesso ao portal acabou ou as credenciais foram recusadas, o coletor fica em
// pausa (veja VigiaDoAcesso), porque insistir só repetiria o erro.
// A cada hora a sincronização lê a lista inteira (sem cursor), como rede de segurança,
// mas só quando a fila de históricos está quase vazia (veja precisaReleituraCompleta).

// 10 s: uma mudança no portal chega à tela em até ~15 s. Custa ~6 requisições por minuto das ~20
// permitidas; o resto vai para os históricos (e o pedido de prioridade da tela passa na frente).
const INTERVALO_SINCRONIZACAO_MS = 10_000;
const PAUSA_SEM_HISTORICOS_MS = 5_000;
const PAUSA_APOS_ERRO_MS = 10_000;
const ESPERA_EM_PAUSA_MS = 30_000;
const PRAZO_DESLIGAMENTO_MS = 8_000;
/** Registra o progresso dos históricos a cada tantas entregas, para o log não virar ruído. */
const HISTORICOS_POR_REGISTRO = 10;

async function cicloDeSincronizacao(
  banco: Banco,
  cliente: ClientePortal,
  vigia: VigiaDoAcesso,
  sinal: AbortSignal,
) {
  let ultimaReleituraCompleta = Date.now();
  let historicosPendentes = Number.POSITIVE_INFINITY;
  while (!sinal.aborted) {
    const inicio = Date.now();
    try {
      if (!(await vigia.podeConsultar())) {
        await esperar(ESPERA_EM_PAUSA_MS, sinal);
        continue;
      }
      const completa = precisaReleituraCompleta(
        inicio - ultimaReleituraCompleta,
        historicosPendentes,
      );
      const resultado = await sincronizarLista(banco, cliente, { completa });
      if (completa) ultimaReleituraCompleta = inicio;
      const resumo = await resumirBase(banco);
      historicosPendentes = resumo.historicosPendentes;
      logger.info(
        {
          recebidas: resultado.entregasRecebidas,
          totalNaBase: resumo.entregas,
          historicosPendentes: resumo.historicosPendentes,
          duracaoMs: Date.now() - inicio,
        },
        descreverSincronizacao(resultado.cargaInicial, completa, resultado.entregasRecebidas),
      );
    } catch (erro) {
      if (erro instanceof ErroCredenciaisRecusadas) vigia.credenciaisRecusadas();
      else vigia.suspeitar();
      registrarFalha(
        erro,
        'A sincronização deste ciclo não terminou; o próximo ciclo, em 10 s, tenta de novo do mesmo ponto, sem perder nada',
      );
    }
    await esperar(INTERVALO_SINCRONIZACAO_MS, sinal);
  }
}

async function cicloDeHistoricos(
  banco: Banco,
  cliente: ClientePortal,
  vigia: VigiaDoAcesso,
  sinal: AbortSignal,
) {
  let processadas = 0;
  while (!sinal.aborted) {
    if (vigia.emPausa) {
      await esperar(ESPERA_EM_PAUSA_MS, sinal);
      continue;
    }
    try {
      const processou = await processarProximoHistorico(banco, cliente);
      if (processou) processadas += 1;
      if (processadas >= HISTORICOS_POR_REGISTRO || (!processou && processadas > 0)) {
        const resumo = await resumirBase(banco);
        logger.info(
          { pendentes: resumo.historicosPendentes },
          `Históricos: mais ${processadas} entregas com o histórico de ocorrências completo`,
        );
        processadas = 0;
      }
      if (!processou) await esperar(PAUSA_SEM_HISTORICOS_MS, sinal);
    } catch (erro) {
      if (erro instanceof ErroCredenciaisRecusadas) vigia.credenciaisRecusadas();
      registrarFalha(
        erro,
        'A busca de histórico falhou; a entrega continua na fila e o coletor tenta de novo em 10 s',
      );
      await esperar(PAUSA_APOS_ERRO_MS, sinal);
    }
  }
}

/** Frase do log de cada ciclo: diz o que aconteceu em palavras, não só em números. */
function descreverSincronizacao(
  cargaInicial: boolean,
  completa: boolean,
  recebidas: number,
): string {
  if (cargaInicial)
    return 'Carga inicial concluída: a lista inteira do portal foi lida e gravada na base';
  if (completa) {
    return 'Releitura completa concluída: a lista inteira foi conferida (rede de segurança de hora em hora)';
  }
  if (recebidas === 0) return 'Sincronização: nada mudou no portal desde a última consulta';
  return recebidas === 1
    ? 'Sincronização: 1 entrega nova ou alterada no portal, já gravada na base'
    : `Sincronização: ${recebidas} entregas novas ou alteradas no portal, já gravadas na base`;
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
    identificacaoCliente: config.PORTAL_CLIENTE,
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
      logger.info('Desligando o coletor: terminando o que está em andamento...');
      desligamento.abort();
      // Se uma requisição estiver presa numa espera longa, não segura o desligamento.
      setTimeout(() => process.exit(0), PRAZO_DESLIGAMENTO_MS).unref();
    });
  }

  const vigia = new VigiaDoAcesso(cliente);
  logger.info(
    { portal: config.PORTAL_URL },
    'Coletor iniciado: único processo que consulta o portal; mantém a base em dia',
  );
  await Promise.all([
    cicloDeSincronizacao(banco, cliente, vigia, desligamento.signal),
    cicloDeHistoricos(banco, cliente, vigia, desligamento.signal),
  ]);
  await banco.end();
  logger.info('Coletor desligado: nada mais será pedido ao portal');
}

iniciarColetor().catch((erro: unknown) => {
  logger.fatal({ err: erro }, 'O coletor não conseguiu iniciar');
  process.exitCode = 1;
});

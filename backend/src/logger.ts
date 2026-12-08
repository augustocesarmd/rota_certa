import { pino, type LoggerOptions } from 'pino';
import pretty from 'pino-pretty';
import { formatarLinha } from './formato-log.js';

const opcoes: LoggerOptions = {
  level: process.env.LOG_LEVEL ?? 'info',
  redact: {
    paths: ['senha', '*.senha', 'token', '*.token', 'cookie', '*.cookie', 'authorization'],
    censor: '[oculto]',
  },
};

/**
 * Logger da aplicação, sem nunca exibir credenciais.
 * Padrão: uma linha legível por acontecimento ("[22:01:13] INFO: mensagem · campo: valor").
 * LOG_FORMATO=json: uma linha JSON por acontecimento, para ferramentas de log.
 */
export const logger =
  process.env.LOG_FORMATO === 'json'
    ? pino(opcoes)
    : pino(
        opcoes,
        pretty({
          colorize: true,
          translateTime: 'SYS:HH:MM:ss',
          ignore: 'pid,hostname',
          hideObject: true,
          messageFormat: (log, chaveDaMensagem) => formatarLinha(log, chaveDaMensagem),
        }),
      );

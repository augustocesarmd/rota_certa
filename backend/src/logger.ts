import { pino } from 'pino';

/** Logger da aplicação: legível no terminal e sem nunca exibir credenciais. */
export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  transport: {
    target: 'pino-pretty',
    options: { translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname' },
  },
  redact: {
    paths: ['senha', '*.senha', 'token', '*.token', 'cookie', '*.cookie', 'authorization'],
    censor: '[oculto]',
  },
});

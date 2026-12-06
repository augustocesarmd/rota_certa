# RotaCerta: sincronização de entregas

Aplicação local que se conecta ao portal da RotaCerta, guarda as entregas da empresa numa base própria e as mostra numa interface web, mantendo tudo atualizado.

> Em construção. Este README será completado ao longo do desenvolvimento.

## Como rodar

Pré-requisito: Docker com Docker Compose.

1. Copie o arquivo de exemplo e preencha as credenciais do portal:

   ```sh
   cp .env.example .env
   ```

2. Suba a aplicação:

   | Sistema | Comando |
   | --- | --- |
   | Linux, Mac ou Git Bash | `./rotacerta up` |
   | Windows (PowerShell ou CMD) | `rotacerta up` |
   | Qualquer sistema, sem atalho | `docker compose up --build -d` |

3. Abra a tela em **http://localhost:8080** (a porta vem de `WEB_PORT` no `.env`). A API e a tela usam o mesmo endereço; no começo a lista se enche sozinha, conforme o coletor termina a carga inicial.

### Atalhos

| Comando | O que faz |
| --- | --- |
| `rotacerta up` | Sobe a aplicação |
| `rotacerta reset` | Apaga a base e sobe do zero |
| `rotacerta logs` | Mostra os logs do coletor ao vivo |
| `rotacerta down` | Desliga a aplicação |
| `rotacerta test` | Roda os testes do back-end no Docker (banco de teste próprio) |

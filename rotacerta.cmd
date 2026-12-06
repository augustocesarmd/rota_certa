@echo off
rem Atalhos para subir e controlar a aplicacao (Windows: PowerShell ou CMD).
rem Uso: rotacerta [up^|reset^|logs^|down]

setlocal
cd /d "%~dp0"

if not exist .env (
  echo Arquivo .env nao encontrado. Copie o .env.example para .env e preencha as credenciais.
  exit /b 1
)

if "%1"=="up" goto up
if "%1"=="reset" goto reset
if "%1"=="logs" goto logs
if "%1"=="down" goto down
goto ajuda

:up
docker compose up --build -d || exit /b 1
echo Aplicacao no ar. Tela em http://localhost:8080 (porta WEB_PORT do .env).
echo Para acompanhar o coletor: rotacerta logs
exit /b 0

:reset
echo Apagando a base e subindo do zero...
docker compose down -v
docker compose up --build -d || exit /b 1
echo Aplicacao no ar com a base vazia. Tela em http://localhost:8080 (porta WEB_PORT do .env).
echo Para acompanhar o coletor: rotacerta logs
exit /b 0

:logs
docker compose logs -f coletor
exit /b 0

:down
docker compose down
exit /b 0

:ajuda
echo Uso: rotacerta [up^|reset^|logs^|down]
echo   up     sobe a aplicacao
echo   reset  apaga a base e sobe do zero
echo   logs   mostra os logs do coletor ao vivo
echo   down   desliga a aplicacao
exit /b 1

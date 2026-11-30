@echo off
REM Abre la demo del Turnero Onzari. No necesita internet ni instalar nada.
set "DEMO=%~dp0index.html"
reg query "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe" >nul 2>&1
if %errorlevel%==0 (
  REM Edge en modo app: ventana limpia, sin barra de direcciones
  start "" msedge --app="file:///%DEMO:\=/%" --start-maximized
) else (
  start "" "%DEMO%"
)

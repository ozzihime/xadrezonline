@echo off
title Xadrez Online v1.4
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
  echo Criando ambiente Python, aguarde...
  py -3 -m venv .venv
  if errorlevel 1 python -m venv .venv
)
if not exist ".venv\Scripts\python.exe" (
  echo.
  echo Python nao encontrado. Instale em https://www.python.org/downloads/
  echo e marque a opcao "Add python.exe to PATH".
  pause
  exit /b 1
)

if not exist ".venv\instalado.txt" (
  echo Instalando dependencias...
  ".venv\Scripts\python.exe" -m pip install -q -r requirements.txt
  if errorlevel 1 (
    echo Falha ao instalar dependencias. Verifique a internet.
    pause
    exit /b 1
  )
  echo ok> ".venv\instalado.txt"
)

".venv\Scripts\python.exe" servidor.py
pause

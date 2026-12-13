@echo off
rem SPDX-FileCopyrightText: 2026 Hanzzza
rem SPDX-License-Identifier: GPL-3.0-only
setlocal DisableDelayedExpansion
title Vector Field Workbench
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File "%~dp0start-windows.ps1"
if errorlevel 1 (
  echo.
  echo Extract the entire Web ZIP. See README.md for installation and policy help.
  echo Online: https://hanzzza.github.io/vector-field-workbench-open/#workbench
  if not defined VF_TEST_NO_BROWSER pause
  exit /b 1
)
exit /b 0

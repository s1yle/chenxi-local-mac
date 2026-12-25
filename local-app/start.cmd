@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
title 晨曦本地题库
set "CX_NODE=%~dp0node.exe"
if not exist "%CX_NODE%" set "CX_NODE=node"
"%CX_NODE%" -e "if(Number(process.versions.node.split('.')[0])<24) process.exit(1)" >nul 2>&1
if errorlevel 1 (
  echo 请使用包含运行环境的 Windows 下载包，或先安装 Node.js 24 及以上版本。
  echo Node.js 下载：https://nodejs.org/
  pause
  exit /b 1
)
echo 正在启动晨曦本地题库，启动后会打开浏览器。
echo 使用期间请保留此窗口；按 Ctrl+C 停止服务。
set "CHENXI_LOCAL_OPEN_BROWSER=1"
"%CX_NODE%" server.mjs
if errorlevel 1 pause

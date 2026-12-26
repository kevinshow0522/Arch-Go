@chcp 65001 >nul
@echo off
setlocal
title KI Arch 检查
cd /d "%~dp0"

if not exist "src\start.mjs" (
  echo 请先把压缩包整个解压出来，再到解压后的文件夹里双击这个文件。
  pause
  exit /b 1
)

node -e "process.exit(Number(process.versions.node.split('.')[0]) < 24 ? 1 : 0)" >nul 2>nul
if errorlevel 1 (
  echo 需要先安装 Node.js，版本 24 或更新。
  echo 请打开 https://nodejs.org/zh-cn/download 下载 Windows 安装包，一路点下一步。
  echo 装好后关掉这个窗口，再双击一次。
  pause
  exit /b 1
)

rem 没有单独设置代理时，沿用 Windows 的系统代理
for /f "tokens=1* delims==" %%a in ('node src\system-proxy.mjs') do if not defined %%a set "%%a=%%b"
if defined NO_PROXY (set "NO_PROXY=%NO_PROXY%,127.0.0.1,localhost") else (set "NO_PROXY=127.0.0.1,localhost")
rem 必须在 Node 启动前设好才有用
set "NODE_USE_ENV_PROXY=1"

rem 装过而且版本没变，就不再装；不装 Electron，检查用不到
fc /b package-lock.json node_modules\installed-lock.json >nul 2>nul
if errorlevel 1 (
  echo 第一次运行，正在下载检查用的程序，可能要几分钟，请不要关窗口。
  call npm ci --omit=dev --no-audit --no-fund >安装记录.txt 2>&1
  if errorlevel 1 (
    echo 下载没有成功。请检查网络或代理后再双击一次。
    echo 还是不行，就把这个文件夹里的 安装记录.txt 发回来。
    pause
    exit /b 1
  )
  copy /y package-lock.json node_modules\installed-lock.json >nul
  del 安装记录.txt
)

node src\start.mjs
echo.
pause

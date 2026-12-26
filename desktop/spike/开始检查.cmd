@chcp 65001 >nul
@echo off
setlocal
title KI Arch 检查
cd /d "%~dp0"
del /q 检查报告.md >nul 2>nul
rem 代理整理好以后再打开，否则写得不对的代理会让 Node 起不来
set "NODE_USE_ENV_PROXY="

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

rem 整理已设的代理；没有单独设置时，沿用 Windows 的系统代理
for /f "tokens=1* delims==" %%a in ('node src\system-proxy.mjs') do set "%%a=%%b"
if defined NO_PROXY (set "NO_PROXY=%NO_PROXY%,127.0.0.1,localhost") else (set "NO_PROXY=127.0.0.1,localhost")
rem 必须在 Node 启动前设好才有用
set "NODE_USE_ENV_PROXY=1"
rem 不显示 Node 自己的英文提醒
set "NODE_NO_WARNINGS=1"

rem 装过、版本没变、引擎文件也在，就不再装；不装 Electron，检查用不到
rem 引擎没下载到时 npm 也算成功，所以每次都看文件在不在
set "ENGINE_X64=node_modules\@openai\codex-win32-x64\vendor\x86_64-pc-windows-msvc\bin\codex.exe"
set "ENGINE_ARM=node_modules\@openai\codex-win32-arm64\vendor\aarch64-pc-windows-msvc\bin\codex.exe"
set "HOST_X64=node_modules\@openai\codex-win32-x64\vendor\x86_64-pc-windows-msvc\bin\codex-code-mode-host.exe"
set "HOST_ARM=node_modules\@openai\codex-win32-arm64\vendor\aarch64-pc-windows-msvc\bin\codex-code-mode-host.exe"
set "READY=1"
fc /b package-lock.json node_modules\installed-lock.json >nul 2>nul
if errorlevel 1 set "READY="
if not exist "%ENGINE_X64%" if not exist "%ENGINE_ARM%" set "READY="
if not exist "%HOST_X64%" if not exist "%HOST_ARM%" set "READY="
if not defined READY (
  echo 第一次运行，正在下载检查用的程序，可能要几分钟，请不要关窗口。
  set "READY=1"
  call npm ci --omit=dev --no-audit --no-fund >安装记录.txt 2>&1
  if errorlevel 1 set "READY="
  if not exist "%ENGINE_X64%" if not exist "%ENGINE_ARM%" set "READY="
  if not exist "%HOST_X64%" if not exist "%HOST_ARM%" set "READY="
  if not defined READY (
    echo 下载没有成功。请检查网络或代理后再双击一次。
    echo 还是不行，就把下面这行错误代码发回来，没有显示就说没有：
    findstr /b /c:"npm error code" 安装记录.txt
    echo 不用发 安装记录.txt，里面可能有您的 Windows 用户名。
    pause
    exit /b 1
  )
  copy /y package-lock.json node_modules\installed-lock.json >nul
  del 安装记录.txt
)

node src\start.mjs
if not "%errorlevel%"=="0" if not exist 检查报告.md (
  echo 检查程序没能正常运行，没有写出报告。请再双击一次。
  echo 还是不行，就把这个窗口里的文字发回来；里面如果有您的 Windows 用户名，可以先删掉。
)
echo.
pause

@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [Onboard Studio] 未找到 Node.js。请安装 Node.js 24 或更高版本后重试。
  pause
  exit /b 1
)

node -e "if (+process.versions.node.split('.')[0] < 24) process.exit(1)"
if errorlevel 1 (
  echo [Onboard Studio] 需要 Node.js 24 或更高版本。当前版本：
  node --version
  pause
  exit /b 1
)

if not exist "app\server.mjs" (
  echo [Onboard Studio] 未找到 app\server.mjs。
  echo 请重新解压完整交付包。
  pause
  exit /b 1
)


echo [Onboard Studio] 启动本地服务：http://127.0.0.1:8787
node app/server.mjs

if errorlevel 1 (
  echo.
  echo [Onboard Studio] 服务已退出，请检查上方错误信息。
  pause
)

endlocal

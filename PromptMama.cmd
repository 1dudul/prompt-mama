@echo off
cd /d "%~dp0"
if not exist "packages\web\dist\index.html" (
  call pnpm build
)
if not exist "packages\desktop\dist\main.js" (
  call pnpm build:desktop
)
start "" cmd /c "pnpm --filter @prompt-mama/desktop exec electron ."

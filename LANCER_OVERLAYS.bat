@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo Premiere installation, patiente une minute...
  call npm install
)
start "" "http://127.0.0.1:21216"
node lanceur.js
pause

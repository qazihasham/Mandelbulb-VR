@echo off
setlocal
set "URL=https://localhost:5199/"
set "PROFILE=%LOCALAPPDATA%\MandelbulbVR-browser"
set "BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%BROWSER%" set "BROWSER=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not exist "%BROWSER%" set "BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%BROWSER%" (
  echo Chrome or Edge not found.
  exit /b 1
)
start "" "%BROWSER%" --user-data-dir="%PROFILE%" --no-sandbox --no-first-run "%URL%"

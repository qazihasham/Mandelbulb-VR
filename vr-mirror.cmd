@echo off
setlocal
set "BASE="
for /f "tokens=2*" %%a in ('reg query "HKLM\SOFTWARE\WOW6432Node\Oculus VR, LLC\Oculus" /v Base 2^>nul') do set "BASE=%%b"
set "MIRROR=%BASE%Support\oculus-diagnostics\OculusMirror.exe"
if not exist "%MIRROR%" (
  echo OculusMirror.exe not found. Is the Meta Quest Link app installed?
  exit /b 1
)
start "" "%MIRROR%" --LeftEyeOnly --SymmetricFov --IncludeSystemGui --Size 1600 900

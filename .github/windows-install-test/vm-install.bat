@echo off
rem dockur/windows runs C:\OEM\install.bat once, in the signed-in user's desktop session.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\OEM\vm-run.ps1

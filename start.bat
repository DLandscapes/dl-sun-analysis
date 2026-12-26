@echo off
rem DL Sun Analysis - starts the tool on this computer and opens it in the browser.
py -3 "%~dp0web\serve.py" --open
if errorlevel 1 pause

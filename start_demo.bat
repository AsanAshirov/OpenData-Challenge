@echo off
rem ShaharPulse demo: starts a local web server (no caching) and opens the browser.
cd /d "%~dp0"
start "" http://localhost:8765/
python serve.py 8765

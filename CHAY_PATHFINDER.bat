@echo off
setlocal
cd /d "%~dp0"
title PathFinder AI - Hoan Kiem
echo === PathFinder AI - Hoan Kiem ===
if not exist ".venv\Scripts\python.exe" (
    echo Dang tao moi truong Python...
    py -3 -m venv .venv
    if errorlevel 1 python -m venv .venv
)
if not exist ".venv\Scripts\python.exe" goto problem
".venv\Scripts\python.exe" -c "import flask, networkx, shapely" >nul 2>&1
if errorlevel 1 (
    echo Dang cai thu vien lan dau. Vui long ket noi Internet.
    ".venv\Scripts\python.exe" -m pip install -r requirements.txt
    if errorlevel 1 goto problem
)
echo Dang khoi dong va mo trinh duyet...
".venv\Scripts\python.exe" launch.py
if errorlevel 1 goto problem
exit /b 0

:problem
echo Khong the khoi dong ban Python. Xem thong bao loi phia tren.
echo Ban co the mo PathFinder_Offline.html bang Chrome hoac Edge.
pause
exit /b 1

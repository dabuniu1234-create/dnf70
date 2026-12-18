@echo off
chcp 65001 >nul
setlocal EnableExtensions

cd /d "%~dp0"

set "PORT=5173"
if not "%~1"=="" set "PORT=%~1"
set "URL=http://127.0.0.1:%PORT%/"
set "DEV_URL=http://127.0.0.1:%PORT%/?devgrant=500000000&devplus=13"

title DNF70 本地试玩启动器 - 端口 %PORT%

set "NODE_EXE=E:\Tools\Node.js\node.exe"
if not exist "%NODE_EXE%" (
    for /f "delims=" %%I in ('where node 2^>nul') do (
        set "NODE_EXE=%%I"
        goto :node_found
    )
    echo [错误] 未找到 Node.js，请确认已安装 Node 或路径 E:\Tools\Node.js\node.exe 存在。
    pause
    exit /b 1
)
:node_found

if not exist "%~dp0node_modules\vite\bin\vite.js" (
    echo [错误] 未找到本地依赖，请先在项目目录执行 pnpm install。
    pause
    exit /b 1
)

echo ========================================================
echo   DNF 70 版本 Web 试玩启动器
echo ========================================================
echo   常规试玩地址 : %URL%
echo   满配补给地址 : %DEV_URL%
echo ========================================================
echo.

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri '%URL%' -UseBasicParsing -TimeoutSec 1; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
if %errorlevel%==0 (
    echo [提示] 端口 %PORT% 服务已在运行，直接为您打开浏览器...
    start "" "%URL%"
    echo.
    echo 如需重开，请先关闭原启动器窗口。3 秒后自动关闭本提示窗口...
    timeout /t 3 /nobreak >nul
    exit /b 0
)

echo [启动中] 正在启动本地试玩服务，请稍候...
echo [提示] 浏览器就绪后会自动弹出；试玩结束后直接关闭本窗口即可停止服务。
echo.

start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for ($i=0; $i -lt 40; $i++) { Start-Sleep -Milliseconds 300; try { $r = Invoke-WebRequest -Uri '%URL%' -UseBasicParsing -TimeoutSec 1; if ($r.StatusCode -eq 200) { Start-Process '%URL%'; break } } catch {} }"

"%NODE_EXE%" "%~dp0node_modules\vite\bin\vite.js" --host 127.0.0.1 --port %PORT% --strictPort

echo.
echo [已停止] 本地试玩服务已退出。
pause
endlocal

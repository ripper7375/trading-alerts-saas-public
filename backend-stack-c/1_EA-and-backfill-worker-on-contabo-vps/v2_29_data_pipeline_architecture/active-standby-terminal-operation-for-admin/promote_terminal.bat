@echo off
setlocal EnableDelayedExpansion
title MT5 Collector - Active / Hot-Standby Promotion Tool
color 0F

:: ============================================================================
:: promote_terminal.bat -- Active / Hot-Standby MT5 terminal promotion menu (v2.29)
:: ----------------------------------------------------------------------------
:: Run ON THE VPS, as Administrator, from the folder that also holds:
::     switch_collector_terminal.py   changes ONLY --export-dir; backs up; verifies
::     verify_terminal_exports.py     read-only check of a terminal's export files
::     generate_frozen_preset.py      frozen-baseline presets (menu 4 and 5 only)
:: Copy the whole active-standby-terminal-operation-for-admin folder there, for
:: example to C:\Scripts\admin\.
::
:: What changed from the first version (2026-09-13), found in the 2026-11-10 audit
:: and corrected on the VPS on 2026-11-14:
::   * It no longer REBUILDS the service's AppParameters from constants typed in
::     here (script path, --timeframes, and a terminal A at C:\MT5-A that does not
::     exist). The tool now reads the service's CURRENT string and changes only
::     the --export-dir argument, nothing else.
::   * The live service has NO --export-dir: its AppParameters is only
::     C:\Scripts\collector\export_collector_validator_v2.py, so the collector reads
::     the default written in its script, which is terminal A. A switch to B
::     therefore ADDS --export-dir <B>, and the way back REMOVES it again, which
::     gives the original string back byte for byte. The menu and the plan say so.
::   * Terminal A is the live terminal at C:\MT5, not C:\MT5-A: a running terminal
::     is not renamed. Edit DIR_TERMINAL_A / DIR_TERMINAL_B below if yours differ.
::   * The pre-flight checks every one of the 56 export files, each younger than
::     120 s, instead of "any single .txt younger than 15 minutes".
::   * English and ASCII only: a VPS console does not render UTF-8 Thai.
:: ============================================================================

:: 1. Administrator rights: nssm set and nssm restart need them.
net session >nul 2>&1
if %errorlevel% neq 0 (
    color 0C
    echo ============================================================================
    echo [ERROR] Administrator privileges required.
    echo         Right-click this file and choose "Run as administrator".
    echo ============================================================================
    echo.
    pause
    exit /b 1
)

:: ---------- CONFIGURATION: edit to match this VPS ----------
set "SERVICE_NAME=MT5Collector"
:: Terminal A is the live terminal at C:\MT5; it was never renamed. Its export folder
:: C:\MT5\MQL5\Files is a junction to its real data folder under AppData.
set "DIR_TERMINAL_A=C:\MT5\MQL5\Files"
set "DIR_TERMINAL_B=C:\MT5-B\MQL5\Files"
:: Interpreter for the tools. If it is missing, the first python on PATH is used.
set "PYTHON_EXE=C:\Python311\python.exe"
:: Where the frozen-baseline presets are written (menu 4).
set "PRESET_DIR=C:\Scripts\presets"
:: An indicator export must be younger than this many seconds; the exporters write every 60.
set "MAX_AGE_SEC=120"
:: -----------------------------------------------------------

set "TOOLS=%~dp0"
set "TOOL_SWITCH=%TOOLS%switch_collector_terminal.py"
set "TOOL_VERIFY=%TOOLS%verify_terminal_exports.py"
set "TOOL_PRESET=%TOOLS%generate_frozen_preset.py"

if not exist "%PYTHON_EXE%" (
    set "PY_FOUND="
    for /f "delims=" %%P in ('where python 2^>nul') do if not defined PY_FOUND set "PY_FOUND=%%P"
    if defined PY_FOUND set "PYTHON_EXE=!PY_FOUND!"
)
if not exist "%PYTHON_EXE%" (
    color 0C
    echo [ERROR] Python was not found at the configured path or on PATH.
    echo         Edit PYTHON_EXE at the top of this file.
    echo.
    pause
    exit /b 1
)

for %%T in ("%TOOL_SWITCH%" "%TOOL_VERIFY%") do (
    if not exist %%T (
        color 0C
        echo [ERROR] Missing tool: %%~T
        echo         Copy the whole active-standby-terminal-operation-for-admin folder to the VPS.
        echo.
        pause
        exit /b 1
    )
)

:MENU
cls
color 0B
echo ============================================================================
echo     MT5 COLLECTOR ACTIVE / HOT-STANDBY PROMOTION TOOL   v2.29
echo ============================================================================
echo.
call :READ_STATUS
echo [Current state]
echo   Service         : %SERVICE_NAME%
echo   Reads exports   : !SW_EXPORT_DIR!
if "!SW_EXPORT_DIR_SOURCE!"=="default" echo                     [the script's built-in default: the service has no --export-dir]
echo   Active terminal : !SW_ACTIVE!    gateway terminal_id: !SW_LABEL!
echo.
echo ============================================================================
echo Select an action:
echo   [1] Switch ingestion to Terminal A   %DIR_TERMINAL_A%
echo   [2] Switch ingestion to Terminal B   %DIR_TERMINAL_B%
echo   [3] Show the recent collector log
echo   [6] Check one terminal's export files            read-only
echo   [7] Compare Terminal B with Terminal A           read-only: bars and configuration
echo   --- Frozen baseline: do this BEFORE promoting ---
echo   [4] Generate frozen .set presets
echo   [5] Verify that a terminal reports FROZEN
echo   [0] Exit
echo ============================================================================
if "!SW_ACTIVE!"=="A" echo * Terminal A is active. To promote the standby, choose [2].
if "!SW_ACTIVE!"=="B" echo * Terminal B is active. To roll back to Terminal A, choose [1].
if "!SW_ACTIVE!"=="OTHER" echo * The collector reads neither A nor B. Check the path above before switching.
if "!SW_ACTIVE!"=="UNKNOWN" echo * Cannot tell which terminal is read: the service is unreadable, or it has no --export-dir and the script default is unreadable.
echo.

set "CHOICE="
set /p "CHOICE=Choose [0-7]: "

if "%CHOICE%"=="1" (
    set "TARGET_KEY=A"
    set "TARGET_NAME=Terminal A"
    set "TARGET_DIR=%DIR_TERMINAL_A%"
    goto :CONFIRM_SWITCH
)
if "%CHOICE%"=="2" (
    set "TARGET_KEY=B"
    set "TARGET_NAME=Terminal B"
    set "TARGET_DIR=%DIR_TERMINAL_B%"
    goto :CONFIRM_SWITCH
)
if "%CHOICE%"=="3" goto :VIEW_LOGS
if "%CHOICE%"=="4" goto :GEN_PRESETS
if "%CHOICE%"=="5" goto :VERIFY_FROZEN
if "%CHOICE%"=="6" goto :CHECK_EXPORTS
if "%CHOICE%"=="7" goto :COMPARE
if "%CHOICE%"=="0" exit /b 0

echo.
echo [ERROR] Invalid choice. Try again.
timeout /t 2 >nul
goto :MENU

:: ----------------------------------------------------------------------------
:: Reads the service from the NSSM registry key (never from `nssm get`, whose
:: output is UTF-16 when redirected). Sets SW_ACTIVE, SW_EXPORT_DIR, SW_LABEL,
:: SW_STDOUT_LOG, SW_STDERR_LOG. A log path of "-" means the service sets none.
:READ_STATUS
set "SW_ACTIVE=UNKNOWN"
set "SW_EXPORT_DIR=(unreadable)"
set "SW_LABEL=-"
set "SW_STDOUT_LOG=-"
set "SW_STDERR_LOG=-"
set "STATUS_FILE=%TEMP%\promote_status_%RANDOM%.txt"
"%PYTHON_EXE%" "%TOOL_SWITCH%" status --batch --service "%SERVICE_NAME%" --terminal-a "%DIR_TERMINAL_A%" --terminal-b "%DIR_TERMINAL_B%" >"%STATUS_FILE%" 2>"%STATUS_FILE%.err"
if errorlevel 1 (
    echo [WARNING] Could not read the service:
    type "%STATUS_FILE%.err"
    echo.
)
for /f "usebackq tokens=1,* delims==" %%a in ("%STATUS_FILE%") do set "SW_%%a=%%b"
del "%STATUS_FILE%" "%STATUS_FILE%.err" >nul 2>&1
goto :eof

:: ----------------------------------------------------------------------------
:: Tail of the collector's log files. Python logging writes to STDERR, so with the
:: stock NSSM setup the startup line "exports=<dir>" is in the stderr log, not in
:: the stdout one. Both are shown.   usage: call :SHOW_LOGS <lines>
:SHOW_LOGS
call :READ_STATUS
set "LOGS_SHOWN=0"
if not "!SW_STDERR_LOG!"=="-" if exist "!SW_STDERR_LOG!" (
    echo --- !SW_STDERR_LOG! ---
    powershell -NoProfile -Command "Get-Content -LiteralPath '!SW_STDERR_LOG!' -Tail %~1"
    set "LOGS_SHOWN=1"
)
if not "!SW_STDOUT_LOG!"=="-" if /i not "!SW_STDOUT_LOG!"=="!SW_STDERR_LOG!" if exist "!SW_STDOUT_LOG!" (
    echo --- !SW_STDOUT_LOG! ---
    powershell -NoProfile -Command "Get-Content -LiteralPath '!SW_STDOUT_LOG!' -Tail %~1"
    set "LOGS_SHOWN=1"
)
if "!LOGS_SHOWN!"=="0" echo No collector log file found. The service's AppStderr / AppStdout are: !SW_STDERR_LOG! / !SW_STDOUT_LOG!
goto :eof

:: ----------------------------------------------------------------------------
:CONFIRM_SWITCH
cls
color 0E
echo ============================================================================
echo   CONFIRM THE SWITCH TO %TARGET_NAME%
echo ============================================================================
echo.
"%PYTHON_EXE%" "%TOOL_SWITCH%" plan --to %TARGET_KEY% --service "%SERVICE_NAME%" --terminal-a "%DIR_TERMINAL_A%" --terminal-b "%DIR_TERMINAL_B%"
if errorlevel 1 (
    color 0C
    echo.
    echo [STOP] The plan was refused. Nothing was changed.
    echo.
    pause
    goto :MENU
)

echo.
echo ----------------------------------------------------------------------------
echo [1/2] Checking every export file of %TARGET_NAME% ...
"%PYTHON_EXE%" "%TOOL_VERIFY%" --dir "%TARGET_DIR%" --max-age %MAX_AGE_SEC% --quiet
set "VERIFY_RC=%errorlevel%"

echo.
echo [2/2] Frozen-baseline check of %TARGET_NAME% ...
set "FROZEN_NOTE=not checked, generate_frozen_preset.py is not next to this file"
if exist "%TOOL_PRESET%" (
    "%PYTHON_EXE%" "%TOOL_PRESET%" --verify --standby-dir "%TARGET_DIR%" >nul 2>&1
    if !errorlevel! equ 0 (
        set "FROZEN_NOTE=every centroid indicator reports FROZEN"
    ) else (
        set "FROZEN_NOTE=NOT frozen: it keeps refitting its channel and rewriting about 3000 bars of history"
    )
)
echo       !FROZEN_NOTE!

echo.
echo ----------------------------------------------------------------------------
echo Before you confirm:
echo   1. You looked at the charts of %TARGET_NAME% in MetaTrader and you are happy with them.
echo   2. The terminal you are leaving keeps RUNNING, untouched. It is your only rollback.
echo   3. Frozen baseline: !FROZEN_NOTE!
echo ----------------------------------------------------------------------------
echo.
if "%VERIFY_RC%"=="0" (
    set "NEED=Y"
    echo Export check: PASSED.
) else (
    set "NEED=FORCE"
    color 0C
    echo Export check: FAILED. The collector may reject every cycle read from this terminal.
    echo Choose [6] on the main menu for the details. To switch anyway, type the word FORCE.
)
echo.
set "CONFIRM="
set /p "CONFIRM=Type !NEED! to switch to %TARGET_NAME%, anything else cancels: "
if /i not "!CONFIRM!"=="!NEED!" (
    echo.
    echo [CANCELLED] Nothing was changed.
    timeout /t 2 >nul
    goto :MENU
)

cls
color 0A
echo ============================================================================
echo   SWITCHING TO %TARGET_NAME% ...
echo ============================================================================
echo.
"%PYTHON_EXE%" "%TOOL_SWITCH%" apply --to %TARGET_KEY% --service "%SERVICE_NAME%" --terminal-a "%DIR_TERMINAL_A%" --terminal-b "%DIR_TERMINAL_B%"
set "APPLY_RC=%errorlevel%"
echo.
if not "%APPLY_RC%"=="0" (
    color 0C
    echo [FAILED] Read the message above before you do anything else.
) else (
    echo ============================================================================
    echo   LATEST COLLECTOR LOG
    echo ============================================================================
    timeout /t 5 >nul
    call :SHOW_LOGS 25
    echo ============================================================================
    echo The startup line must show exports=%TARGET_DIR%
    echo Within 5 minutes a "Cycle ... validated" line must follow, not a rejection.
    echo To go back, run this tool again and choose the other terminal.
    echo ============================================================================
)
echo.
pause
goto :MENU

:: ----------------------------------------------------------------------------
:VIEW_LOGS
cls
color 0B
echo ============================================================================
echo   RECENT LOG OF %SERVICE_NAME%
echo ============================================================================
echo.
call :SHOW_LOGS 40
echo.
echo ============================================================================
pause
goto :MENU

:: ----------------------------------------------------------------------------
:CHECK_EXPORTS
cls
color 0B
echo ============================================================================
echo   CHECK A TERMINAL'S EXPORT FILES   read-only
echo ============================================================================
echo.
echo   [A] Terminal A   %DIR_TERMINAL_A%
echo   [B] Terminal B   %DIR_TERMINAL_B%
echo   [X] Cancel
echo.
set "WHICH="
set /p "WHICH=Choose [A/B/X]: "
if /i "%WHICH%"=="X" goto :MENU
set "CHK_DIR="
if /i "%WHICH%"=="A" set "CHK_DIR=%DIR_TERMINAL_A%"
if /i "%WHICH%"=="B" set "CHK_DIR=%DIR_TERMINAL_B%"
if not defined CHK_DIR (
    echo [ERROR] Invalid choice.
    timeout /t 2 >nul
    goto :CHECK_EXPORTS
)
echo.
"%PYTHON_EXE%" "%TOOL_VERIFY%" --dir "%CHK_DIR%" --max-age %MAX_AGE_SEC%
echo.
pause
goto :MENU

:: ----------------------------------------------------------------------------
:COMPARE
cls
color 0B
echo ============================================================================
echo   COMPARE TERMINAL B WITH TERMINAL A   read-only
echo ============================================================================
echo.
echo   Checks Terminal B's files, then compares its closed OHLC bars and the
echo   configuration of every statistic file with Terminal A's. When both match,
echo   a promote changes the terminal and nothing else.
echo.
"%PYTHON_EXE%" "%TOOL_VERIFY%" --dir "%DIR_TERMINAL_B%" --compare-dir "%DIR_TERMINAL_A%" --max-age %MAX_AGE_SEC%
echo.
pause
goto :MENU

:: ----------------------------------------------------------------------------
:GEN_PRESETS
cls
color 0B
echo ============================================================================
echo   GENERATE FROZEN PRESETS
echo ============================================================================
echo.
echo Choose the terminal that is ABOUT TO BE PROMOTED. Its approved line is read here.
echo   [A] Terminal A   %DIR_TERMINAL_A%
echo   [B] Terminal B   %DIR_TERMINAL_B%
echo   [X] Cancel
echo.
set "SRC="
set /p "SRC=Choose [A/B/X]: "
if /i "%SRC%"=="X" goto :MENU
set "SRC_DIR="
if /i "%SRC%"=="A" set "SRC_DIR=%DIR_TERMINAL_A%"
if /i "%SRC%"=="B" set "SRC_DIR=%DIR_TERMINAL_B%"
if not defined SRC_DIR (
    echo [ERROR] Invalid choice.
    timeout /t 2 >nul
    goto :GEN_PRESETS
)
if not exist "%TOOL_PRESET%" (
    color 0C
    echo.
    echo [ERROR] Script not found: "%TOOL_PRESET%"
    echo         Copy generate_frozen_preset.py next to this file.
    echo.
    pause
    goto :MENU
)
echo.
"%PYTHON_EXE%" "%TOOL_PRESET%" --standby-dir "%SRC_DIR%" --out-dir "%PRESET_DIR%"
echo.
echo ============================================================================
echo NEXT STEPS - by hand, in MetaTrader. It has no API for an outside program to
echo change an indicator's inputs.
echo   1. On %SRC_DIR% right-click each centroid indicator, then Properties, Inputs,
echo      Load, pick its *_FROZEN.set from %PRESET_DIR%, then OK.
echo   2. Come back to this menu and choose [5] to prove that it took effect.
echo   3. Only then switch with [1] or [2].
echo ============================================================================
echo.
pause
goto :MENU

:: ----------------------------------------------------------------------------
:VERIFY_FROZEN
cls
color 0B
echo ============================================================================
echo   VERIFY THE FROZEN PROJECTION MODE
echo ============================================================================
echo.
echo   [A] Terminal A   %DIR_TERMINAL_A%
echo   [B] Terminal B   %DIR_TERMINAL_B%
echo   [X] Cancel
echo.
set "VSRC="
set /p "VSRC=Choose [A/B/X]: "
if /i "%VSRC%"=="X" goto :MENU
set "VDIR="
if /i "%VSRC%"=="A" set "VDIR=%DIR_TERMINAL_A%"
if /i "%VSRC%"=="B" set "VDIR=%DIR_TERMINAL_B%"
if not defined VDIR (
    echo [ERROR] Invalid choice.
    timeout /t 2 >nul
    goto :VERIFY_FROZEN
)
if not exist "%TOOL_PRESET%" (
    color 0C
    echo [ERROR] Script not found: "%TOOL_PRESET%"
    echo.
    pause
    goto :MENU
)
echo.
"%PYTHON_EXE%" "%TOOL_PRESET%" --verify --standby-dir "%VDIR%"
echo.
echo ============================================================================
echo MEANING
echo   ALL FROZEN = safe to switch to this terminal.
echo   PROBLEM    = a preset is not loaded, or the terminal is not running.
echo                Do not switch: the channel would keep refitting and
echo                rewriting history.
echo ============================================================================
echo.
pause
goto :MENU

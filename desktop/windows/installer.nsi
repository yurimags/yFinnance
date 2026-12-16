Unicode true
ManifestSupportedOS Win10
RequestExecutionLevel user

!include "MUI2.nsh"
!include "x64.nsh"

!ifdef Producao
    !define AppName "yFinnance"
    !define AppUninstallId "yFinnanceDesktop"
!else
    !define AppName "yFinnance HML"
    !define AppUninstallId "yFinnanceDesktopHML"
!endif
!define AppVersion "0.1.1"
!define AppPublisher "yFinnance"
!define UninstallKey "Software\Microsoft\Windows\CurrentVersion\Uninstall\${AppUninstallId}"

Name "${AppName}"
OutFile "${Artifact}"
InstallDir "$LOCALAPPDATA\Programs\${AppName}"
SetCompressor /SOLID lzma
VIProductVersion "0.1.1.0"
VIAddVersionKey "ProductName" "${AppName}"
VIAddVersionKey "FileDescription" "Instalador do ${AppName}"
VIAddVersionKey "FileVersion" "${AppVersion}"
VIAddVersionKey "LegalCopyright" "Copyright yFinnance"

!define MUI_ICON "${Stage}\yFinnance.ico"
!define MUI_UNICON "${Stage}\yFinnance.ico"
!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "PortugueseBR"

Function .onInit
    ${IfNot} ${RunningX64}
        MessageBox MB_OK|MB_ICONSTOP "Este instalador do ${AppName} requer Windows x64."
        Abort
    ${EndIf}
    SetRegView 64
    SetShellVarContext current
    StrCpy $INSTDIR "$LOCALAPPDATA\Programs\${AppName}"
FunctionEnd

Section "${AppName}"
    IfFileExists "$INSTDIR\yFinnance.exe" 0 instalar
    ClearErrors
    FileOpen $0 "$INSTDIR\yFinnance.exe" a
    IfErrors em_uso
    FileClose $0
    Goto instalar
em_uso:
    MessageBox MB_OK|MB_ICONSTOP "Feche o ${AppName} antes de atualizar."
    SetErrorLevel 1
    Abort
instalar:
    SetOutPath "$INSTDIR"
    File "${Stage}\yFinnance.exe"
    File "${Stage}\Microsoft.Web.WebView2.Core.dll"
    File "${Stage}\Microsoft.Web.WebView2.WinForms.dll"
    File "${Stage}\WebView2Loader.dll"
    File "${Stage}\yFinnance.ico"
    File "${Stage}\Licenca-WebView2.txt"
    File "${Stage}\Avisos-WebView2.txt"
    WriteUninstaller "$INSTDIR\Desinstalar.exe"

    CreateShortcut "$SMPROGRAMS\${AppName}.lnk" "$INSTDIR\yFinnance.exe" "" "$INSTDIR\yFinnance.ico"
    WriteRegStr HKCU "${UninstallKey}" "DisplayName" "${AppName}"
    WriteRegStr HKCU "${UninstallKey}" "DisplayVersion" "${AppVersion}"
    WriteRegStr HKCU "${UninstallKey}" "DisplayIcon" "$INSTDIR\yFinnance.exe"
    WriteRegStr HKCU "${UninstallKey}" "Publisher" "${AppPublisher}"
    WriteRegStr HKCU "${UninstallKey}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${UninstallKey}" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
    WriteRegDWORD HKCU "${UninstallKey}" "NoModify" 1
    WriteRegDWORD HKCU "${UninstallKey}" "NoRepair" 1
SectionEnd

Section "Uninstall"
    SetRegView 64
    SetShellVarContext current
    StrCpy $INSTDIR "$LOCALAPPDATA\Programs\${AppName}"
    IfFileExists "$INSTDIR\yFinnance.exe" 0 desinstalar
    ClearErrors
    FileOpen $0 "$INSTDIR\yFinnance.exe" a
    IfErrors em_uso
    FileClose $0
    Goto confirmar_perfil
em_uso:
    MessageBox MB_OK|MB_ICONSTOP "Feche o ${AppName} antes de desinstalar." /SD IDOK
    SetErrorLevel 1
    Abort
confirmar_perfil:
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Apagar também a sessão e os dados locais do ${AppName} neste usuário do Windows? Os dados da conta continuarão disponíveis no site." /SD IDNO IDYES limpar_perfil
    Goto desinstalar
limpar_perfil:
    ClearErrors
    ExecWait '"$INSTDIR\yFinnance.exe" --limpar-perfil-desinstalacao' $0
    IfErrors erro_perfil
    StrCmp $0 0 desinstalar
erro_perfil:
    MessageBox MB_OK|MB_ICONSTOP "Não foi possível apagar os dados locais do ${AppName}. Feche o aplicativo e tente novamente." /SD IDOK
    SetErrorLevel 1
    Abort
desinstalar:
    Delete "$SMPROGRAMS\${AppName}.lnk"
    DeleteRegKey HKCU "${UninstallKey}"
    Delete "$INSTDIR\Avisos-WebView2.txt"
    Delete "$INSTDIR\Licenca-WebView2.txt"
    Delete "$INSTDIR\yFinnance.ico"
    Delete "$INSTDIR\WebView2Loader.dll"
    Delete "$INSTDIR\Microsoft.Web.WebView2.WinForms.dll"
    Delete "$INSTDIR\Microsoft.Web.WebView2.Core.dll"
    Delete "$INSTDIR\yFinnance.exe"
    Delete "$INSTDIR\Desinstalar.exe"
    RMDir "$INSTDIR"
SectionEnd

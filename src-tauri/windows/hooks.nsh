; NSIS installer hooks (bundle.windows.nsis.installerHooks in tauri.conf.json).

; Version 0.27.0 renamed the app from "Emergent Complexity" to "Stutorials".
; The installer keys its folder, shortcuts and uninstall entry by product name,
; so an update from an older version installs Stutorials next to the old copy.
; Remove that old copy once the new one is in place. App data (bookmarks,
; settings) lives under the unchanged bundle identifier and is kept: the old
; uninstaller only deletes it when run with /DELETEAPPDATA.
!macro NSIS_HOOK_POSTINSTALL
  ReadRegStr $R0 SHCTX "Software\Microsoft\Windows\CurrentVersion\Uninstall\Emergent Complexity" "UninstallString"
  ${If} $R0 != ""
    ReadRegStr $R1 SHCTX "Software\Microsoft\Windows\CurrentVersion\Uninstall\Emergent Complexity" "InstallLocation"
    ; Both values are stored in quotes; strip them.
    StrCpy $R1 $R1 "" 1
    StrCpy $R1 $R1 -1
    ${If} $R1 != ""
    ${AndIf} $R1 != $INSTDIR
    ${AndIf} ${FileExists} "$R1\uninstall.exe"
      ; Updates (/UPDATE, as the in-app updater runs us) don't create shortcuts, and the old uninstaller removes the old
      ; ones, so recreate each one the user had under the new name.
      ${If} $UpdateMode = 1
      ${AndIf} ${FileExists} "$SMPROGRAMS\Emergent Complexity.lnk"
        CreateShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
      ${EndIf}
      ${If} $UpdateMode = 1
      ${AndIf} ${FileExists} "$DESKTOP\Emergent Complexity.lnk"
        CreateShortcut "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
      ${EndIf}
      DetailPrint "Removing the previous version (Emergent Complexity) from $R1"
      ; _?= runs the uninstaller in place and waits for it.
      ExecWait '"$R1\uninstall.exe" /S _?=$R1'
      Delete "$R1\uninstall.exe"
      RMDir "$R1"
    ${EndIf}
    ; If the old uninstaller is missing or failed, drop its stale entry.
    DeleteRegKey SHCTX "Software\Microsoft\Windows\CurrentVersion\Uninstall\Emergent Complexity"
  ${EndIf}
!macroend

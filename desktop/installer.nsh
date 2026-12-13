  !include "MUI2.nsh"
  !include "LogicLib.nsh"
  !include "nsDialogs.nsh"


  !macro customInit
    ClearErrors
    ReadRegDWORD $NileframeDesktopShortcut SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "NileframeDesktopShortcut"
    ${If} ${Errors}
      StrCpy $NileframeDesktopShortcut ${BST_CHECKED}
    ${EndIf}
    ClearErrors
    ReadRegDWORD $NileframeStartMenuShortcut SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "NileframeStartMenuShortcut"
    ${If} ${Errors}
      StrCpy $NileframeStartMenuShortcut ${BST_CHECKED}
    ${EndIf}
  !macroend

  !macro customWelcomePage
    !insertmacro MUI_PAGE_WELCOME
  !macroend

  !macro customPageAfterChangeDir
    Page custom NileframeShortcutsCreate NileframeShortcutsLeave
  !macroend

  # The custom include is loaded before electron-builder registers its plugin
  # folders. Defer function compilation until the standard header hook.
  !macro customHeader
  !ifndef BUILD_UNINSTALLER
  Var NileframeDesktopShortcut
  Var NileframeStartMenuShortcut
  Var NileframeDesktopCheckbox
  Var NileframeStartMenuCheckbox
  Var NileframeShortcutsDialog
  Function NileframeShortcutsCreate
    ${If} ${isUpdated}
      Abort
    ${EndIf}
    !insertmacro MUI_HEADER_TEXT "Shortcuts" "Choose where Nileframe should appear."
    nsDialogs::Create 1018
    Pop $NileframeShortcutsDialog
    ${If} $NileframeShortcutsDialog == error
      Abort
    ${EndIf}
    ${NSD_CreateLabel} 0 0 100% 24u "Select the shortcuts you want to create."
    Pop $0
    ${NSD_CreateCheckbox} 0 32u 100% 16u "Create a desktop shortcut"
    Pop $NileframeDesktopCheckbox
    ${NSD_SetState} $NileframeDesktopCheckbox $NileframeDesktopShortcut
    ${NSD_CreateCheckbox} 0 56u 100% 16u "Create a Start Menu shortcut"
    Pop $NileframeStartMenuCheckbox
    ${NSD_SetState} $NileframeStartMenuCheckbox $NileframeStartMenuShortcut
    ${NSD_CreateLabel} 0 94u 100% 36u "You can also open Nileframe directly from its installation folder."
    Pop $0
    nsDialogs::Show
  FunctionEnd

  Function NileframeShortcutsLeave
    ${NSD_GetState} $NileframeDesktopCheckbox $NileframeDesktopShortcut
    ${NSD_GetState} $NileframeStartMenuCheckbox $NileframeStartMenuShortcut
  FunctionEnd
  !endif
  !macroend

  !macro customInstall
    # Keep electron-builder's shortcut ownership/uninstall handling. Apply the
    # explicit choices after its normal creation/upgrade step, including when
    # the user re-enables a previously deleted shortcut during an upgrade.
    ${If} ${isNoDesktopShortcut}
      StrCpy $NileframeDesktopShortcut ${BST_UNCHECKED}
    ${EndIf}
    ${If} $NileframeDesktopShortcut == ${BST_CHECKED}
      ${IfNot} ${isUpdated}
        CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
        WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
      ${EndIf}
    ${Else}
      WinShell::UninstShortcut "$newDesktopLink"
      Delete "$newDesktopLink"
    ${EndIf}
    ${If} $NileframeStartMenuShortcut == ${BST_CHECKED}
      ${IfNot} ${isUpdated}
        !insertmacro createMenuDirectory
        CreateShortCut "$newStartMenuLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
        WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
      ${EndIf}
    ${Else}
      WinShell::UninstShortcut "$newStartMenuLink"
      Delete "$newStartMenuLink"
      !ifdef MENU_FILENAME
        RMDir "$SMPROGRAMS\${MENU_FILENAME}"
      !endif
    ${EndIf}
    # The finish-page launch checkbox must work when neither link is selected.
    StrCpy $launchLink "$appExe"
    WriteRegDWORD SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "NileframeDesktopShortcut" $NileframeDesktopShortcut
    WriteRegDWORD SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "NileframeStartMenuShortcut" $NileframeStartMenuShortcut
  !macroend

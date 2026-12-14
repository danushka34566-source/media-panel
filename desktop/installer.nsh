  !include "MUI2.nsh"
  !include "LogicLib.nsh"
  !include "nsDialogs.nsh"
  !include "WordFunc.nsh"
  !ifndef BUILD_UNINSTALLER
    Var NileframeMaintenanceScope
  !endif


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
    Page custom NileframeMaintenanceCreate NileframeMaintenanceLeave
  !macroend

  !macro customInstallMode
    !ifndef BUILD_UNINSTALLER
    ${If} $NileframeMaintenanceScope == "all"
      StrCpy $isForceMachineInstall "1"
    ${ElseIf} $NileframeMaintenanceScope == "user"
      StrCpy $isForceCurrentInstall "1"
    ${EndIf}
    !endif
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
  Var NileframeMaintenanceDialog
  Var NileframeInstallationChoice
  Var NileframeRepairChoice
  Var NileframeRemoveChoice
  Var NileframeMachineChoice
  Var NileframeInstalledVersion
  Var NileframeInstalledFolder
  Var NileframeVersionCompare

  Function NileframeMaintenanceSelect
    Pop $0
    ${NSD_GetText} $NileframeInstallationChoice $0
    ${If} $0 == "All users of this computer"
      StrCpy $NileframeMaintenanceScope "all"
      ReadRegStr $NileframeInstalledFolder HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
      ReadRegStr $NileframeInstalledVersion HKLM "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
    ${Else}
      StrCpy $NileframeMaintenanceScope "user"
      ReadRegStr $NileframeInstalledFolder HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
      ReadRegStr $NileframeInstalledVersion HKCU "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
    ${EndIf}
    ${If} $NileframeInstalledVersion == ""
      StrCpy $NileframeInstalledVersion "${VERSION}"
    ${EndIf}
    ${VersionCompare} "${VERSION}" "$NileframeInstalledVersion" $NileframeVersionCompare
    EnableWindow $NileframeRepairChoice 1
    ${NSD_SetText} $NileframeRepairChoice "Repair Nileframe $NileframeInstalledVersion"
    ${If} $NileframeVersionCompare == "1"
      ${NSD_SetText} $NileframeRepairChoice "Update from $NileframeInstalledVersion to ${VERSION}"
    ${ElseIf} $NileframeVersionCompare == "2"
      ${NSD_SetText} $NileframeRepairChoice "A newer version ($NileframeInstalledVersion) is installed. Use its installer to repair."
      EnableWindow $NileframeRepairChoice 0
    ${EndIf}
    ${NSD_SetState} $NileframeRemoveChoice ${BST_UNCHECKED}
    ${NSD_SetState} $NileframeRepairChoice ${BST_UNCHECKED}
    ${NSD_SetState} $NileframeMachineChoice ${BST_UNCHECKED}
    ${If} $NileframeVersionCompare != "2"
      ${NSD_SetState} $NileframeRepairChoice ${BST_CHECKED}
    ${EndIf}
    ShowWindow $NileframeMachineChoice ${SW_HIDE}
    ${If} $NileframeMaintenanceScope == "user"
    ${AndIf} $hasPerMachineInstallation == "0"
    ${AndIf} $NileframeVersionCompare != "2"
      ShowWindow $NileframeMachineChoice ${SW_SHOW}
    ${EndIf}
  FunctionEnd

  Function NileframeMaintenanceCreate
    ${If} ${isUpdated}
    ${OrIf} ${UAC_IsInnerInstance}
      Abort
    ${EndIf}
    ${If} $hasPerUserInstallation == "0"
    ${AndIf} $hasPerMachineInstallation == "0"
      Abort
    ${EndIf}
    !insertmacro MUI_HEADER_TEXT "Maintain Nileframe" "An existing installation was found on this computer."
    nsDialogs::Create 1018
    Pop $NileframeMaintenanceDialog
    ${If} $NileframeMaintenanceDialog == error
      Abort
    ${EndIf}
    ${NSD_CreateLabel} 0 0 100% 18u "Choose the installation to manage."
    Pop $0
    ${NSD_CreateDropList} 0 22u 100% 90u ""
    Pop $NileframeInstallationChoice
    ${If} $hasPerMachineInstallation == "1"
      ${NSD_CB_AddString} $NileframeInstallationChoice "All users of this computer"
      ${NSD_CB_SelectString} $NileframeInstallationChoice "All users of this computer"
    ${EndIf}
    ${If} $hasPerUserInstallation == "1"
      ${NSD_CB_AddString} $NileframeInstallationChoice "Only my Windows account"
      ${NSD_CB_SelectString} $NileframeInstallationChoice "Only my Windows account"
    ${EndIf}
    ${NSD_CreateRadioButton} 0 56u 100% 30u "Repair or update"
    Pop $NileframeRepairChoice
    ${NSD_CreateRadioButton} 0 92u 100% 20u "Uninstall Nileframe"
    Pop $NileframeRemoveChoice
    ${NSD_CreateRadioButton} 0 122u 100% 30u "Install for all users instead (requires administrator approval)"
    Pop $NileframeMachineChoice
    ${NSD_OnChange} $NileframeInstallationChoice NileframeMaintenanceSelect
    Push 0
    Call NileframeMaintenanceSelect
    nsDialogs::Show
  FunctionEnd

  Function NileframeMaintenanceLeave
    ${NSD_GetState} $NileframeRemoveChoice $0
    ${If} $0 == ${BST_CHECKED}
      IfFileExists "$NileframeInstalledFolder\${UNINSTALL_FILENAME}" 0 missingUninstaller
      ClearErrors
      ${If} $NileframeMaintenanceScope == "all"
        ExecShell "runas" "$NileframeInstalledFolder\${UNINSTALL_FILENAME}" "/allusers"
      ${Else}
        ExecShell "open" "$NileframeInstalledFolder\${UNINSTALL_FILENAME}" "/currentuser"
      ${EndIf}
      ${If} ${Errors}
        MessageBox MB_ICONEXCLAMATION "The uninstaller could not be opened. No changes were made."
        Abort
      ${EndIf}
      Quit
      missingUninstaller:
        MessageBox MB_ICONEXCLAMATION "The installed uninstaller is missing. Repair this installation first."
        Abort
    ${EndIf}
    ${NSD_GetState} $NileframeMachineChoice $0
    ${If} $0 == ${BST_CHECKED}
      StrCpy $NileframeMaintenanceScope "all"
    ${EndIf}
    ${If} $NileframeVersionCompare == "2"
      MessageBox MB_ICONINFORMATION "Use the newer version's installer to repair, or select Uninstall to remove this installation."
      Abort
    ${EndIf}
  FunctionEnd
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

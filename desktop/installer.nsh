; A small page added to the maintained electron-builder assisted installer.
; The standard installer still creates shortcuts and uninstall registration.
!ifndef BUILD_UNINSTALLER
  !include nsDialogs.nsh

  Var ChenxiDesktopCheckbox
  Var ChenxiDesktopChoice

  !macro customPageAfterChangeDir
    Page custom ChenxiShortcutsPage ChenxiShortcutsPageLeave

    Function ChenxiShortcutsPage
      ${If} ${Silent}
        Abort
      ${EndIf}
      ${If} ${isUpdated}
        Abort
      ${EndIf}
      !insertmacro MUI_HEADER_TEXT "快捷方式" "选择安装后使用晨曦题库的方式。"
      nsDialogs::Create 1018
      Pop $0
      ${If} $0 == error
        Abort
      ${EndIf}
      ${NSD_CreateLabel} 0 0 100% 24u "开始菜单会保留晨曦题库入口，你也可以创建桌面快捷方式。"
      Pop $0
      ${NSD_CreateCheckbox} 0 36u 100% 16u "创建桌面快捷方式"
      Pop $ChenxiDesktopCheckbox
      ${If} $ChenxiDesktopChoice == "unchecked"
        ${NSD_Uncheck} $ChenxiDesktopCheckbox
      ${Else}
        ${NSD_Check} $ChenxiDesktopCheckbox
      ${EndIf}
      nsDialogs::Show
    FunctionEnd

    Function ChenxiShortcutsPageLeave
      ${NSD_GetState} $ChenxiDesktopCheckbox $0
      ${If} $0 == ${BST_CHECKED}
        StrCpy $ChenxiDesktopChoice "checked"
      ${Else}
        StrCpy $ChenxiDesktopChoice "unchecked"
      ${EndIf}
    FunctionEnd
  !macroend

  !macro customInstall
    ; This hook runs after electron-builder creates this application's link.
    ; Only remove that link when the person explicitly unchecked the option.
    ${If} $ChenxiDesktopChoice == "unchecked"
      Delete "$newDesktopLink"
      System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
    ${EndIf}
  !macroend
!endif

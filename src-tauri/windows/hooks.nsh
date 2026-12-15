; Hooks for My Player NSIS installer.
; Upgrade handling and per-user file association registration live here.

!macro NSIS_HOOK_PREINSTALL
  ; Use the existing installation directory when the user did not pass /D=.
  ${If} $CmdLineInstallDir == ""
    ReadRegStr $R0 SHCTX "${MANUPRODUCTKEY}" ""
    ${If} $R0 != ""
      StrCpy $INSTDIR $R0
    ${EndIf}
  ${EndIf}

  ; Do not uninstall the previous version before copying files. Installing over
  ; the existing directory keeps the old application usable if this install fails.
  ; Recreate the directory in case an earlier uninstall removed it.
  CreateDirectory "$INSTDIR"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Register a stable ProgID and application identity. These entries do not
  ; change the default handler for any extension.
  WriteRegStr SHCTX "Software\Classes\MyPlayer.Media" "" "My Player media file"
  WriteRegStr SHCTX "Software\Classes\MyPlayer.Media\DefaultIcon" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
  WriteRegStr SHCTX "Software\Classes\MyPlayer.Media\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""

  ; Remove the older Applications\<exe> registration. Keeping both that key and
  ; the ProgID made Windows show My Player twice in Open With.
  DeleteRegKey SHCTX "Software\Classes\Applications\${MAINBINARYNAME}"

  ; Make My Player available in Open With without taking over existing defaults.
  WriteRegStr SHCTX "Software\Classes\.mp4\OpenWithProgids" "MyPlayer.Media" ""
  WriteRegStr SHCTX "Software\Classes\.mkv\OpenWithProgids" "MyPlayer.Media" ""
  WriteRegStr SHCTX "Software\Classes\.avi\OpenWithProgids" "MyPlayer.Media" ""
  WriteRegStr SHCTX "Software\Classes\.mov\OpenWithProgids" "MyPlayer.Media" ""
  WriteRegStr SHCTX "Software\Classes\.webm\OpenWithProgids" "MyPlayer.Media" ""
  WriteRegStr SHCTX "Software\Classes\.wmv\OpenWithProgids" "MyPlayer.Media" ""
  WriteRegStr SHCTX "Software\Classes\.m4v\OpenWithProgids" "MyPlayer.Media" ""
  WriteRegStr SHCTX "Software\Classes\.ts\OpenWithProgids" "MyPlayer.Media" ""
  WriteRegStr SHCTX "Software\Classes\.flv\OpenWithProgids" "MyPlayer.Media" ""
  WriteRegStr SHCTX "Software\Classes\.mp3\OpenWithProgids" "MyPlayer.Media" ""
  WriteRegStr SHCTX "Software\Classes\.wav\OpenWithProgids" "MyPlayer.Media" ""
  WriteRegStr SHCTX "Software\Classes\.flac\OpenWithProgids" "MyPlayer.Media" ""
  WriteRegStr SHCTX "Software\Classes\.aac\OpenWithProgids" "MyPlayer.Media" ""

  WriteRegStr SHCTX "Software\MyPlayer\Capabilities" "ApplicationName" "My Player"
  WriteRegStr SHCTX "Software\MyPlayer\Capabilities" "ApplicationDescription" "My Player media player"

  WriteRegStr SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".mp4" "MyPlayer.Media"
  WriteRegStr SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".mkv" "MyPlayer.Media"
  WriteRegStr SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".avi" "MyPlayer.Media"
  WriteRegStr SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".mov" "MyPlayer.Media"
  WriteRegStr SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".webm" "MyPlayer.Media"
  WriteRegStr SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".wmv" "MyPlayer.Media"
  WriteRegStr SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".m4v" "MyPlayer.Media"
  WriteRegStr SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".ts" "MyPlayer.Media"
  WriteRegStr SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".flv" "MyPlayer.Media"
  WriteRegStr SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".mp3" "MyPlayer.Media"
  WriteRegStr SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".wav" "MyPlayer.Media"
  WriteRegStr SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".flac" "MyPlayer.Media"
  WriteRegStr SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".aac" "MyPlayer.Media"

  WriteRegStr SHCTX "Software\RegisteredApplications" "My Player" "Software\MyPlayer\Capabilities"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ; Remove only My Player's own registration entries.
  DeleteRegKey SHCTX "Software\Classes\MyPlayer.Media"
  DeleteRegKey SHCTX "Software\Classes\Applications\${MAINBINARYNAME}"

  DeleteRegValue SHCTX "Software\Classes\.mp4\OpenWithProgids" "MyPlayer.Media"
  DeleteRegValue SHCTX "Software\Classes\.mkv\OpenWithProgids" "MyPlayer.Media"
  DeleteRegValue SHCTX "Software\Classes\.avi\OpenWithProgids" "MyPlayer.Media"
  DeleteRegValue SHCTX "Software\Classes\.mov\OpenWithProgids" "MyPlayer.Media"
  DeleteRegValue SHCTX "Software\Classes\.webm\OpenWithProgids" "MyPlayer.Media"
  DeleteRegValue SHCTX "Software\Classes\.wmv\OpenWithProgids" "MyPlayer.Media"
  DeleteRegValue SHCTX "Software\Classes\.m4v\OpenWithProgids" "MyPlayer.Media"
  DeleteRegValue SHCTX "Software\Classes\.ts\OpenWithProgids" "MyPlayer.Media"
  DeleteRegValue SHCTX "Software\Classes\.flv\OpenWithProgids" "MyPlayer.Media"
  DeleteRegValue SHCTX "Software\Classes\.mp3\OpenWithProgids" "MyPlayer.Media"
  DeleteRegValue SHCTX "Software\Classes\.wav\OpenWithProgids" "MyPlayer.Media"
  DeleteRegValue SHCTX "Software\Classes\.flac\OpenWithProgids" "MyPlayer.Media"
  DeleteRegValue SHCTX "Software\Classes\.aac\OpenWithProgids" "MyPlayer.Media"

  DeleteRegKey /ifempty SHCTX "Software\Classes\.mp4\OpenWithProgids"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.mkv\OpenWithProgids"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.avi\OpenWithProgids"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.mov\OpenWithProgids"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.webm\OpenWithProgids"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.wmv\OpenWithProgids"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.m4v\OpenWithProgids"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.ts\OpenWithProgids"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.flv\OpenWithProgids"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.mp3\OpenWithProgids"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.wav\OpenWithProgids"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.flac\OpenWithProgids"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.aac\OpenWithProgids"

  DeleteRegValue SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".mp4"
  DeleteRegValue SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".mkv"
  DeleteRegValue SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".avi"
  DeleteRegValue SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".mov"
  DeleteRegValue SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".webm"
  DeleteRegValue SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".wmv"
  DeleteRegValue SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".m4v"
  DeleteRegValue SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".ts"
  DeleteRegValue SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".flv"
  DeleteRegValue SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".mp3"
  DeleteRegValue SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".wav"
  DeleteRegValue SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".flac"
  DeleteRegValue SHCTX "Software\MyPlayer\Capabilities\FileAssociations" ".aac"

  DeleteRegKey /ifempty SHCTX "Software\MyPlayer\Capabilities\FileAssociations"
  DeleteRegKey /ifempty SHCTX "Software\MyPlayer\Capabilities"
  DeleteRegKey /ifempty SHCTX "Software\MyPlayer"

  DeleteRegValue SHCTX "Software\RegisteredApplications" "My Player"
!macroend
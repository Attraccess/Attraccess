; electron-builder starts the app after an interactive install and with --force-run, but not after a plain silent one
; (/S), which is how some versions of the app update themselves.
!macro customInstall
  ${if} ${Silent}
  ${andIfNot} ${isForceRun}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
  ${endIf}
!macroend

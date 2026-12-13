param([Parameter(Mandatory=$true)][string]$RunFolder)
. (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'common.ps1')
Test-Manifest $RunFolder

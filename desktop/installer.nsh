; Installeur d'AstraViewer (electron-builder, NSIS) : page « Installer aussi l'IA locale (Ollama) ».
; Case cochée par défaut ; page sautée si Ollama est déjà installé. L'installation d'Ollama se fait
; après celle d'AstraViewer, sans la bloquer : une fenêtre montre le téléchargement, puis l'installeur
; officiel d'Ollama s'ouvre. Lors d'une mise à jour automatique (silencieuse), la page n'est pas
; montrée : rien n'est installé en plus.
; Ce fichier est lu avant l'interface de NSIS (MUI2) : les fonctions de la page sont donc définies
; dans `customPageAfterChangeDir`, insérée plus tard, avec les autres pages.

!ifndef BUILD_UNINSTALLER
  !include nsDialogs.nsh
  !include LogicLib.nsh

  Var OllamaCheckbox
  Var InstallOllama

  ; Textes selon la langue de l'installeur (1036 = français).
  !macro AstraText VAR FR EN
    ${If} $LANGUAGE == 1036
      StrCpy ${VAR} "${FR}"
    ${Else}
      StrCpy ${VAR} "${EN}"
    ${EndIf}
  !macroend

  !macro customPageAfterChangeDir
    Page custom OllamaPageCreate OllamaPageLeave

    Function OllamaPageCreate
      StrCpy $InstallOllama ${BST_UNCHECKED}
      IfFileExists "$LOCALAPPDATA\Programs\Ollama\ollama.exe" 0 +2
        Abort
      !insertmacro AstraText $1 "IA locale gratuite" "Free local AI"
      !insertmacro AstraText $2 "Pour créer par prompt sans abonnement." "To create with prompts, without a subscription."
      !insertmacro MUI_HEADER_TEXT $1 $2
      nsDialogs::Create 1018
      Pop $0
      !insertmacro AstraText $1 "AstraViewer se pilote en décrivant ce que vous voulez. L'IA qui comprend ces descriptions peut tourner sur cet ordinateur, gratuitement, avec Ollama (téléchargement d'environ 1 Go, puis le modèle de 5 Go se télécharge d'un clic dans AstraViewer).$\r$\n$\r$\nVous pouvez aussi utiliser Claude ou ChatGPT avec une clé d'API (payant), ou seulement les réglages manuels." "AstraViewer is driven by describing what you want. The AI that understands these descriptions can run on this computer, for free, with Ollama (about 1 GB download, then the 5 GB model downloads in one click in AstraViewer).$\r$\n$\r$\nYou can also use Claude or ChatGPT with an API key (paid), or only the manual settings."
      ${NSD_CreateLabel} 0 0 100% 72u $1
      Pop $0
      !insertmacro AstraText $1 "Installer aussi l'IA locale gratuite (Ollama)" "Also install the free local AI (Ollama)"
      ${NSD_CreateCheckbox} 0 84u 100% 12u $1
      Pop $OllamaCheckbox
      ${NSD_Check} $OllamaCheckbox
      nsDialogs::Show
    FunctionEnd

    Function OllamaPageLeave
      ${NSD_GetState} $OllamaCheckbox $InstallOllama
    FunctionEnd
  !macroend

  !macro customInstall
    ${If} $InstallOllama == ${BST_CHECKED}
      ; Sans apostrophe droite : le texte est placé dans une chaîne PowerShell entre apostrophes.
      !insertmacro AstraText $1 "Téléchargement de Ollama (IA locale)... Son installeur va ensuite s’ouvrir." "Downloading Ollama (local AI)... Its installer will open next."
      ; curl.exe est fourni avec Windows 10 et 11 ; la fenêtre montre la progression.
      Exec `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$$Host.UI.RawUI.WindowTitle = 'Ollama'; Write-Host '$1'; $$f = Join-Path $$env:TEMP 'OllamaSetup.exe'; curl.exe -L --fail -o $$f https://ollama.com/download/OllamaSetup.exe; if ($$LASTEXITCODE -eq 0) { Start-Process $$f } else { Start-Process https://ollama.com/download; Start-Sleep 5 }"`
    ${EndIf}
  !macroend
!endif

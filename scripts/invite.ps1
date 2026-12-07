# Cree un compte hugzik pour un pote et affiche son lien d'invitation (a lui envoyer par message).
#   .\scripts\invite.ps1 julie            nouveau compte
#   .\scripts\invite.ps1 julie -Reset     nouveau lien pour un compte existant (l'ancien ne marche plus)
param(
  [Parameter(Mandatory = $true)][string]$Name,
  [switch]$Reset,
  [string]$Key = "$HOME\.ssh\skaterider_backoffice_deploy",
  [string]$Vps = "ubuntu@51.210.46.44"
)
$ErrorActionPreference = 'Stop'
if ($Name -notmatch '^[\w.-]{1,40}$') { throw "Nom invalide (lettres, chiffres, . _ -)" }
$flag = if ($Reset) { "--reset" } else { "" }
$res = ssh -i $Key $Vps "/home/sites/hugzik/invite.sh $Name $flag" | ConvertFrom-Json
if (-not $res.invite) { throw "Refuse : $($res.detail)" }
Write-Host "Lien d'invitation de $($res.name) :"
Write-Host $res.invite

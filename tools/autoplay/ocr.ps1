# ocr.ps1 <png> -> JSON [{text,x,y,w,h}] per line (Windows.Media.Ocr, zh-Hant-TW)
param([Parameter(ValueFromRemainingArguments=$true)][string[]]$Paths)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Media.Ocr.OcrEngine,Windows.Media.Ocr,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$null=[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$asTask=([System.WindowsRuntimeSystemExtensions].GetMethods()|?{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'})[0]
function Await($op,$t){$m=$asTask.MakeGenericMethod($t);$x=$m.Invoke($null,@($op));$x.Wait()|Out-Null;$x.Result}
$null=[Windows.Globalization.Language,Windows.Globalization,ContentType=WindowsRuntime]
$e=[Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new("zh-Hant-TW"))
$all=foreach($P in $Paths){
$f=Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync((Resolve-Path $P).Path)) ([Windows.Storage.StorageFile])
$s=Await ($f.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$d=Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($s)) ([Windows.Graphics.Imaging.BitmapDecoder])
$b=Await ($d.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$r=Await ($e.RecognizeAsync($b)) ([Windows.Media.Ocr.OcrResult])
$out=foreach($l in $r.Lines){$ws=$l.Words;$x0=($ws|%{$_.BoundingRect.X}|measure -Min).Minimum;$y0=($ws|%{$_.BoundingRect.Y}|measure -Min).Minimum;$x1=($ws|%{$_.BoundingRect.X+$_.BoundingRect.Width}|measure -Max).Maximum;$y1=($ws|%{$_.BoundingRect.Y+$_.BoundingRect.Height}|measure -Max).Maximum
 [pscustomobject]@{text=(($ws|%{$_.Text}) -join '');x=[int]$x0;y=[int]$y0;w=[int]($x1-$x0);h=[int]($y1-$y0)}}
[pscustomobject]@{lines=@($out)}
}
[Console]::OutputEncoding=[Text.Encoding]::UTF8
ConvertTo-Json -InputObject @($all) -Depth 5 -Compress

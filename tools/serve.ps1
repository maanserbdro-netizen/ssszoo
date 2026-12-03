# =========================================================
#  خادم محلي بسيط لتجربة قلم على الحاسوب
#  التشغيل:  powershell -ExecutionPolicy Bypass -File tools/serve.ps1
#  العنوان:  http://localhost:4173/
#  للوصول من الهاتف على نفس الشبكة:  -Lan   (يتطلب تشغيل PowerShell كمسؤول)
# =========================================================

param(
    [int]$Port = 4173,
    [string]$Root = (Join-Path $PSScriptRoot '..'),
    [switch]$Lan
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

$Root = (Resolve-Path $Root).Path

$mime = @{
    '.html'        = 'text/html; charset=utf-8'
    '.htm'         = 'text/html; charset=utf-8'
    '.css'         = 'text/css; charset=utf-8'
    '.js'          = 'text/javascript; charset=utf-8'
    '.mjs'         = 'text/javascript; charset=utf-8'
    '.json'        = 'application/json; charset=utf-8'
    '.webmanifest' = 'application/manifest+json; charset=utf-8'
    '.png'         = 'image/png'
    '.jpg'         = 'image/jpeg'
    '.jpeg'        = 'image/jpeg'
    '.svg'         = 'image/svg+xml'
    '.ico'         = 'image/x-icon'
    '.woff2'       = 'font/woff2'
    '.woff'        = 'font/woff'
    '.ttf'         = 'font/ttf'
    '.txt'         = 'text/plain; charset=utf-8'
    '.map'         = 'application/json; charset=utf-8'
}

$listener = New-Object System.Net.HttpListener
if ($Lan) {
    $prefix = "http://+:$Port/"
} else {
    $prefix = "http://localhost:$Port/"
}
$listener.Prefixes.Add($prefix)

try {
    $listener.Start()
} catch {
    Write-Host "تعذّر تشغيل الخادم على المنفذ $Port." -ForegroundColor Red
    if ($Lan) {
        Write-Host "الوصول من الشبكة (-Lan) يتطلب تشغيل PowerShell كمسؤول." -ForegroundColor Yellow
    } else {
        Write-Host "ربما المنفذ مستخدم من برنامج آخر. جرّب:  -Port 4174" -ForegroundColor Yellow
    }
    exit 1
}

Write-Host ""
Write-Host "  قلم — خادم محلي يعمل الآن" -ForegroundColor Green
Write-Host "  $prefix" -ForegroundColor Cyan
Write-Host "  الجذر: $Root" -ForegroundColor DarkGray
Write-Host ""
if ($Lan) {
    Write-Host "  على الهاتف (نفس شبكة Wi-Fi) استخدم أحد عناوين IPv4 لهذا الجهاز:" -ForegroundColor Yellow
    Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
        ForEach-Object { Write-Host ("    http://{0}:{1}/" -f $_.IPAddress, $Port) -ForegroundColor Cyan }
    Write-Host ""
    Write-Host "  تنبيه: الميكروفون وتثبيت التطبيق يحتاجان HTTPS، ويعملان على localhost فقط في الوضع المحلي." -ForegroundColor Yellow
} else {
    Write-Host "  هذا الوضع متاح على هذا الجهاز فقط (localhost)." -ForegroundColor DarkGray
    Write-Host "  لفتحه على الهاتف استخدم استضافة HTTPS أو نفقاً آمناً، أو أعد التشغيل مع -Lan كمسؤول." -ForegroundColor DarkGray
}
Write-Host "  للإيقاف اضغط Ctrl+C" -ForegroundColor DarkGray
Write-Host ""

try {
    while ($listener.IsListening) {
        $body = $null
        $context = $listener.GetContext()
        $request = $context.Request
        $response = $context.Response

        $response.Headers['Cache-Control'] = 'no-store, must-revalidate'
        $response.Headers['Access-Control-Allow-Origin'] = '*'

        $relative = [System.Uri]::UnescapeDataString($request.Url.AbsolutePath.TrimStart('/'))
        if ([string]::IsNullOrWhiteSpace($relative)) { $relative = 'index.html' }
        $relative = $relative -replace '/', [System.IO.Path]::DirectorySeparatorChar

        $full = [System.IO.Path]::GetFullPath((Join-Path $Root $relative))

        if (-not $full.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase)) {
            $response.StatusCode = 403
            $response.ContentType = 'text/plain; charset=utf-8'
            $body = [System.Text.Encoding]::UTF8.GetBytes('403 Forbidden')
        }
        elseif (Test-Path $full -PathType Container) {
            $index = Join-Path $full 'index.html'
            if (Test-Path $index -PathType Leaf) {
                $full = $index
            } else {
                $response.StatusCode = 403
                $response.ContentType = 'text/plain; charset=utf-8'
                $body = [System.Text.Encoding]::UTF8.GetBytes('403 Directory listing is disabled')
            }
        }

        if ($null -eq $body) {
            if (Test-Path $full -PathType Leaf) {
                $ext = [System.IO.Path]::GetExtension($full).ToLowerInvariant()
                $type = $mime[$ext]
                if (-not $type) { $type = 'application/octet-stream' }
                $bytes = [System.IO.File]::ReadAllBytes($full)
                $response.StatusCode = 200
                $response.ContentType = $type
                $response.ContentLength64 = $bytes.Length
                $response.OutputStream.Write($bytes, 0, $bytes.Length)
            } else {
                $response.StatusCode = 404
                $response.ContentType = 'text/html; charset=utf-8'
                $body = [System.Text.Encoding]::UTF8.GetBytes(
                    '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">' +
                    '<body style="font-family:Tahoma;text-align:center;padding-top:60px">' +
                    '<h1>404</h1><p>الملف غير موجود: ' + [System.Net.WebUtility]::HtmlEncode($relative) + '</p>' +
                    '<p><a href="/">العودة للرئيسية</a></p></body></html>'
                )
                $response.ContentLength64 = $body.Length
                $response.OutputStream.Write($body, 0, $body.Length)
            }
        }
        else {
            $response.ContentLength64 = $body.Length
            $response.OutputStream.Write($body, 0, $body.Length)
        }

        try { $response.OutputStream.Close() } catch { }
        try { $response.Close() } catch { }
    }
}
finally {
    try { $listener.Stop() } catch { }
    try { $listener.Close() } catch { }
}

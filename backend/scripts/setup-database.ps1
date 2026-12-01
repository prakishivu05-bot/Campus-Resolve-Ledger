# =============================================================================
# Script: setup-database.ps1
# Project: Campus Resolve Ledger
# Purpose: Interactive local database setup and migration execution
# STRICT GUARANTEE: Operates solely on campus_resolve_ledger_crl.
#                   Never touches previous database 'campus_resolve_ledger'.
# =============================================================================

$ErrorActionPreference = "Stop"

# -----------------------------------------------------------------------------
# Encoding Configuration: Ensure UTF-8 pipeline fidelity
# -----------------------------------------------------------------------------
$origOutputEncoding = $OutputEncoding
$origConsoleEncoding = [Console]::OutputEncoding

$OutputEncoding = [System.Text.Encoding]::UTF8
try {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
} catch {
    # Non-fatal if host environment does not allow console code-page change
}

# -----------------------------------------------------------------------------
# Locate MySQL CLI binary
# -----------------------------------------------------------------------------
$mysqlPath = "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe"
if (-not (Test-Path $mysqlPath)) {
    $mysqlCmd = Get-Command mysql -ErrorAction SilentlyContinue
    if ($mysqlCmd) {
        $mysqlPath = $mysqlCmd.Source
    } else {
        Write-Error "MySQL CLI (mysql.exe) not found at default path or in PATH."
        exit 1
    }
}

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "Campus Resolve Ledger - Local MySQL Setup" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "Target Database: campus_resolve_ledger_crl" -ForegroundColor Green
Write-Host "MySQL CLI: $mysqlPath" -ForegroundColor Gray
Write-Host ""

# -----------------------------------------------------------------------------
# Helper Functions
# -----------------------------------------------------------------------------

function Format-MySqlStringLiteral([string]$val) {
    if ($val -match '[\r\n\x00-\x1F\x7F]') {
        Write-Error "Password contains prohibited control characters or line breaks."
        exit 1
    }
    # In MySQL string literals enclosed in single quotes:
    # 1. Backslashes must be escaped as \\
    # 2. Single quotes must be escaped as ''
    $escaped = $val.Replace('\', '\\').Replace("'", "''")
    return $escaped
}

try {
    # 1. Prompt for MySQL root password securely
    Write-Host "[1/6] Authentication" -ForegroundColor Yellow
    $rootPassSecure = Read-Host -Prompt "Enter MySQL root password" -AsSecureString
    $rootPass = [System.Net.NetworkCredential]::new("", $rootPassSecure).Password

    # 2. Prompt for application and migration passwords securely
    Write-Host ""
    Write-Host "[2/6] User Provisioning" -ForegroundColor Yellow
    $appPassSecure = Read-Host -Prompt "Enter password for 'crl_app' user" -AsSecureString
    $appPass = [System.Net.NetworkCredential]::new("", $appPassSecure).Password

    $migratorPassSecure = Read-Host -Prompt "Enter password for 'crl_migrator' user" -AsSecureString
    $migratorPass = [System.Net.NetworkCredential]::new("", $migratorPassSecure).Password

    if ([string]::IsNullOrWhiteSpace($appPass) -or [string]::IsNullOrWhiteSpace($migratorPass)) {
        Write-Error "Passwords for crl_app and crl_migrator must not be empty."
        exit 1
    }

    # Format passwords safely for SQL without PowerShell variable interpolation
    $escapedMigratorPass = Format-MySqlStringLiteral $migratorPass
    $escapedAppPass = Format-MySqlStringLiteral $appPass

    # 3. Create target database and scoped users using root
    Write-Host ""
    Write-Host "[3/6] Creating database and dedicated users..." -ForegroundColor Yellow

    # Template uses literal single quotes and placeholder markers to prevent PowerShell variable expansion
    $initSqlTemplate = @'
CREATE DATABASE IF NOT EXISTS `campus_resolve_ledger_crl`
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

CREATE USER IF NOT EXISTS 'crl_migrator'@'localhost' IDENTIFIED BY '__MIGRATOR_PASS__';
ALTER USER 'crl_migrator'@'localhost' IDENTIFIED BY '__MIGRATOR_PASS__';
GRANT ALL PRIVILEGES ON `campus_resolve_ledger_crl`.* TO 'crl_migrator'@'localhost';

CREATE USER IF NOT EXISTS 'crl_app'@'localhost' IDENTIFIED BY '__APP_PASS__';
ALTER USER 'crl_app'@'localhost' IDENTIFIED BY '__APP_PASS__';
GRANT SELECT, INSERT, UPDATE, DELETE ON `campus_resolve_ledger_crl`.* TO 'crl_app'@'localhost';

FLUSH PRIVILEGES;
'@

    $initSql = $initSqlTemplate.Replace('__MIGRATOR_PASS__', $escapedMigratorPass).Replace('__APP_PASS__', $escapedAppPass)

    $env:MYSQL_PWD = $rootPass
    try {
        $initSql | & $mysqlPath -u root --default-character-set=utf8mb4
        $initExitCode = $LASTEXITCODE
        if ($initExitCode -ne 0) {
            Write-Error "Database and user initialization failed with MySQL exit code $initExitCode."
            exit $initExitCode
        }
        Write-Host " Database 'campus_resolve_ledger_crl' and users created." -ForegroundColor Green
    } finally {
        $env:MYSQL_PWD = $null
    }

    # 4. Execute migrations in dependency order using crl_migrator
    Write-Host ""
    Write-Host "[4/6] Executing migrations using 'crl_migrator'..." -ForegroundColor Yellow

    $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
    $backendDir = Split-Path -Parent $scriptDir
    $migrationsDir = Join-Path $backendDir "migrations"

    $migrationFiles = @(
        "001_initial_schema.sql",
        "002_seed_reference_data.sql",
        "003_add_student_identifier_unique.sql"
    )

    $env:MYSQL_PWD = $migratorPass
    try {
        foreach ($file in $migrationFiles) {
            $filePath = Join-Path $migrationsDir $file
            if (-not (Test-Path $filePath)) {
                Write-Error "Migration file missing: $filePath"
                exit 1
            }

            # Pre-flight check specifically for Migration 003
            if ($file -eq "003_add_student_identifier_unique.sql") {
                Write-Host "  -> Running pre-flight check for duplicate student identifiers..." -ForegroundColor Gray
                
                $dupCheckSql = @'
SELECT student_identifier, COUNT(*) AS duplicate_count 
FROM users 
WHERE student_identifier IS NOT NULL 
GROUP BY student_identifier 
HAVING COUNT(*) > 1;
'@
                
                $dupResults = $dupCheckSql | & $mysqlPath -u crl_migrator -D campus_resolve_ledger_crl --default-character-set=utf8mb4 --batch --skip-column-names
                $dupExitCode = $LASTEXITCODE
                if ($dupExitCode -ne 0) {
                    Write-Error "Pre-flight duplicate check failed with MySQL exit code $dupExitCode."
                    exit $dupExitCode
                }

                if (-not [string]::IsNullOrWhiteSpace($dupResults)) {
                    Write-Error "PRE-FLIGHT FAILED: Duplicate non-NULL student_identifier values detected in users table. Aborting migration 003 to prevent constraint violation.`nDuplicate records:`n$dupResults"
                    exit 1
                }
                Write-Host "     Pre-flight check passed: No duplicate student identifiers found." -ForegroundColor Green
            }

            Write-Host "  -> Executing $file..." -ForegroundColor Gray
            Get-Content -Raw -Encoding UTF8 $filePath | & $mysqlPath -u crl_migrator -D campus_resolve_ledger_crl --default-character-set=utf8mb4
            $migrationExitCode = $LASTEXITCODE
            if ($migrationExitCode -ne 0) {
                Write-Error "CRITICAL: Migration '$file' failed with MySQL exit code $migrationExitCode. Halting further migration execution."
                exit $migrationExitCode
            }
            Write-Host "     $file executed successfully." -ForegroundColor Green
        }
    } finally {
        $env:MYSQL_PWD = $null
    }

    # 5. Configure backend/.env with protection for existing files
    Write-Host ""
    Write-Host "[5/6] Writing backend/.env configuration..." -ForegroundColor Yellow

    $envPath = Join-Path $backendDir ".env"
    if (Test-Path $envPath) {
        Write-Host "  -> Existing backend/.env file found. Creating timestamped backup..." -ForegroundColor Yellow
        $timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
        $backupPath = Join-Path $backendDir ".env.backup.$timestamp"
        
        $counter = 1
        while (Test-Path $backupPath) {
            $backupPath = Join-Path $backendDir ".env.backup.${timestamp}_$counter"
            $counter++
        }

        Copy-Item -Path $envPath -Destination $backupPath -Force
        if (-not (Test-Path $backupPath)) {
            Write-Error "CRITICAL: Failed to create backup of existing .env file. Aborting before write."
            exit 1
        }
        Write-Host "     Existing .env safely backed up to $(Split-Path -Leaf $backupPath)." -ForegroundColor Green
    }

    $jwtSecret = [System.Guid]::NewGuid().ToString("N") + [System.Guid]::NewGuid().ToString("N")
    $escapedEnvPass = $appPass.Replace('\', '\\').Replace('"', '\"')

    $envContent = @"
PORT=5000
NODE_ENV=development

# MySQL Database Configuration
DB_HOST=localhost
DB_PORT=3306
DB_USER=crl_app
DB_PASSWORD="$escapedEnvPass"
DB_NAME=campus_resolve_ledger_crl
DB_CONNECTION_LIMIT=10

# JWT Authentication
JWT_SECRET=$jwtSecret
JWT_EXPIRES_IN=1d

# Allowed Frontend Client URL for CORS
CLIENT_URL=http://localhost:5173
"@

    Set-Content -Path $envPath -Value $envContent -Encoding UTF8
    Write-Host " backend/.env generated with crl_app credentials." -ForegroundColor Green

    # 6. Run verification
    Write-Host ""
    Write-Host "[6/6] Verifying connection and integrity..." -ForegroundColor Yellow
    Set-Location $backendDir
    
    node src/config/test-connection.js
    $testExitCode = $LASTEXITCODE
    if ($testExitCode -ne 0) {
        Write-Error "test-connection.js failed with exit code $testExitCode."
        exit $testExitCode
    }

    $env:VERIFY_DB_USER = "crl_migrator"
    $env:VERIFY_DB_PASSWORD = $migratorPass
    try {
        node src/config/verify-database.js
        $verifyExitCode = $LASTEXITCODE
        if ($verifyExitCode -ne 0) {
            Write-Error "verify-database.js failed with exit code $verifyExitCode."
            exit $verifyExitCode
        }
    } finally {
        $env:VERIFY_DB_USER = $null
        $env:VERIFY_DB_PASSWORD = $null
    }

    Write-Host ""
    Write-Host "============================================================" -ForegroundColor Cyan
    Write-Host "Setup Completed Successfully!" -ForegroundColor Green
    Write-Host "============================================================" -ForegroundColor Cyan

} finally {
    # Restore original pipeline and console encodings
    $OutputEncoding = $origOutputEncoding
    try {
        [Console]::OutputEncoding = $origConsoleEncoding
    } catch {
        # Non-fatal
    }
}

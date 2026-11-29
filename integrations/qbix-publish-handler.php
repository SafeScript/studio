<?php
require_once __DIR__ . '/QbixProjectGuard.php';
/**
 * Call from a POST-only Qbix route after normal app bootstrap.
 * $authorize MUST verify CSRF, current user and ownership of a server-resolved
 * project ID; do not take authorization callbacks or ownership from request JSON.
 * $save writes only the validated content blob to that already-authorized project.
 */
function SafeStudio_handlePublishRequest($authorize, $save, $validateSafeScript, $allowedTools = null)
{
    if (!isset($_SERVER['REQUEST_METHOD']) || $_SERVER['REQUEST_METHOD'] !== 'POST') throw new RuntimeException('POST required');
    $input = file_get_contents('php://input', false, null, 0, 8388609);
    if ($input === false || strlen($input)>8388608) throw new InvalidArgumentException('Project exceeds 8 MiB');
    return SafeStudio_ProjectGuard::publish($input, $authorize, $save, $validateSafeScript, $allowedTools);
}

<?php
/**
 * Server-side validation for Safe Studio publication. Load after Qbix bootstrap.
 * Authorization, CSRF checks, project ownership and the actual save belong to the host.
 * Q_Embed_Sanitizer is used for HTML grammar/attribute/URL validation. Styling is
 * extracted, separately validated, and restored after the strict embed pass.
 */
class SafeStudio_ProjectGuard
{
    private static function policy() {
        return json_decode(file_get_contents(dirname(__DIR__) . '/security/policy.json'), true);
    }
    private static function reject($message) { throw new InvalidArgumentException('Safe Studio: ' . $message); }
    private static function css($value) {
        if (!is_string($value)) self::reject('CSS must be a string');
        if (preg_match('/[<>@{}\\\\]|(?:url|image-set|cross-fade|paint|expression)\s*\(|-moz-binding|behavior\s*:/i', $value)) self::reject('unsafe CSS');
        return $value;
    }
    public static function html($html) {
        if (!class_exists('Q_Embed_Sanitizer') || !class_exists('DOMDocument')) throw new RuntimeException('Qbix embed sanitizer and DOM extension are required');
        $policy = self::policy();
        if (!is_string($html) || strlen($html) > $policy['maxHTMLBytes']) self::reject('HTML size limit');
        if (preg_match('/<!DOCTYPE|<!ENTITY|<\?/i', $html)) self::reject('document declarations are not page content');
        $doc = new DOMDocument('1.0', 'UTF-8');
        $previous = libxml_use_internal_errors(true);
        $doc->loadHTML('<?xml encoding="UTF-8"><div id="__studio_guard_root">' . $html . '</div>', LIBXML_NONET);
        libxml_clear_errors(); libxml_use_internal_errors($previous);
        $root = $doc->getElementById('__studio_guard_root');
        if (!$root) self::reject('HTML parse failed');
        $styles = array(); $count = 0;
        $walk = function($node, $depth) use (&$walk, &$styles, &$count, $policy) {
            if ($depth > $policy['maxDepth'] || ++$count > $policy['maxNodes']) self::reject('HTML structure limit');
            foreach (iterator_to_array($node->childNodes) as $el) {
                if ($el->nodeType !== XML_ELEMENT_NODE) continue;
                $tag = strtolower($el->localName);
                if (in_array($tag, array_map('strtolower', $policy['forbidTags']), true)) self::reject('forbidden tag ' . $tag);
                foreach (iterator_to_array($el->attributes) as $attr) {
                    $name = strtolower($attr->name); $value = $attr->value;
                    if (strpos($name, 'on') === 0 || in_array($name, $policy['blockedAttributes'], true)) self::reject('forbidden attribute ' . $name);
                    foreach ($policy['reservedAttributePrefixes'] as $prefix) if (strpos($name, $prefix) === 0) self::reject('reserved attribute ' . $name);
                    if ($name === 'style') { $styles[] = self::css($value); $el->removeAttribute('style'); $el->setAttribute('data-studio-style-index', (string)(count($styles)-1)); }
                    if ($name === 'xmlns') { if ($value !== 'http://www.w3.org/2000/svg') self::reject('foreign namespace'); $el->removeAttribute($attr->name); }
                    if (strpos($name, 'xlink:') === 0 || strpos($name, 'xml:') === 0) self::reject('foreign namespace attribute');
                    if ($name === 'class' && preg_match('/(?:^|\s)(?:Q_tool(?:\s|$)|ss-|blk-|sec-|cv-)/i', $value)) self::reject('reserved editor class');
                    if (in_array($name, array('src','href','poster','cite'), true)) {
                        $s = preg_replace('/[\x00-\x20\x7f]/', '', $value);
                        if (preg_match('/^(?:javascript|vbscript|file|blob|filesystem):/i', $s)) self::reject('unsafe URL');
                        if (preg_match('/^data:/i', $s) && !($name==='src' && $tag==='img' && preg_match('/^data:image\/(?:png|jpe?g|webp|gif|avif);base64,[a-z0-9+\/=\s]+$/i',$s))) self::reject('unsafe data URL');
                    }
                    if (preg_match('/url\s*\(/i', $value) && !preg_match('/^url\(#[A-Za-z0-9_-]+\)$/i', $value)) self::reject('external CSS/SVG resource reference');
                }
                $walk($el, $depth+1);
            }
        };
        $walk($root, 0);
        $content = ''; foreach ($root->childNodes as $child) $content .= $doc->saveHTML($child);
        $tags = array_merge($policy['htmlTags'], $policy['svgTags']);
        $allowed = array_values(array_diff($tags, array_map('strtolower', $policy['forbidTags'])));
        $clean = Q_Embed_Sanitizer::sanitize($content, array(
            'maxBytes' => $policy['maxHTMLBytes'], 'allowedTags' => $allowed,
            'rejectedTags' => array_map('strtolower', $policy['forbidTags']),
            'globalAttributes' => array_values(array_diff($policy['extraAttributes'], array('style','xmlns'))),
            'perTagAttributes' => array(), 'tools' => array(), 'actions' => array(),
            'allowedUrlSchemes' => array('https','http','mailto','tel','data'), 'vocabulary' => array()
        ));
        if (!count($styles)) return $clean;
        $out = new DOMDocument('1.0', 'UTF-8'); $prior = libxml_use_internal_errors(true);
        $out->loadHTML('<?xml encoding="UTF-8"><div id="__studio_style_root">'.$clean.'</div>', LIBXML_NONET);
        libxml_clear_errors(); libxml_use_internal_errors($prior);
        foreach ($out->getElementsByTagName('*') as $el) if ($el->hasAttribute('data-studio-style-index')) {
            $index = (int)$el->getAttribute('data-studio-style-index');
            $el->removeAttribute('data-studio-style-index');
            if (isset($styles[$index])) $el->setAttribute('style', $styles[$index]);
        }
        $result = ''; $wrapper = $out->getElementById('__studio_style_root');
        foreach ($wrapper->childNodes as $child) $result .= $out->saveHTML($child);
        return $result;
    }
    public static function project($project, $validateSafeScript = null, $allowedTools = null) {
        $policy = self::policy();
        if (is_string($project)) { if (strlen($project) > $policy['maxProjectBytes']) self::reject('project size limit'); $project = json_decode($project, true); }
        if (!is_array($project) || !isset($project['pages']) || !is_array($project['pages']) || !count($project['pages']) || count($project['pages']) > 100) self::reject('expected a project with 1–100 pages');
        if (strlen(json_encode($project)) > $policy['maxProjectBytes']) self::reject('project size limit');
        if ($allowedTools === null) $allowedTools = json_decode(file_get_contents(dirname(__DIR__).'/security/tool-catalog.json'),true);
        $tools = isset($project['tools']) && is_array($project['tools']) ? $project['tools'] : array();
        if (isset($project['name']) && !is_string($project['name'])) self::reject('project name must be text');
        $customIds = array();
        foreach ($tools as $tool) {
            if (!is_array($tool) || !isset($tool['id']) || !is_string($tool['id']) || !preg_match('/^[A-Za-z0-9_\/-]+$/', $tool['id']) || isset($customIds[$tool['id']]) || in_array($tool['id'], $allowedTools, true)) self::reject('invalid or duplicate custom tool ID');
            if (!isset($tool['structure']) && !isset($tool['template'])) self::reject('custom tool needs a structure or template');
            $customIds[$tool['id']] = true; $allowedTools[]=$tool['id'];
        }
        foreach ($project['pages'] as $page) {
            if (!is_array($page) || !isset($page['sections']) || !is_array($page['sections']) || count($page['sections'])>300) self::reject('invalid page sections');
            foreach ($page['sections'] as $section) if (!is_array($section) || !isset($section['blocks']) || !is_array($section['blocks']) || count($section['blocks'])>200) self::reject('invalid section blocks');
        }
        $nodes = 0;
        $walk = function($value, $depth, $parent) use (&$walk, &$nodes, $policy, $validateSafeScript, $allowedTools) {
            if ($depth > $policy['maxDepth'] || ++$nodes > $policy['maxNodes']) self::reject('project structure limit');
            if (!is_array($value)) return $value;
            $result = array();
            foreach ($value as $key => $child) {
                if (++$nodes > $policy['maxNodes']) self::reject('project structure limit');
                if ($key === 'hostComponent') self::reject('structured components require the connected component schema validator');
                if (in_array((string)$key, array('__proto__','constructor','prototype'), true)) self::reject('blocked project key');
                if (in_array((string)$key, array('content','template'), true) && $child !== null && !is_string($child)) self::reject('HTML must be a string');
                if ($parent === 'handlers') {
                    if (!is_string($child) || strlen($child)>1048576 || !preg_match('/^(?:page:|\d+:(?:\d+|section):)on[A-Za-z]+$/',(string)$key)) self::reject('invalid handler');
                    if (trim($child) !== '' && (!is_callable($validateSafeScript) || call_user_func($validateSafeScript,$child)!==true)) self::reject('SafeScript validation required');
                } elseif (is_string($child) && ($key==='content'||$key==='template')) $child=self::html($child);
                elseif ($key==='customCSS') $child=self::css($child);
                elseif ($parent==='classStyles') { if (!preg_match('/^[A-Za-z_][A-Za-z0-9_-]*$/',(string)$key)) self::reject('invalid class'); $child=self::css($child); }
                elseif ($key==='tool' && is_string($child) && !in_array($child,$allowedTools,true)) self::reject('tool not allowed');
                elseif ($key==='customId' && !preg_match('/^[A-Za-z0-9]*$/',(string)$child)) self::reject('invalid element ID');
                elseif ($key==='mobileLayout') { if (!is_string($child) || !in_array($child,array('','stack','wrap','desktop','scroll','accordion','tabs','carousel'),true)) self::reject('invalid mobile arrangement'); }
                elseif ($key==='importDevices') { if (!is_array($child) || count($child)>3) self::reject('invalid import devices'); foreach ($child as $device) if (!in_array($device,array('desktop','tablet','mobile'),true)) self::reject('invalid import device'); $child=array_values(array_unique($child)); }
                elseif ($key==='desktopColumns') {
                    if (!is_string($child) || strlen($child)>200) self::reject('invalid desktop columns');
                    $tokens=preg_split('/\s+/',trim($child));
                    if (trim($child)!=='') {
                        if (count($tokens)>12) self::reject('too many desktop columns');
                        foreach ($tokens as $token) if ($token!=='auto' && (!preg_match('/^(?:\d+(?:\.\d+)?|\.\d+)(fr|%|px)$/',$token) || (float)$token<=0 || (float)$token>2400)) self::reject('invalid desktop columns');
                    }
                }
                elseif ($key==='mobileMinColumnWidth' || $key==='mobileScrollWidth') {
                    $min=$key==='mobileMinColumnWidth'?120:320; $max=$key==='mobileMinColumnWidth'?1200:2400;
                    if ((!is_int($child) && !is_float($child) && !is_string($child)) || !is_numeric($child) || !is_finite((float)$child) || (float)$child<$min || (float)$child>$max) self::reject('invalid mobile width');
                    $child=(int)round((float)$child);
                }
                elseif (is_array($child)) $child=$walk($child,$depth+1,(string)$key);
                $result[$key]=$child;
            }
            return $result;
        };
        $clean=$walk($project,0,'project');
        // Only content fields can reach the save callback: no claimed ownership or permissions.
        return array('safestudio'=>'1.0','type'=>'project','name'=>isset($clean['name'])?$clean['name']:'Project','pages'=>$clean['pages'],'tools'=>isset($clean['tools'])?$clean['tools']:array());
    }
    public static function publish($project, $authorize, $save, $validateSafeScript = null, $allowedTools = null) {
        if (!is_callable($authorize)||!is_callable($save)||call_user_func($authorize)!==true) throw new RuntimeException('Publication authorization required');
        $clean=self::project($project,$validateSafeScript,$allowedTools);
        if (call_user_func($authorize)!==true) throw new RuntimeException('Publication authorization changed');
        $result=call_user_func($save,$clean);
        return array('saved'=>true,'result'=>$result);
    }
}

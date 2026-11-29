<?php
/** Load after Hebrews/web/Q.inc.php through a registered app handler.
 * Supply the existing Server's authorized runtime resolver and application policy.
 * Never expose an arbitrary Q::event or PHP tool-name invocation endpoint. */
require_once __DIR__.'/QbixAppAdapter.php';
function SafeStudio_Hebrews_reads($resolveRuntime, $canReadCommunity) {
 $adapter=new SafeStudio_QbixAppAdapter($resolveRuntime);
 $adapter->registerRead('hebrews/community-name',$canReadCommunity,
  function($params){if(!is_array($params)||count($params))throw new InvalidArgumentException('No parameters accepted');return array();},
  function($params,$user,$context){return array('communityName'=>Users::communityName());},
  function($value){return array('communityName'=>substr((string)$value['communityName'],0,200));}
 );
 return $adapter;
}
// Hebrew greeting design definition: renderer mapping is registered by the host.
// The actual app's Hebrews_greeting_tool already escapes its greeting via Q_Html::text.
// Do not overwrite web/index.php, web/Q.inc.php, or Hebrews/welcome/response/content.

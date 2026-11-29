<?php
class Q { static function app(){return 'Hebrews';} }
class Users { static $user='application-user';static function loggedInUser(){return self::$user;}static function communityName(){return 'Example community';} }
require dirname(__DIR__,2).'/integrations/hebrews-adapter.example.php';
$checks=array();
function verifyApp($name,$fn){global $checks;try{$fn();$checks[]=array('name'=>$name,'ok'=>true);}catch(Throwable $e){$checks[]=array('name'=>$name,'ok'=>false,'error'=>$e->getMessage());}}
function expectApp($condition){if(!$condition)throw new Exception('Assertion failed');}
$adapter=SafeStudio_Hebrews_reads(function(){return array('app'=>'Hebrews','runtime'=>'runtime-one');},function($user,$context){return $user==='application-user';});
$request=array('context'=>array('app'=>'Hebrews','runtime'=>'runtime-one'),'provider'=>'hebrews/community-name','params'=>array());
verifyApp('Named provider uses app session and filters community output',function()use($adapter,$request){expectApp($adapter->read($request)===array('data'=>array('communityName'=>'Example community')));});
verifyApp('Forged runtime is rejected',function()use($adapter,$request){$request['context']['runtime']='another';try{$adapter->read($request);}catch(RuntimeException $e){return;}throw new Exception('Accepted');});
verifyApp('Arbitrary handler invocation is rejected',function()use($adapter,$request){$request['provider']='Admin/delete';try{$adapter->read($request);}catch(InvalidArgumentException $e){return;}throw new Exception('Accepted');});
verifyApp('Arbitrary provider parameters are rejected',function()use($adapter,$request){$request['params']=array('user'=>'panel-author');try{$adapter->read($request);}catch(InvalidArgumentException $e){return;}throw new Exception('Accepted');});
verifyApp('Logout revokes the next read without reusing panel identity',function()use($adapter,$request){Users::$user=null;try{$adapter->read($request);}catch(RuntimeException $e){Users::$user='application-user';return;}throw new Exception('Accepted');});
$failed=count(array_filter($checks,function($c){return !$c['ok'];}));echo json_encode(array('checks'=>$checks,'passed'=>count($checks)-$failed,'failed'=>$failed));exit($failed?1:0);

<?php
/** Named read models, inside an already bootstrapped Qbix app. Not an HTTP router.
 * The trusted resolver must authorize app/runtime/user on EVERY call. */
class SafeStudio_QbixAppAdapter
{
 private $resolve;
 private $providers = array();
 public function __construct($resolve) { if (!is_callable($resolve)) throw new InvalidArgumentException('Authorized runtime resolver required'); $this->resolve=$resolve; }
 public function registerRead($name,$authorize,$validateParams,$read,$filter) {
  if(!preg_match('/^[A-Za-z0-9][A-Za-z0-9_.\/-]{0,119}$/',$name)||isset($this->providers[$name]))throw new InvalidArgumentException('Invalid provider');
  foreach(array($authorize,$validateParams,$read,$filter) as $callback)if(!is_callable($callback))throw new InvalidArgumentException('Provider callbacks required');
  $this->providers[$name]=array($authorize,$validateParams,$read,$filter);
 }
 public function read($request) {
  if(!is_array($request)||!isset($request['provider'])||!is_string($request['provider'])||!isset($this->providers[$request['provider']]))throw new InvalidArgumentException('Unknown provider');
  $context=call_user_func($this->resolve); // Not request-supplied identity.
  if(!is_array($context)||!isset($context['app'],$context['runtime'])||$context['app']!==Q::app())throw new RuntimeException('Application context mismatch');
  if(!isset($request['context']['app'],$request['context']['runtime'])||$request['context']['app']!==$context['app']||$request['context']['runtime']!==$context['runtime'])throw new RuntimeException('Runtime audience mismatch');
  $user=Users::loggedInUser();
  list($authorize,$validate,$read,$filter)=$this->providers[$request['provider']];
  if(call_user_func($authorize,$user,$context)!==true)throw new RuntimeException('Application permission denied');
  $params=call_user_func($validate,isset($request['params'])?$request['params']:array());
  if(!is_array($params))throw new InvalidArgumentException('Invalid provider parameters');
  $result=call_user_func($filter,call_user_func($read,$params,$user,$context));
  $json=json_encode($result);if($json===false||strlen($json)>65536)throw new RuntimeException('Provider response size limit');
  return array('data'=>$result);
 }
}

(function(){
 'use strict';
 if(window.__kqpsLogoutCaptureInstalled)return;
 window.__kqpsLogoutCaptureInstalled=true;
 function showFailure(button,message,error){
  console.error('KQPS logout failed:',error||message);
  if(button){button.disabled=false;button.removeAttribute('aria-busy');button.textContent=button.dataset.kqpsLogoutLabel||'Logout';}
  window.alert(message);
 }
 document.addEventListener('click',function(event){
  const target=event.target;
  const button=target&&target.closest?target.closest('.gss-top-meta > button.logout, .nav-logout'):null;
  if(!button)return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if(button.dataset.kqpsLogoutRunning==='1')return;
  button.dataset.kqpsLogoutRunning='1';
  button.dataset.kqpsLogoutLabel=button.textContent.trim()||'Logout';
  button.setAttribute('aria-busy','true');
  if('disabled' in button)button.disabled=true;
  button.textContent='Signing out…';
  let logoutFn=window.logout;
  if(typeof logoutFn!=='function'){
   try{logoutFn=logout;}catch(e){}
  }
  if(typeof logoutFn!=='function'){
   showFailure(button,'Logout could not start because the sign-out function is unavailable. Please reload the page.');
   button.dataset.kqpsLogoutRunning='0';
   return;
  }
  try{
   Promise.resolve(logoutFn()).then(function(){
    button.dataset.kqpsLogoutRunning='0';
    if(document.body.contains(button)){
     button.disabled=false;button.removeAttribute('aria-busy');
     button.textContent=button.dataset.kqpsLogoutLabel||'Logout';
    }
   }).catch(function(error){
    showFailure(button,'Logout could not be completed. Please reload the page and try again.',error);
    button.dataset.kqpsLogoutRunning='0';
   });
  }catch(error){
   showFailure(button,'Logout could not be completed. Please reload the page and try again.',error);
   button.dataset.kqpsLogoutRunning='0';
  }
 },true);
})();

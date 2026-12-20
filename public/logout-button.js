(function(){
 'use strict';
 function bindLogout(){
  const button=document.querySelector('.gss-top-meta > button.logout');
  if(!button||button.dataset.kqpsDirectLogout==='1')return;
  button.dataset.kqpsDirectLogout='1';
  button.removeAttribute('data-csp-onclick');
  button.addEventListener('click',function(event){
   event.preventDefault();
   event.stopPropagation();
   if(typeof window.logout!=='function'){
    console.error('KQPS logout handler is unavailable.');
    window.alert('Logout could not start. Please refresh the page and try again.');
    return;
   }
   Promise.resolve(window.logout()).catch(function(error){
    console.error('KQPS logout failed:',error);
    window.alert('Logout could not be completed. Please refresh the page and try again.');
   });
  });
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bindLogout,{once:true});
 else bindLogout();
})();

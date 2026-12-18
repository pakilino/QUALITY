(function(){
  const events={click:'data-csp-onclick',change:'data-csp-onchange',input:'data-csp-oninput',keydown:'data-csp-onkeydown'};
  for(const [type,attribute] of Object.entries(events)){
    document.addEventListener(type,function(event){
      const target=event.target&&event.target.closest?event.target.closest('['+attribute+']'):null;
      if(!target)return;
      const source=target.getAttribute(attribute);
      if(!source)return;
      try{
        if(typeof window.__kqpsDispatchLegacyEvent!=='function')throw new Error('Dashboard event dispatcher is unavailable.');
        window.__kqpsDispatchLegacyEvent(source,target,event);
      }catch(error){console.error('Dashboard action could not be completed:',error);}
    });
  }
})();
